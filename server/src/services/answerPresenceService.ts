/**
 * answerPresenceService.ts, Answer Presence Pipeline
 *
 * Spec (§2 pipeline):
 *   STEP 1  Identity Extraction , primary entity, aliases, structured data
 *   STEP 2  Query Generation    , direct / intent / comparative / long-tail
 *   STEP 3  Parallel Testing    , web search presence check per query (You.com/Geekflare)
 *   STEP 4  Citation Ledger     , evidence entry per query result
 *   STEP 5  Authority Mapping   , source rank correlation
 *   STEP 6  Gap Detection       , content / citation / authority / entity gaps
 *   STEP 7  Evidence Scoring    , all scores derived ONLY from observed data
 *
 * Determinism guarantee:
 *   Same URL + same HTML → same queries → same evidence (source order stable).
 *
 * Security:
 *   - No user-controlled strings passed to eval/exec
 *   - All outbound HTTP uses AbortController timeouts
 *   - Brand name sanitized to ASCII word characters before query construction
 */

import { extractJsonValue } from '../lib/jsonUtils.js';
import * as cheerio from 'cheerio';
import Fuse from 'fuse.js';
import type { AnswerPresenceResult, QueryEvidence, GapItem, MatchConfidence } from '@aivis/shared-types';
import { classifyResult as auditClassifyResult } from './brandAuditEngine.js';
import { scoreAudit, topicTokens } from './queryTrustEngine.js';
import { getPool } from './postgresql.js';
import type { ScrapeResult } from './scraper.js';
import { generateSpaVisibilityReport } from './spaVisibilityInstrumentation.js';
import { synthesizeQueriesFromCorpus, type SynthesisDisambiguationPolicy } from './queryIntelligenceSynthesis.js';
import { scrapeSearchRaw } from './webSearch.js';
import { probeQueryViaAI } from './aiAnswerSimulationEngine.js';
import { resolveEntityCandidate } from './entityResolutionService.js';
import { linkEntity } from './externalEntityLinkingService.js';
import { callAIProvider, SIGNAL_AI1 } from './aiProviders.js';

// ─── Types ────────────────────────────────────────────────────────────────────

// Canonical product-category map — tested against full page body text at extraction time.
// Entries ordered by specificity (narrower first). First match wins per axis.
const PRODUCT_CATEGORY_MAP: Array<[RegExp, string]> = [
  // ── AI citation / visibility (highest specificity — evaluated before SEO entries) ──
  // These must win when the page is about AI answer-engine presence, not classic SEO.
  [/\b(ai citation|citation audit|citation ledger|cite ledger|citation readiness|citation coverage)/i, 'AI citation audit tool'],
  [/\b(ai visibility|ai search visibility|visibility score|ai answer engine|answer engine optimiz|aeo)\b/i, 'AI visibility platform'],
  [/\b(ai mention|brand mention.*ai|llm mention|mentioned (in|by) (ai|chatgpt|perplexity|claude|gemini)|cited (by|in) ai)/i, 'AI citation monitor'],
  [/\b(prompt visibility|llm citation|generative.*citation|citation.*generative|ai.*audit.*cit|cit.*audit.*ai)/i, 'AI citation audit tool'],
  [/\b(ai search.*monitor|brand.*ai.*track|track.*ai.*mention|ai.*discoverability|llm.*visibility|gpt.*visibility)/i, 'AI citation monitor'],
  // ── Product launch / discovery directories ──
  // Launch directories (peerpush, Product Hunt style) list products from every
  // category. Counting the listings made peerpush.com a "project management
  // tool" / "devops platform" (15 Dec 2026 audit); see the directory pass in
  // extractProductTopics.
  [/\b(product launch(es)?|launch (your|a|new) (product|startup|saas|tool)|launch(ed|es)? (today|this week|this month)|launch day|launch platform|launch directory|top launches|featured launch(es)?|upvot(e|es|ed|ing)|indie (makers?|hackers?)|for makers|product hunt|startup directory|product directory|tool directory|saas directory|submit (your )?(product|startup|tool|saas)|list your (product|startup|tool|saas)|discover new (products|tools|startups))/i, 'product launch directory'],
  // ── Media / entertainment / publisher (placed high so media pages don't match marketing patterns) ──
  [/\b(tv show|streaming|episodes?|seasons?|watch now|on air|broadcast network|cable channel|music video|entertainment news|celebrity|reality show)\b/i, 'media entertainment'],
  // ── LLM / prompt engineering tools ──
  [/\b(prompt test|prompt regress|prompt drift|prompt eval|llm test|llm eval|llm observ|model observ)/i, 'LLM testing platform'],
  [/\b(rag|retrieval.augment|vector (search|store|db|database)|embedding.*search|semantic search tool)/i, 'AI search infrastructure'],
  [/\b(fine.tun|model train|llm fine|foundation model|model deploy|llm deploy|model serving)/i, 'LLM development platform'],
  // ── SEO / search tools (specificity: narrow — placed AFTER AI categories) ──
  [/\b(backlink|link.build|referring domain|domain rating|ahrefs rank|link profile|anchor text)/i, 'backlink analysis tool'],
  [/\b(keyword research|search volume|keyword difficult|keyword rank|keyword explorer|keyword gap)/i, 'keyword research tool'],
  [/\b(rank track|serp track|position track|ranking tool|rank monitor)/i, 'rank tracking tool'],
  [/\b(site audit|technical seo|crawl error|core web vital|page speed insight)/i, 'SEO site audit tool'],
  [/\b(seo tool|seo platform|seo software|seo suite|search engine optim)/i, 'SEO toolset'],
  // Broad marketing platforms (placed before advertising so SEO-adjacent marketing tools match here first)
  [/\b(marketing platform|digital marketing|marketing suite|marketing software|marketing tool|all-in-one marketing)/i, 'digital marketing platform'],
  // Marketing / content
  [/\b(content market|content strateg|content audit|content gap|topic cluster)/i, 'content marketing platform'],
  [/\b(email market|email campaign|newsletter|open rate|click rate|drip sequence)/i, 'email marketing platform'],
  [/\b(social media|post schedul|content schedul|instagram|linkedin post)/i, 'social media management tool'],
  [/\b(ad platform|google ads|ppc|pay.per.click|paid search|display ad)/i, 'advertising platform'],
  // Analytics / data
  [/\b(web analytics|pageview|session record|heatmap|funnel analytic|conversion rate optim)/i, 'web analytics tool'],
  [/\b(business intelligence|bi tool|data warehouse|data studio|looker|tableau)/i, 'business intelligence platform'],
  [/\b(a\/b test|split test|experiment platform|feature flag)/i, 'experimentation platform'],
  // CRM / sales
  [/\b(crm|customer relation|sales pipeline|contact manag|lead manag|deal stage)/i, 'CRM software'],
  [/\b(sales engag|outreach|cold email|sales automat|prospecting)/i, 'sales engagement platform'],
  // Project / productivity
  [/\b(project manag|task manag|kanban|sprint|agile|work management)/i, 'project management tool'],
  [/\b(document|wiki|knowledge base|team wiki|internal docs)/i, 'knowledge management tool'],
  [/\b(design|figma|ui kit|prototype|wireframe|design system)/i, 'design tool'],
  [/\b(video|screen record|webinar|loom|async video|video message)/i, 'video communication tool'],
  // Dev / infrastructure
  [/\b(code hosting|git repositor|source code|pull requests?|code review|open source|developer platform|version control|code collaboration|copilot)/i, 'software development platform'],
  [/\b(ci\/cd|deployment pipeline|devops|container|kubernetes|docker|gitops)/i, 'devops platform'],
  [/\b(database|sql|postgres|mysql|query builder|orm|nosql)/i, 'database tool'],
  [/\b(monitor|alert|incident|uptime|observabil|distributed trac|apm)/i, 'monitoring platform'],
  [/\b(cloud storage|object storage|file storage|s3.compat|cdn|edge network)/i, 'cloud storage service'],
  [/\b(api gateway|api management|api platform|developer portal|openapi)/i, 'API platform'],
  // Finance / operations
  [/\b(payment|checkout|subscription billing|invoice|stripe.compat|merchant)/i, 'payment platform'],
  [/\b(accounting|invoic|expense report|tax filing|quickbooks.compat|erp)/i, 'accounting software'],
  [/\b(hr software|hiring platform|applicant track|payroll|onboard|employee management)/i, 'HR software'],
  // Support
  [/\b(help desk|ticket|customer support|live chat|chatbot|support automat)/i, 'customer support software'],
];

// ─── Bounded intent families ──────────────────────────────────────────────────
// 6 intent buckets that are always valid for any product page type.
// Every generated query must map to exactly one family. This enforces
// horizontal diversity (vary the question shape) without vertical drift
// (don't expand into unrelated domains).
const INTENT_FAMILIES = {
  definition: { pattern: /\b(what is|what are|how does|define|explain|overview|introduction to)\b/i },
  product: { pattern: /\b(feature|how to|can it|does it support|tool for|platform for|use case|capability|function)\b/i },
  comparison: { pattern: /\b(vs\.?|versus|compare|comparison|between|against|difference between)\b/i },
  problem: { pattern: /\b(how to (fix|solve|prevent|avoid|detect|handle)|when to use|why|problem|issue|error|challenge|struggle)\b/i },
  evaluation: { pattern: /\b(best|top|review|rating|worth it|legit|legitimate|pricing|cost|free trial|alternative to|is it good)\b/i },
  alternatives: { pattern: /\b(alternative|instead of|replace|switch from|migrat|competitor|similar to|other option)\b/i },
} as const;

type IntentFamily = keyof typeof INTENT_FAMILIES;

function classifyIntentFamily(query: string): IntentFamily | null {
  const lower = query.toLowerCase();
  // Order matters: check more-specific families before broad ones
  for (const [family, { pattern }] of Object.entries(INTENT_FAMILIES) as Array<[IntentFamily, { pattern: RegExp }]>) {
    if (pattern.test(lower)) return family;
  }
  return null;
}

// ─── Topic vocabulary ─────────────────────────────────────────────────────────
// Build a semantic neighborhood from the matched PRODUCT_CATEGORY_MAP patterns.
// This is the "canonical topic representation" — every candidate query must
// stay within this radius. Horizontally diverse (vary intent), not vertically
// drifting (don't wander into adjacent unrelated categories).
function buildTopicVocabulary(productTopics: string[], bodyText: string): Set<string> {
  const vocab = new Set<string>();

  // 1. Add words from the topic labels themselves
  for (const topic of productTopics) {
    for (const w of topic.toLowerCase().split(/\s+/)) {
      if (w.length > 2) vocab.add(w);
    }
  }

  // 2. Add keyword terms from any PRODUCT_CATEGORY_MAP entry that matches a topic
  //    This expands "backlink analysis tool" → {"backlink","link","referring","domain","rating","anchor","profile"}
  for (const [re, label] of PRODUCT_CATEGORY_MAP) {
    if (productTopics.includes(label)) {
      const src = re.source.replace(/\\b|\\s\*/g, ' ').replace(/[()[\]?.*+|\\]/g, ' ');
      for (const w of src.toLowerCase().split(/\s+/)) {
        if (w.length > 2) vocab.add(w);
      }
    }
  }

  // 3. High-frequency body words (top 60 non-stopword tokens) anchor the set
  //    in what the page actually talks about.
  const counts = new Map<string, number>();
  for (const w of bodyText.toLowerCase().split(/[\s,.\-;:!?()[\]"']+/)) {
    if (w.length > 3 && !STOPWORDS.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 60)
    .forEach(([w]) => vocab.add(w));

  return vocab;
}

// ─── Tagline / marketing-phrase blacklist ─────────────────────────────────────
const TAGLINE_PATTERNS: RegExp[] = [
  /\b(get started|try for free|sign up|start now|learn more|see how|discover how|find out)\b/i,
  /\b(the (best|only|#1|number one)|world.?class|industry.?leading|best.?in.?class|award.?winning|trusted by)\b/i,
  /\b(next.?gen|next generation|modern|future.?proof|cutting.?edge|state.?of.?the.?art|game.?changer)\b/i,
  /\b(empower|supercharge|transform|revolutionize|reimagine|streamline your|level up|unlock your)\b/i,
  /\b(boost|drive|grow|scale|accelerate|maximize|leverage) (your |the )?(team|business|growth|revenue|results|performance)\b/i,
  /\b(all[- ]in[- ]one|end.?to.?end|out.?of.?the.?box|zero config|no code|plug.?and.?play)\b/i,
  /\byour (workflow|team|business|brand|seo|rank|content)\b/i,
  /\b(so you can|helping you|built for|made for|designed for) (teams?|businesses?|companies?|professionals?|experts?)\b/i,
];

// ─── Query validation scoring ─────────────────────────────────────────────────
// Scoring model per spec:
//   score = 0.45 * semantic_fit + 0.35 * intent_validity - 0.20 * penalties
//
// semantic_fit:    proportion of query content words inside topic vocabulary
// intent_validity: 1.0 if query maps to a known intent family, else 0
// penalties:       combined marketing + redundancy (0-1 each, averaged)
interface QueryScore {
  query: string;
  semantic_fit: number;
  intent_validity: number;
  marketing_penalty: number;
  intent_family: IntentFamily | null;
  composite: number;
  rejected: boolean;
}

function scoreQuery(
  queryText: string,
  topicVocab: Set<string>,
  seenWordSets: Array<Set<string>>,
): QueryScore {
  const lower = queryText.toLowerCase();
  const qWords = lower.split(/\s+/).filter((w) => w.length > 2);

  // semantic_fit: proportion of content query words in topic vocabulary
  const vocabMatches = qWords.filter((w) => topicVocab.has(w)).length;
  const semantic_fit = qWords.length === 0 ? 0 : vocabMatches / qWords.length;

  // intent_validity: binary — does this query belong to an intent family?
  const intent_family = classifyIntentFamily(lower);
  const intent_validity = intent_family !== null ? 1.0 : 0.0;

  // marketing_penalty: proportion of tagline patterns that fire (capped at 1)
  const taglineHits = TAGLINE_PATTERNS.filter((p) => p.test(lower)).length;
  const marketing_penalty = Math.min(1, taglineHits / 2);

  // redundancy_penalty: Jaccard similarity to already-kept queries
  const qSet = new Set(qWords);
  const maxJaccard = seenWordSets.reduce((max, kSet) => {
    const intersection = [...qSet].filter((w) => kSet.has(w)).length;
    const union = new Set([...qSet, ...kSet]).size;
    return Math.max(max, union > 0 ? intersection / union : 0);
  }, 0);
  const redundancy_penalty = maxJaccard > 0.70 ? 1.0 : maxJaccard > 0.50 ? 0.5 : 0;

  const composite = 0.45 * semantic_fit
    + 0.35 * intent_validity
    - 0.20 * ((marketing_penalty + redundancy_penalty) / 2);

  // Reject: heavy marketing slant (≥2 tagline hits), no intent family, or negative score
  const rejected = marketing_penalty >= 1.0 || composite < 0;

  return { query: queryText, semantic_fit, intent_validity, marketing_penalty, intent_family, composite, rejected };
}

// Build a bag-of-words from body text for high-frequency term anchoring.
const STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'have', 'will', 'your', 'their', 'they', 'which',
  'when', 'what', 'more', 'also', 'been', 'into', 'over', 'some', 'than', 'then',
  'were', 'each', 'make', 'most', 'like', 'just', 'only', 'even', 'such', 'both',
]);

/**
 * Post-generation validation pass.
 *
 * For each candidate query:
 *   1. Score against topic vocabulary (semantic_fit), intent family (intent_validity), penalties
 *   2. Reject marketing slogans and queries outside the topic neighborhood
 *   3. Deduplicate via Jaccard > 0.70 (redundancy_penalty in scoring)
 *   4. Re-rank by composite score, breaking ties by intent family priority
 *   5. Enforce coverage: at least one query per intent family in the final set
 *   6. Guard minimum: always keep one direct-brand query
 *
 * Falls back to `fallbackQueries` only if every candidate is rejected.
 */
export function validateAndRankQueries(
  candidates: Array<{ text: string; intent: string; rationale: string }>,
  productTopics: string[],
  bodyText: string,
  fallbackQueries: Array<{ text: string; intent: string; rationale: string }>,
): Array<{ text: string; intent: string; rationale: string }> {
  const topicVocab = buildTopicVocabulary(productTopics, bodyText);
  // Thin-vocab guard: fewer than 20 tokens means the page body is too sparse to
  // use semantic_fit as a gate. Fall back to marketing-only rejection so we
  // don't silently discard all queries for thin landing pages.
  const thinVocab = topicVocab.size < 20;
  const seenWordSets: Array<Set<string>> = [];

  // Score in candidate order; redundancy_penalty references already-accepted queries
  const scored: Array<{ text: string; intent: string; rationale: string; _score: QueryScore }> = [];
  for (const q of candidates) {
    const score = scoreQuery(q.text, topicVocab, seenWordSets);
    if (!score.rejected) {
      seenWordSets.push(new Set(q.text.toLowerCase().split(/\s+/).filter((w) => w.length > 2)));
    }
    scored.push({ ...q, _score: score });
  }

  // For thin pages: only marketing slogans are hard-rejected; composite < 0 is
  // unreliable without vocabulary so we skip that gate.
  let passing = thinVocab
    ? scored.filter((q) => q._score.marketing_penalty < 1.0)
    : scored.filter((q) => !q._score.rejected);

  // Sort: composite score DESC, then intent-family priority as tie-break
  passing.sort((a, b) => {
    const sd = b._score.composite - a._score.composite;
    if (Math.abs(sd) > 0.05) return sd;
    return (INTENT_FAMILY_PRIORITY[b._score.intent_family!] ?? 0) - (INTENT_FAMILY_PRIORITY[a._score.intent_family!] ?? 0);
  });

  // Coverage enforcement: ensure at least one query from each detected intent family.
  // Insert the best un-selected candidate for any missing family.
  const coveredFamilies = new Set(passing.map((q) => q._score.intent_family).filter(Boolean));
  for (const candidate of scored) {
    if (candidate._score.rejected) continue;
    const fam = candidate._score.intent_family;
    if (fam && !coveredFamilies.has(fam)) {
      passing.push(candidate);
      coveredFamilies.add(fam);
    }
  }

  // Must always include at least one direct-brand query (sanity check)
  const hasDirectQuery = passing.some((q) => q.intent === 'direct');
  if (!hasDirectQuery) {
    const directFallback = candidates.find((c) => c.intent === 'direct');
    if (directFallback) {
      passing = [{ ...directFallback, _score: { rejected: false, composite: 0, semantic_fit: 0, intent_validity: 0, marketing_penalty: 0, redundancy_penalty: 0, intent_family: null } as unknown as QueryScore }, ...passing];
    }
  }

  if (passing.length === 0) {
    console.warn('[query-validator] All queries rejected; returning fallback queries');
    return fallbackQueries;
  }

  return passing.map(({ _score: _s, ...rest }) => rest);
}

// Scan full body text for product topics. Returns matched labels ordered by
// the number of pattern matches (most evidence first), capped at 3 topics.
// High-specificity AI categories that suppress adjacent generic SEO categories
// when they co-occur. Without this, a page about "AI citation audits" that
// also mentions "keywords" (incidentally) would rank "keyword research tool"
// above "AI citation audit tool" based on raw hit count alone.
const AI_DOMINANT_CATEGORIES = new Set([
  'AI citation audit tool',
  'AI visibility platform',
  'AI citation monitor',
  'LLM testing platform',
  'AI search infrastructure',
  'LLM development platform',
]);

const SEO_SUBORDINATE_CATEGORIES = new Set([
  'keyword research tool',
  'SEO toolset',
  'rank tracking tool',
  'SEO site audit tool',
  'content marketing platform',
]);

// SEO categories dominate advertising/social when the primary identity of the
// page is clearly an SEO tool. An SEO platform that also analyses competitor
// ads will otherwise get misclassified as "advertising platform".
const SEO_DOMINANT_CATEGORIES = new Set([
  'backlink analysis tool',
  'keyword research tool',
  'rank tracking tool',
  'SEO site audit tool',
  'SEO toolset',
]);

const ADVERTISING_SUBORDINATE_CATEGORIES = new Set([
  'advertising platform',
  'social media management tool',
  'digital marketing platform',
]);

const DIRECTORY_CATEGORIES = new Set(['product launch directory']);
/** Directory hits needed before listing categories are treated as noise. */
const DIRECTORY_MIN_HITS = 3;

export function extractProductTopics(bodyText: string): string[] {
  const hits = new Map<string, number>();
  for (const [re, label] of PRODUCT_CATEGORY_MAP) {
    // Count every occurrence. The map's patterns are non-global, so
    // String.match returned at most one hit and the tie fell to map order:
    // one footer "newsletter" link made github.com an "email marketing platform".
    const globalRe = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    const matchCount = (bodyText.match(globalRe) ?? []).length;
    if (matchCount > 0) {
      hits.set(label, (hits.get(label) ?? 0) + matchCount);
    }
  }

  const sorted = [...hits.entries()].sort((a, b) => b[1] - a[1]);

  // Dominance pass 1: AI categories suppress subordinate SEO categories when
  // AI-citation/visibility signals outweigh incidental SEO keyword co-occurrence.
  const topAiHits = sorted.find(([label]) => AI_DOMINANT_CATEGORIES.has(label))?.[1] ?? 0;
  const afterAiSuppress = topAiHits > 0
    ? sorted.filter(([label, count]) =>
      AI_DOMINANT_CATEGORIES.has(label) ||
      !SEO_SUBORDINATE_CATEGORIES.has(label) ||
      count > topAiHits,
    )
    : sorted;

  // Dominance pass 2: SEO categories suppress advertising/social categories when
  // the page is primarily an SEO tool that incidentally analyses ads/social.
  // E.g. Ahrefs mentions competitor ads analysis but is fundamentally an SEO suite.
  const topSeoHits = afterAiSuppress.find(([label]) => SEO_DOMINANT_CATEGORIES.has(label))?.[1] ?? 0;
  const suppressed = topSeoHits > 0
    ? afterAiSuppress.filter(([label, count]) =>
      !ADVERTISING_SUBORDINATE_CATEGORIES.has(label) ||
      count > topSeoHits,
    )
    : afterAiSuppress;

  // Dominance pass 3: a launch/discovery directory lists products from every
  // category, so the listings' categories are not the site's own. Once the
  // page clearly reads as a directory, it leads and listing categories only
  // survive when they far outweigh the directory signals.
  const topDirectoryHits = suppressed.find(([label]) => DIRECTORY_CATEGORIES.has(label))?.[1] ?? 0;
  const ranked = topDirectoryHits >= DIRECTORY_MIN_HITS
    ? [
      ...suppressed.filter(([label]) => DIRECTORY_CATEGORIES.has(label)),
      ...suppressed.filter(([label, count]) =>
        !DIRECTORY_CATEGORIES.has(label) && count > topDirectoryHits * 2,
      ),
    ]
    : suppressed;

  return ranked
    .slice(0, 3)
    .map(([label]) => label);
}

/**
 * Full set of entity-identity signals extracted from a single page.
 * More signals = more confident entity resolution. Gaps here → weak disambiguation.
 */
interface EntitySignalSet {
  // Meta / OG
  title?: string;
  metaDescription?: string;
  canonical?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogSiteName?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  // JSON-LD structured data
  organizationName?: string;
  alternateNames: string[];    // JSON-LD alternateName array
  sameAs: string[];            // JSON-LD sameAs (Wikipedia, Wikidata, social URLs)
  schemaTypes: string[];
  // DOM landmarks
  favicon?: string;
  breadcrumb: string[];        // BreadcrumbList item names or nav text
  h1: string[];
  h2: string[];
}

/**
 * Canonical entity graph — all known forms of the same entity collapsed to one node.
 * Built from EntitySignalSet. Feeds mention detection and gap classification.
 */
interface EntityGraph {
  canonical: string;           // primary display name
  aliases: string[];           // all known name variants (CamelCase split, no-space, etc.)
  domains: string[];           // all known domains (canonical + sameAs hostnames)
  sameAs: string[];            // raw sameAs URLs from JSON-LD (all entries)
  socialProfiles: string[];    // sameAs URLs that are social network URLs
  schemaNames: string[];       // names from JSON-LD (Organization, Product, WebSite)
  alternateNames: string[];    // JSON-LD alternateName values
  wikipediaUrl?: string;       // sameAs entry on wikipedia.org (high-confidence signal)
  wikidataUrl?: string;        // sameAs entry on wikidata.org
}

interface IdentityExtraction {
  primaryEntity: string;
  aliases: string[];
  domain: string;
  schemaTypes: string[];
  h1Texts: string[];
  repeatedPhrases: string[];
  addressLocality?: string;   // city/town extracted from JSON-LD address
  businessCategory: 'local_service' | 'software' | 'media' | 'ecommerce' | 'generic';
  /** Detected product/topic categories from full body scan. Empty = no strong signal. */
  productTopics: string[];
  /** Full signal set extracted from the page — used for entity confidence + alias graph */
  entitySignals: EntitySignalSet;
  /** Resolved entity graph — all name/domain variants collapsed to canonical */
  entityGraph: EntityGraph;
}

type QueryIntent = 'direct' | 'intent' | 'comparative' | 'longtail' | 'category';

interface GeneratedQuery {
  text: string;
  intent: QueryIntent;
  /** Why this query was generated, shown in debugger commit inspector */
  rationale: string;
  /** Query text after sanitization and brand-token protection */
  normalizedText?: string;
  /** True when the query includes the canonical (qualified) brand form rather than the raw brand name */
  brandScoped?: boolean;
  /** Whether this query came from corpus synthesis or the deterministic template generator */
  synthesis?: 'corpus' | 'template';
}

const GENERIC_HOSTS = new Set([
  'wikipedia.org',
  'reddit.com',
  'youtube.com',
  'linkedin.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'instagram.com',
  'duckduckgo.com',
  'bing.com',
  'google.com',
  'yelp.com',
  'g2.com',
  'trustpilot.com',
  'alternativeto.net',
  'saashub.com',
  'peerpush.net',
  'coderlegion.com',
  'producthunt.com',
  'dev.to',
  'news.ycombinator.com',
  'stackoverflow.com',
  'indiehackers.com',
]);

interface VisibilityWeights {
  bmr: number;
  sov: number;
  accuracy: number;
}

// ─── Sanitize ─────────────────────────────────────────────────────────────────

/**
 * Strip non-printable / injection chars from entity names before building queries.
 * Keeps letters, digits, spaces, hyphens, apostrophes.
 */
function sanitizeName(raw: string): string {
  return raw
    .replace(/[^\w\s'-]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 60);
}

function titleCaseWord(word: string): string {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Separate brand identity from domain artifacts before any query generation.
 * Example: "Nike com nike. com" + nike.com => "Nike"
 */
export function normalizeEntityName(brand: string, urlOrDomain: string): string {
  const sanitized = sanitizeName(brand);
  const host = extractHost(urlOrDomain) || extractHost(`https://${urlOrDomain}`);
  const rootDomain = toRootDomain(host || urlOrDomain || '').toLowerCase();
  const domainLabel = rootDomain.split('.')[0] || '';
  const tldNoise = ['com', 'net', 'org', 'io', 'ai', 'app', 'biz', 'co', 'dev'];

  let candidate = sanitized;
  if (rootDomain) {
    const escapedDomain = rootDomain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedLabel = domainLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    candidate = candidate
      .replace(new RegExp(`\\b${escapedDomain}\\b`, 'ig'), ' ')
      .replace(new RegExp(`\\bwww\\s*${escapedLabel}\\b`, 'ig'), ' ')
      .replace(new RegExp(`\\b${escapedLabel}\\s+(?:${tldNoise.join('|')})\\b`, 'ig'), ' ');
  }

  const tokens = candidate
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    // Drop only lowercase leftovers like "com" from "nike. com". A capitalised
    // word is part of the brand: "App Scout" became "Scout" (appscout.co,
    // 17 Dec 2026) because "App" matched the TLD list.
    .filter((t) => !(tldNoise.includes(t) && t === t.toLowerCase()));

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    deduped.push(token);
  }

  const collapsed = deduped.join(' ').trim();
  if (collapsed) return collapsed;
  if (domainLabel) return titleCaseWord(domainLabel);
  return sanitized;
}

interface EntityPreflightCheck {
  ok: boolean;
  issues: string[];
}

function validateEntityPreflight(
  brand: string,
  canonicalDomain: string,
  queries: Array<{ text: string; intent: string }>,
): EntityPreflightCheck {
  const issues: string[] = [];
  const domainRoot = toRootDomain(canonicalDomain).toLowerCase();
  const domainLabel = domainRoot.split('.')[0] || '';
  const brandLower = brand.toLowerCase();

  if (!brand || brand.length < 2) {
    issues.push('brand_empty');
  }

  if (domainLabel && /\b(com|net|org|io|ai|app|co|biz|dev)\b/i.test(brand) && brandLower.includes(domainLabel)) {
    issues.push('brand_contains_domain_artifacts');
  }

  if (/\b(www\.|\.com|\.net|\.org|\.io|\.ai|\.app|\.co|\.biz|\.dev)\b/i.test(brandLower)) {
    issues.push('brand_contains_domain_token');
  }

  const malformedBrandQuery = queries.some((q) => {
    const text = q.text.toLowerCase();
    return /\bwhat is\b/.test(text) && /\b\w+\s+com\s+\w+\s+com\b/.test(text);
  });
  if (malformedBrandQuery) {
    issues.push('malformed_direct_query');
  }

  const hasDirect = queries.some((q) => q.intent === 'direct' && /\bwhat is\b/i.test(q.text));
  if (!hasDirect) {
    issues.push('missing_direct_query');
  }

  const hasDomainProbe = queries.some((q) => q.text.toLowerCase().includes(`site:${domainRoot}`));
  if (!hasDomainProbe) {
    issues.push('missing_domain_probe');
  }

  return { ok: issues.length === 0, issues };
}

function sanitizeQueryPhrase(raw: string, protectedBrand?: string): string {
  let s = raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')  // camelCase split (brand tokens repaired below)
    .replace(/\s+/g, ' ')
    // Space after sentence punctuation, but never inside a domain or search
    // operator: "site:appscout.co" became "site appscout. co" and quoted
    // brand probes lost their quotes (appscout.co, 17 Dec 2026).
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;!?])(?=\S)/g, '$1 ')
    .replace(/([.:])(?=[^\w"\s])/g, '$1 ')
    .replace(/[^\w\s'"&.:-]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 80);

  // Repair brand token — camelCase split must never touch the canonical brand
  if (protectedBrand && protectedBrand.length > 1) {
    const broken = protectedBrand.replace(/([a-z])([A-Z])/g, '$1 $2');
    if (broken !== protectedBrand) {
      s = s.replace(new RegExp(broken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), protectedBrand);
    }
  }

  return s;
}

function schemaEntriesFromJsonLd(value: unknown): Array<Record<string, unknown>> {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(schemaEntriesFromJsonLd);
  const obj = value as Record<string, unknown>;
  const graph = obj['@graph'];
  if (Array.isArray(graph)) {
    return graph.flatMap(schemaEntriesFromJsonLd);
  }
  return [obj];
}

function schemaTypeNames(rawType: unknown): string[] {
  if (Array.isArray(rawType)) return rawType.map((item) => String(item)).filter(Boolean);
  if (rawType) return [String(rawType)];
  return [];
}

function toRootDomain(domain: string): string {
  const cleaned = domain.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const parts = cleaned.split('.').filter(Boolean);
  if (parts.length <= 2) return cleaned;
  return parts.slice(-2).join('.');
}

function extractHost(url: string): string {
  const raw = (url || '').trim();
  if (!raw) return '';
  try {
    const withProto = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    return new URL(withProto).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function classifySentiment(snippet: string): 'positive' | 'neutral' | 'negative' {
  const text = snippet.toLowerCase();
  if (!text) return 'neutral';

  const positive = ['best', 'trusted', 'leader', 'reliable', 'top', 'recommended', 'excellent', 'secure'];
  const negative = ['scam', 'unreliable', 'bad', 'poor', 'problem', 'issue', 'complaint', 'unsafe'];

  const p = positive.reduce((acc, token) => acc + (text.includes(token) ? 1 : 0), 0);
  const n = negative.reduce((acc, token) => acc + (text.includes(token) ? 1 : 0), 0);

  if (n > p) return 'negative';
  if (p > n) return 'positive';
  return 'neutral';
}

function isContextualQuery(query: GeneratedQuery): boolean {
  if (query.intent === 'intent' || query.intent === 'comparative') return true;
  const q = query.text.toLowerCase();
  return /best|tools|software|platform|solution|alternative|compare|vs|how to/.test(q);
}

function getVisibilityWeights(): VisibilityWeights {
  const bmr = Number(process.env.AIVIS_SYNTHESIS_WEIGHT_BMR ?? 0.35);
  const sov = Number(process.env.AIVIS_SYNTHESIS_WEIGHT_SOV ?? 0.35);
  const accuracy = Number(process.env.AIVIS_SYNTHESIS_WEIGHT_ACCURACY ?? 0.30);
  const total = bmr + sov + accuracy;
  if (!Number.isFinite(total) || total <= 0) {
    return { bmr: 0.35, sov: 0.35, accuracy: 0.30 };
  }
  return {
    bmr: bmr / total,
    sov: sov / total,
    accuracy: accuracy / total,
  };
}

function evaluateAccuracy(snippet: string | undefined, valueSignals: string[]): boolean {
  if (!snippet) return false;
  const text = snippet.toLowerCase();
  if (!text) return false;

  const contradictory = ['scam', 'fake', 'unverified', 'not found', 'unknown'];
  if (contradictory.some((token) => text.includes(token))) return false;

  const tokens = valueSignals
    .map((v) => v.toLowerCase().trim())
    .filter((v) => v.length >= 4)
    .flatMap((v) => v.split(/\s+/))
    .filter((t) => t.length >= 4)
    .slice(0, 16);

  if (tokens.length === 0) return true;
  return tokens.some((token) => text.includes(token));
}

// ─── STEP 1: Identity Extraction ─────────────────────────────────────────────

// Marketing-copy contamination markers. A candidate entity name containing
// any of these phrases is almost certainly page title/hero copy, not a brand name.
// Used to strip the descriptor from "Brand—Marketing Tagline" patterns.
const MARKETING_COPY_MARKERS = [
  /\b(powered by|built for|designed for|made for|trusted by)\b/i,
  /\b(ai marketing|ai platform|ai solution|data platform|data solution|analytics platform)\b/i,
  /\b(all.?in.?one|end.?to.?end|next.?gen|enterprise-grade|world.?class|industry.?leading)\b/i,
  /\b(platform|solution|suite|software|tool|service)s?\s+(for|powered|backed|driven)\b/i,
  /\b(big data|machine learning|deep learning|neural network|language model)\b/i,
];

function hasMarketingCopy(s: string): boolean {
  return MARKETING_COPY_MARKERS.some((p) => p.test(s));
}

// Strip brand name from a candidate that looks like "Brand — Marketing tagline".
// Returns just the brand prefix if stripping succeeds, else the original.
function stripMarketingDescriptor(raw: string): string {
  // Split on any title separator: em-dash, en-dash, pipe, colon, bullet, comma
  const parts = raw.split(/[—–|:·,]/);
  if (parts.length >= 2) {
    const prefix = parts[0].trim();
    const suffix = parts.slice(1).join(' ').trim();
    // Only strip if: suffix looks like marketing copy OR prefix is ≤ 3 words
    if (
      hasMarketingCopy(suffix) ||
      suffix.split(/\s+/).length >= 3 ||
      prefix.split(/\s+/).length <= 3
    ) {
      return prefix;
    }
  }
  return raw;
}

// Validate a candidate entity name for use as primaryEntity.
// Returns false for names that are too long, contain marketing copy, or are
// pure schema-type words. Returns true for genuine brand/product names.
function isValidEntityName(s: string): boolean {
  const words = s.trim().split(/\s+/);
  if (words.length > 5) return false; // e.g. "Ahrefs AI Marketing Platform Powered by Big Data"
  if (hasMarketingCopy(s)) return false;
  // Schema type names that leak into candidates
  const SCHEMA_TYPE_WORDS = /^(organization|website|webpage|software|application|corporation|product|service|localbusiness)$/i;
  if (SCHEMA_TYPE_WORDS.test(s.trim())) return false;
  return true;
}


/**
 * Schema entries that name a person or a content fragment, not the brand.
 * Before 15 Dec 2026 every JSON-LD `name` was a brand-name candidate, so the
 * founders listed in aivis.biz's schema ("Ryan Mason", "Kayla Richardson",
 * and first names "Ryan", "Kayla") became brand aliases for mention matching.
 */
const NON_BRAND_SCHEMA_TYPE =
  /^(Person|Question|Answer|ImageObject|VideoObject|Review|Rating|AggregateRating|ListItem|BreadcrumbList|HowToStep|HowToSection|Offer|PropertyValue|ContactPoint|PostalAddress|Place|DefinedTerm|SpeakableSpecification)$/i;

function isNonBrandSchemaEntry(entry: Record<string, unknown>): boolean {
  const types = schemaTypeNames(entry?.['@type']);
  return types.length > 0 && types.every((t) => NON_BRAND_SCHEMA_TYPE.test(t));
}

export function extractIdentity(html: string, domain: string): IdentityExtraction {
  const $ = cheerio.load(html);
  const candidates: string[] = [];

  // og:site_name — most reliable single source, usually just the brand name
  const ogSiteName = $('meta[property="og:site_name"]').attr('content')?.trim();
  if (ogSiteName) candidates.push(ogSiteName);

  // applicationName meta — e.g. <meta name="application-name" content="Ahrefs">
  const appName = $('meta[name="application-name"]').attr('content')?.trim();
  if (appName && appName.length < 40) candidates.push(appName);

  // title tag: split on any separator, take the shortest segment ≤ 3 words
  // "Ahrefs—AI Marketing Platform Powered by Big Data" → "Ahrefs"
  // "HubSpot | CRM, Marketing, Sales & Service" → "HubSpot"
  const title = $('title').text().trim();
  if (title) {
    const stripped = stripMarketingDescriptor(title);
    if (stripped && stripped.length < 60 && isValidEntityName(stripped)) {
      candidates.push(stripped);
    }
  }

  // h1 — only accept if it looks like a brand name (≤ 4 words, no marketing copy)
  // H1s on SaaS homepages are almost always taglines, not brand names.
  // Exception: short H1s (≤ 3 words) that aren't marketing slogans.
  const h1 = $('h1').first().text().trim();
  if (h1 && h1.length < 80) {
    const h1Stripped = stripMarketingDescriptor(h1);
    if (h1Stripped.split(/\s+/).length <= 3 && isValidEntityName(h1Stripped)) {
      candidates.push(h1Stripped);
    }
    // Always push original h1 as a lower-priority alias (for query generation context)
    // but NOT as a primary entity candidate
  }

  // schema.org name property — filter out pure schema-type names
  $('[itemtype*="schema.org"] [itemprop="name"]').each((_i, el) => {
    const scopeType = String($(el).closest('[itemtype]').attr('itemtype') || '');
    if (NON_BRAND_SCHEMA_TYPE.test(scopeType.replace(/^.*\//, ''))) return;
    const t = $(el).text().trim();
    if (t && t.length < 60 && isValidEntityName(t)) candidates.push(t);
  });

  // JSON-LD @name — Organization/Product/WebSite name fields are reliable brand signals
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const data = JSON.parse($(el).html() ?? '{}');
      const entries = schemaEntriesFromJsonLd(data);
      for (const entry of entries) {
        if (entry && typeof entry.name === 'string' && !isNonBrandSchemaEntry(entry)) {
          const n = stripMarketingDescriptor(entry.name.trim());
          if (n.length < 60 && isValidEntityName(n)) candidates.push(n);
        }
      }
    } catch { /* ignore malformed JSON-LD */ }
  });

  // ── Extended entity signals (P0.1 EntitySignalSet) ──────────────────────────
  const rawTitle = $('title').first().text().trim();
  const rawMetaDescription = $('meta[name="description"]').attr('content')?.trim();
  const rawCanonical = $('link[rel="canonical"]').attr('href')?.trim();
  const rawOgTitle = $('meta[property="og:title"]').attr('content')?.trim();
  const rawOgDescription = $('meta[property="og:description"]').attr('content')?.trim();
  const rawOgSiteName = ogSiteName; // already extracted above
  const rawTwitterTitle = ($('meta[name="twitter:title"]').attr('content') ?? $('meta[property="twitter:title"]').attr('content'))?.trim();
  const rawTwitterDescription = ($('meta[name="twitter:description"]').attr('content') ?? $('meta[property="twitter:description"]').attr('content'))?.trim();
  const rawFavicon = ($('link[rel="icon"]').attr('href') ?? $('link[rel="shortcut icon"]').attr('href'))?.trim();

  // JSON-LD: alternateNames, sameAs, organizationName (richer alias/graph signals)
  const jsonLdAlternateNames: string[] = [];
  const jsonLdSameAs: string[] = [];
  let jsonLdOrganizationName: string | undefined;

  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const d = JSON.parse($(el).html() ?? '{}');
      const entries = schemaEntriesFromJsonLd(d);
      for (const entry of entries) {
        if (!entry) continue;
        // A founder's or author's alternateName/sameAs is not the brand's.
        if (isNonBrandSchemaEntry(entry)) continue;
        // organizationName: prefer Organization/LocalBusiness/WebSite entries
        const types = schemaTypeNames(entry?.['@type']);
        const isOrg = types.some((t) => /Organization|WebSite|LocalBusiness|Corporation|NGO/i.test(t));
        if (isOrg && typeof entry.name === 'string' && !jsonLdOrganizationName) {
          jsonLdOrganizationName = entry.name.trim();
        }
        // alternateNames
        const altName = entry['alternateName'];
        if (typeof altName === 'string' && altName.trim()) {
          jsonLdAlternateNames.push(altName.trim());
        } else if (Array.isArray(altName)) {
          for (const a of altName) {
            if (typeof a === 'string' && a.trim()) jsonLdAlternateNames.push(a.trim());
          }
        }
        // sameAs
        const sa = entry['sameAs'];
        if (typeof sa === 'string' && sa.trim()) {
          jsonLdSameAs.push(sa.trim());
        } else if (Array.isArray(sa)) {
          for (const s of sa) {
            if (typeof s === 'string' && s.trim()) jsonLdSameAs.push(s.trim());
          }
        }
      }
    } catch { /* ignore */ }
  });

  // Breadcrumb: BreadcrumbList JSON-LD item names + DOM breadcrumb nav text
  const breadcrumbItems: string[] = [];
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const d = JSON.parse($(el).html() ?? '{}');
      const entries = schemaEntriesFromJsonLd(d);
      for (const entry of entries) {
        const types = schemaTypeNames(entry?.['@type']);
        if (!types.some((t) => /BreadcrumbList/i.test(t))) continue;
        const items = entry['itemListElement'];
        if (Array.isArray(items)) {
          for (const item of items) {
            const name = typeof item === 'object' && item !== null ? (item as Record<string, unknown>)['name'] : undefined;
            if (typeof name === 'string' && name.trim()) breadcrumbItems.push(name.trim());
          }
        }
      }
    } catch { /* ignore */ }
  });
  // DOM breadcrumb fallback: <nav aria-label="breadcrumb"> or <ol class="breadcrumb">
  if (breadcrumbItems.length === 0) {
    $('nav[aria-label*="breadcrumb"], ol.breadcrumb, [class*="breadcrumb"]').find('a, li, span').each((_i, el) => {
      const t = $(el).text().trim();
      if (t && t.length < 60 && !breadcrumbItems.includes(t)) breadcrumbItems.push(t);
    });
  }

  // Collect JSON-LD @types now: the script tags are removed just below.
  const jsonLdTypesBeforeCleanup: string[] = [];
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const d = JSON.parse($(el).html() ?? '{}');
      for (const entry of schemaEntriesFromJsonLd(d)) {
        jsonLdTypesBeforeCleanup.push(...schemaTypeNames(entry?.['@type']));
      }
    } catch { /* ignore */ }
  });

  // alternateNames also feed the candidates pool as lower-priority name signals
  for (const altName of jsonLdAlternateNames) {
    if (altName.length < 60 && isValidEntityName(altName)) candidates.push(altName);
  }

  // Strip script/style/noscript/svg before extracting body text — otherwise JS
  // runtime tokens (void 0, null, function(){}, etc.) pollute topic detection,
  // bigram extraction, and query generation.
  $('script, style, noscript, svg, iframe').remove();
  const bodyText = $('body').text() || $.text();

  // Copyright footer fallback — "© 2024 Ahrefs Pte. Ltd." → "Ahrefs"
  const copyMatch = /©\s*\d{4}\s+([A-Z][A-Za-z0-9 &,.-]{2,40})/.exec(bodyText);
  if (copyMatch?.[1]) {
    const brand = copyMatch[1].trim().split(/\s+(Inc|Ltd|LLC|Corp|Pte|GmbH|BV|SAS|AG|Co)\b/)[0].trim();
    if (brand && isValidEntityName(brand)) candidates.push(brand);
  }

  // Domain-name fallback: "ahrefs.com" → "Ahrefs"
  const domainBrand = domain
    .replace(/^www\./, '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9]/g, ' ')
    .trim();
  if (domainBrand) candidates.push(domainBrand.charAt(0).toUpperCase() + domainBrand.slice(1));

  // Deduplicate preserving insertion order (highest-priority sources inserted first)
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const c of candidates) {
    const key = c.toLowerCase().trim();
    if (key && !seen.has(key)) { seen.add(key); unique.push(c); }
  }

  // Reject pure location words, generic labels, and schema-type strings as primary.
  const REJECT_AS_PRIMARY = /^(home|welcome|about|contact|services?|blog|news|search|login|sign\s*in|get\s*started|organization|website|product)$/i;
  const isLikelyPureLocation = (s: string) => {
    const words = s.trim().split(/\s+/);
    return words.length <= 2 && words.every((w) => /^[A-Z][a-z]{2,}$/.test(w) || /^[A-Z]{2}$/.test(w));
  };

  const goodCandidates = unique.filter(
    (c) => !REJECT_AS_PRIMARY.test(c.trim()) && !(isLikelyPureLocation(c) && unique.length > 1),
  );
  const primary = goodCandidates[0] ?? unique[0] ?? domainBrand ?? domain.replace(/\.[^.]+$/, '');
  const aliases = unique.filter((c) => c !== primary).slice(0, 4);

  // Collect schema types
  const schemaTypes: string[] = [];
  $('[itemtype]').each((_i, el) => {
    const t = $(el).attr('itemtype') ?? '';
    const m = /schema\.org\/(\w+)/.exec(t);
    if (m?.[1]) schemaTypes.push(m[1]);
  });
  // JSON-LD types were read here from the DOM, but the script tags were
  // already removed above (body-text cleanup), so schema_types was always []
  // (aivis.biz 15 Dec: 16 JSON-LD nodes, identity reported none). Use the
  // types collected before that removal.
  schemaTypes.push(...jsonLdTypesBeforeCleanup);

  const h1Texts: string[] = [];
  const rawH1Texts: string[] = [];
  const rawH2Texts: string[] = [];
  $('h1').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && t.length < 80) { h1Texts.push(t); rawH1Texts.push(t); }
  });
  $('h2').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && t.length < 120) { h1Texts.push(t); rawH2Texts.push(t); }
  });

  // Repeated phrases: crude 2–4-word n-gram frequency
  const words = bodyText.replace(/[^a-zA-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const bigramCounts = new Map<string, number>();
  for (let i = 0; i < words.length - 1; i++) {
    const bg = `${words[i].toLowerCase()} ${words[i + 1].toLowerCase()}`;
    bigramCounts.set(bg, (bigramCounts.get(bg) ?? 0) + 1);
  }
  const repeatedPhrases = [...bigramCounts.entries()]
    .filter(([, c]) => c >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([phrase]) => phrase);

  // Extract address locality + publisher/media signals from JSON-LD
  let addressLocality: string | undefined;
  let hasPublisherEntity = false; // true when JSON-LD declares a publisher/broadcaster
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const d = JSON.parse($(el).html() ?? '{}');
      const entries = schemaEntriesFromJsonLd(d);
      for (const entry of entries) {
        // Address locality
        if (!addressLocality) {
          const addr = entry?.['address'] as Record<string, unknown> | undefined;
          const locality = addr?.['addressLocality'] ?? addr?.['addressRegion'];
          if (typeof locality === 'string' && locality.length > 1) {
            addressLocality = locality.trim();
          }
        }
        // Publisher entity: a JSON-LD "publisher" property signals a media/editorial page
        if (!hasPublisherEntity) {
          const pub = entry?.['publisher'];
          if (pub && typeof pub === 'object') hasPublisherEntity = true;
          // Also detect when the root type is a media-related schema
          const types = schemaTypeNames(entry?.['@type']);
          if (types.some((t) => /BroadcastService|BroadcastChannel|NewsMediaOrganization|TVSeries|RadioStation/i.test(t))) {
            hasPublisherEntity = true;
          }
        }
      }
    } catch { /* ignore */ }
  });

  // Determine business category for query template selection
  const deduped = [...new Set(schemaTypes)];
  const LOCAL_SERVICE_TYPES = new Set([
    'LocalBusiness', 'MedicalBusiness', 'HealthAndBeautyBusiness', 'Physician',
    'MedicalClinic', 'Dentist', 'LegalService', 'FinancialService', 'Optician',
    'HairSalon', 'SpaOrBeautyBusiness', 'AutoRepair', 'HomeAndConstructionBusiness',
    'FoodEstablishment', 'Restaurant', 'CafeOrCoffeeShop', 'Plumber', 'Electrician',
    'RealEstateAgent', 'InsuranceAgency', 'AccountingService', 'VeterinaryCare',
  ]);
  const SOFTWARE_TYPES = new Set(['SoftwareApplication', 'WebApplication', 'MobileApplication']);
  // WebPage and WebSite are intentionally excluded — they are too generic (every
  // SaaS tool also declares them). Media classification for sites that only have
  // WebSite/WebPage schema must rely on the isMediaContent body/meta heuristic below.
  const MEDIA_TYPES = new Set([
    'Article', 'Blog', 'NewsArticle', 'BlogPosting',
    'TVSeries', 'Movie', 'MusicAlbum', 'MusicGroup', 'RadioStation',
    'BroadcastService', 'BroadcastChannel', 'VideoObject',
  ]);
  const ECOMMERCE_TYPES = new Set(['Product', 'ItemList', 'Store', 'ShoppingCenter']);

  // Read OG/meta surfaces for media signals — these are populated before JS
  // executes and reliably describe the page purpose for publisher sites.
  const ogDescription = ($('meta[property="og:description"]').attr('content') ?? '').toLowerCase();
  const ogType = ($('meta[property="og:type"]').attr('content') ?? '').toLowerCase();
  const metaDescription = ($('meta[name="description"]').attr('content') ?? '').toLowerCase();
  const metaSurface = `${ogDescription} ${metaDescription} ${ogType}`;

  // Content-based media heuristic: fires on patterns that only appear on
  // media/publisher/entertainment sites. Runs BEFORE the software heuristic
  // because media sites also say "sign up" (streaming accounts, newsletters).
  // Checks both OG/meta (reliable, no JS needed) and body text.
  const isMediaContent = (
    // OG/meta surface: strong publisher signals
    /\b(entertainment|television|broadcast|music video|celebrity|network|streaming|tv show|cable channel|hip.hop|r&b|reality show)\b/i.test(metaSurface) ||
    // og:type is explicitly set to a media category
    /^(video\.|music\.|article)/i.test(ogType) ||
    // Body text: operational media vocabulary (schedule, on-air, episodes)
    /\b(watch now|what to watch|streaming|tv show|episodes?|seasons?|music video|entertainment news|schedule|on air|broadcast|network|channel|hip.hop|r&b)\b/i.test(
      bodyText.slice(0, 3000),
    ) ||
    // H1 explicitly editorial
    /\b(watch now|what to watch|new episodes?)\b/i.test((h1Texts[0] ?? '') + ' ' + (h1Texts[1] ?? '')) ||
    // JSON-LD publisher entity: any page that declares a publisher is editorial content
    hasPublisherEntity
  );

  let businessCategory: IdentityExtraction['businessCategory'] = 'generic';
  if (deduped.some((t) => SOFTWARE_TYPES.has(t))) businessCategory = 'software';
  else if (deduped.some((t) => ECOMMERCE_TYPES.has(t))) businessCategory = 'ecommerce';
  else if (deduped.some((t) => MEDIA_TYPES.has(t)) || isMediaContent) businessCategory = 'media';
  else if (deduped.some((t) => LOCAL_SERVICE_TYPES.has(t))) businessCategory = 'local_service';
  else if (
    // Heuristic: domain or H1 contains health/service keywords and no software schema
    /chiro|dental|clinic|wellness|therapy|physio|optom|vet|plumb|hvac|roofing|landscap|salon|spa|attorney|lawyer|cpa\b/i.test(
      domain + ' ' + (h1Texts[0] ?? ''),
    )
  ) {
    businessCategory = 'local_service';
  } else if (
    // Heuristic: body text mentions software/tool indicators that aren't in schema (common for
    // SaaS tools that only declare Organization schema, e.g. Ahrefs, Semrush, Notion).
    // Excluded if media content was detected above.
    !isMediaContent &&
    /\b(dashboard|analytics|api|integration|export|csv|webhook|pricing plan|free trial|sign up|log in|get started|features?|keyword|backlink|seo|crm|saas|b2b)\b/i.test(
      bodyText.slice(0, 2000),
    )
  ) {
    businessCategory = 'software';
  }

  const productTopics = extractProductTopics(bodyText);

  // ── Build EntitySignalSet ──────────────────────────────────────────────────
  const entitySignals: EntitySignalSet = {
    title: rawTitle || undefined,
    metaDescription: rawMetaDescription || undefined,
    canonical: rawCanonical || undefined,
    ogTitle: rawOgTitle || undefined,
    ogDescription: rawOgDescription || undefined,
    ogSiteName: rawOgSiteName || undefined,
    twitterTitle: rawTwitterTitle || undefined,
    twitterDescription: rawTwitterDescription || undefined,
    organizationName: jsonLdOrganizationName,
    alternateNames: [...new Set(jsonLdAlternateNames)],
    sameAs: [...new Set(jsonLdSameAs)],
    schemaTypes: deduped.slice(0, 8),
    favicon: rawFavicon || undefined,
    breadcrumb: breadcrumbItems.slice(0, 8),
    h1: rawH1Texts.slice(0, 4),
    h2: rawH2Texts.slice(0, 6),
  };

  // ── Build EntityGraph ──────────────────────────────────────────────────────
  const sanitizedPrimary = sanitizeName(primary);
  const graphAliases = new Set<string>();

  // All name variants of the primary entity
  const allKnownNames = [sanitizedPrimary, ...aliases.map(sanitizeName), ...jsonLdAlternateNames];
  for (const n of allKnownNames) {
    if (!n || n === sanitizedPrimary) continue;
    graphAliases.add(n);
    // No-space variant: "Peec AI" → "PeecAI"
    const noSpace = n.replace(/\s+/g, '');
    if (noSpace.toLowerCase() !== n.toLowerCase().replace(/\s+/g, '') || noSpace !== n) {
      graphAliases.add(noSpace);
    }
    // CamelCase split: "AiVIS" → "Ai VIS" or "AI VIS"
    const camelSplit = n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').trim();
    if (camelSplit !== n) graphAliases.add(camelSplit);
    // First word of multi-word names (≥ 4 chars)
    const firstWord = n.split(/\s+/)[0];
    if (firstWord && firstWord.length >= 4 && firstWord !== n) graphAliases.add(firstWord);
  }

  // Domain root as alias: "aivis.biz" → "aivis"
  const domainRoot = domain.replace(/^www\./, '').replace(/\.[^.]+$/, '');
  if (domainRoot && domainRoot.toLowerCase() !== sanitizedPrimary.toLowerCase()) {
    graphAliases.add(domainRoot);
  }

  // sameAs → domains and social profiles
  const graphDomains = new Set<string>([domain]);
  const socialProfiles: string[] = [];
  const SOCIAL_DOMAINS = /\b(twitter\.com|x\.com|linkedin\.com|facebook\.com|instagram\.com|github\.com|youtube\.com|tiktok\.com|crunchbase\.com)\b/i;
  let wikipediaUrl: string | undefined;
  let wikidataUrl: string | undefined;
  for (const sa of jsonLdSameAs) {
    try {
      const host = new URL(sa).hostname.replace(/^www\./, '');
      graphDomains.add(host);
      if (/wikipedia\.org/i.test(host)) wikipediaUrl = sa;
      else if (/wikidata\.org/i.test(host)) wikidataUrl = sa;
      else if (SOCIAL_DOMAINS.test(sa)) socialProfiles.push(sa);
    } catch { /* ignore malformed URLs */ }
  }

  const schemaNames: string[] = [];
  if (jsonLdOrganizationName) schemaNames.push(jsonLdOrganizationName);
  // Add other JSON-LD names from candidates that weren't chosen as primary
  for (const c of candidates.slice(0, 6)) {
    if (c !== primary && c.length < 60 && !schemaNames.includes(c)) schemaNames.push(c);
  }

  const entityGraph: EntityGraph = {
    canonical: sanitizedPrimary,
    aliases: [...graphAliases].filter(Boolean).slice(0, 12),
    domains: [...graphDomains].slice(0, 8),
    sameAs: jsonLdSameAs.slice(0, 16),
    socialProfiles: socialProfiles.slice(0, 8),
    schemaNames: schemaNames.slice(0, 6),
    alternateNames: entitySignals.alternateNames,
    wikipediaUrl,
    wikidataUrl,
  };

  return {
    primaryEntity: sanitizedPrimary,
    aliases: aliases.map(sanitizeName),
    domain,
    schemaTypes: deduped.slice(0, 6),
    h1Texts: h1Texts.slice(0, 4),
    repeatedPhrases,
    addressLocality,
    businessCategory,
    productTopics,
    entitySignals,
    entityGraph,
  };
}

// ─── STEP 2: Query Generation ─────────────────────────────────────────────────

const TLD_QUALIFIERS: Record<string, string> = { ai: 'AI', io: 'IO', app: 'App' };

const STOP_PREFIXES_RE = /^(sign up|log in|get start|click here|learn more|read more|view all|see all)/i;

// Single-word brand names that collide with common English vocabulary or well-known products
const AMBIGUOUS_COLLISION_WORDS = new Set([
  'nova', 'peak', 'apex', 'atlas', 'pulse', 'surge', 'drift', 'shift', 'wave', 'flow',
  'edge', 'spark', 'flux', 'prism', 'orbit', 'quest', 'relay', 'boost', 'burst', 'dash',
  'echo', 'flame', 'glow', 'halo', 'ink', 'jolt', 'kinetic', 'leap', 'mint', 'nexus',
  // Common English words used as brand names — high collision risk
  'open', 'signal', 'arc', 'linear', 'plain', 'notion', 'craft', 'frame', 'bridge',
  'canvas', 'pivot', 'grid', 'stack', 'base', 'core', 'hub', 'lab', 'link', 'node',
  'path', 'root', 'seed', 'source', 'stream', 'tap', 'track', 'note', 'task', 'list',
  'board', 'card', 'form', 'view', 'build', 'plan', 'goal', 'team', 'tool', 'data',
  'chat', 'meet', 'call', 'live', 'play', 'run', 'fly', 'loop', 'dial', 'cast',
]);

// Common English word tokens — used to detect multi-word generic phrases as brand names
// (e.g. "Job Search", "Just a Moment", "Quick Start")
const GENERIC_ENGLISH_TOKENS = new Set([
  'a', 'an', 'the', 'in', 'on', 'at', 'by', 'for', 'to', 'of', 'is', 'it', 'me',
  'just', 'quick', 'fast', 'good', 'best', 'top', 'new', 'old', 'big', 'free', 'real',
  'open', 'close', 'start', 'stop', 'get', 'set', 'run', 'go', 'use', 'find', 'now',
  'search', 'job', 'work', 'home', 'page', 'site', 'web', 'app', 'net', 'hub', 'soon',
  'base', 'core', 'lab', 'link', 'node', 'path', 'root', 'seed', 'source', 'tap', 'one',
  'track', 'note', 'task', 'list', 'board', 'card', 'form', 'view', 'edit', 'add', 'two',
  'send', 'save', 'share', 'build', 'make', 'help', 'more', 'less', 'all', 'any', 'some',
  'moment', 'time', 'day', 'week', 'month', 'year', 'today', 'plan', 'goal', 'team', 'no',
  'user', 'tool', 'data', 'file', 'code', 'chat', 'meet', 'call', 'live', 'play', 'not',
]);

/**
 * Entity-specific mention patterns for well-known brands whose citations appear
 * in natural language forms that string-alias matching misses entirely.
 *
 * Each entry maps a root domain to an array of RegExp patterns that, when matched
 * against a combined title+url+snippet string, count as a confirmed entity mention.
 * Patterns are applied AFTER alias matching as a fallback resolution layer.
 *
 * This is the TypeScript equivalent of the embedding-based MentionResolver:
 * for high-recall entities we enumerate the mention space deterministically;
 * for long-tail entities a future embedding endpoint will handle fuzzy resolution.
 */
const ENTITY_MENTION_PATTERNS: Record<string, RegExp[]> = {
  'reddit.com': [
    /\br\/\w+/i,                                   // r/programming, r/videos, r/AskReddit
    /\bsubreddit\b/i,                              // subreddit discussions
    /\breddit\s+user/i,                            // reddit users
    /\breddit\s+thread/i,                          // reddit thread
    /\breddit\s+post/i,                            // reddit post
    /\breddit\s+comment/i,                         // reddit comment
    /\baccording\s+to\s+reddit\b/i,               // according to reddit
    /\bfound\s+on\s+reddit\b/i,                   // found on reddit
    /\breddit\s+discussion/i,                      // reddit discussion
    /\bposted\s+(on|to)\s+reddit\b/i,             // posted on reddit
    /\bold\.reddit\.com/i,                         // old.reddit.com
    /\bnp\.reddit\.com/i,                          // np.reddit.com
    /\bm\.reddit\.com/i,                           // m.reddit.com
  ],
  'youtube.com': [
    /\byoutube\s+video/i,
    /\byoutube\s+channel/i,
    /\byoutu\.be\b/i,
    /\byt\s+video\b/i,
    /\bwatch\s+on\s+youtube\b/i,
    /\byoutube\s+creator/i,
  ],
  'wikipedia.org': [
    /\bwikipedia\s+article/i,
    /\bwikipedia\s+page/i,
    /\baccording\s+to\s+wikipedia\b/i,
    /\bwiki\s+article\b/i,
    /\ben\.wikipedia/i,
  ],
  'twitter.com': [
    /\btweet\b/i,
    /\bx\.com\/\w+/i,
    /\btwitter\s+user/i,
    /\bposted\s+on\s+x\b/i,
    /\bposted\s+on\s+twitter\b/i,
  ],
  'x.com': [
    /\btweet\b/i,
    /\bx\.com\/\w+/i,
    /\bposted\s+on\s+x\b/i,
    /\bposted\s+on\s+twitter\b/i,
  ],
  'linkedin.com': [
    /\blinkedin\s+post/i,
    /\blinkedin\s+profile/i,
    /\blinkedin\s+article/i,
    /\bon\s+linkedin\b/i,
  ],
  'github.com': [
    /\bgithub\s+repo/i,
    /\bgithub\s+repository/i,
    /\bgithub\.com\/\w+/i,
    /\bopen[\s-]source\s+(on|via)\s+github\b/i,
    /\bpull\s+request\b/i,
    /\bgit\s+repository\b/i,
  ],
};

/**
 * Test whether a combined text string (title + url + snippet) contains
 * any entity-specific mention patterns for the given domain.
 * Returns true if any pattern matches — a confirmed entity mention.
 */
function testMentionPatterns(combined: string, domain: string): boolean {
  const rootDomain = toRootDomain(domain);
  const patterns = ENTITY_MENTION_PATTERNS[rootDomain];
  if (!patterns || patterns.length === 0) return false;
  return patterns.some(p => p.test(combined));
}

/**
 * Globally recognized brands that need no disambiguation. Querying "what is Reddit reddit.com"
 * is strictly worse than "what is Reddit" — these entities have universal AI training coverage
 * and should always receive Tier 5 (full-confidence) policy: no domain suffix, no restriction.
 */
const WELL_KNOWN_DOMAINS = new Set([
  'reddit.com', 'google.com', 'youtube.com', 'facebook.com', 'instagram.com',
  'x.com', 'twitter.com', 'linkedin.com', 'wikipedia.org', 'amazon.com',
  'netflix.com', 'apple.com', 'microsoft.com', 'github.com', 'stackoverflow.com',
  'nytimes.com', 'bbc.com', 'bbc.co.uk', 'cnn.com', 'theguardian.com',
  'wired.com', 'techcrunch.com', 'forbes.com', 'bloomberg.com', 'wsj.com',
  'openai.com', 'anthropic.com', 'huggingface.co', 'stripe.com', 'shopify.com',
  'airbnb.com', 'uber.com', 'lyft.com', 'spotify.com', 'discord.com',
  'slack.com', 'notion.so', 'figma.com', 'dropbox.com', 'zoom.us',
]);

/**
 * Build entity profile: multi-dimensional assessment of entity uncertainty.
 * Generates EntityProfile for use in policy derivation.
 */
function profileEntity(identity: IdentityExtraction, canonicalName: string): EntityProfile {
  // Globally recognized brands skip the ambiguity pipeline entirely.
  // Their absence from an audit is never a "pipeline failure to recognize them" —
  // it's a genuine citation gap worth surfacing clearly.
  const rootDomain = toRootDomain(identity.domain);
  if (WELL_KNOWN_DOMAINS.has(rootDomain)) {
    return {
      name: canonicalName,
      ambiguityScore: 0,
      genericnessScore: 0,
      entityConfidence: 1.0,
      brandRecognition: 1.0,
      categoryConfidence: 0.9,
      domainConfidence: 1.0,
      schemaConfidence: 1.0,
      aliasConfidence: 1.0,
    };
  }
  const { primaryEntity: name, schemaTypes, aliases, productTopics, entitySignals, entityGraph } = identity;

  // ─── Ambiguity Score (0 = unambiguous, 1 = highly ambiguous)
  let ambiguityScore = 0;
  const nameLen = name.replace(/\s/g, '').length;
  if (nameLen <= 3) ambiguityScore += 0.4;
  else if (nameLen <= 6) ambiguityScore += 0.25;
  if (AMBIGUOUS_COLLISION_WORDS.has(name.toLowerCase())) ambiguityScore += 0.3;
  if (schemaTypes.length === 0) ambiguityScore += 0.2;
  if (aliases.length === 0 && entityGraph.aliases.length === 0) ambiguityScore += 0.15;
  if (canonicalName !== name) ambiguityScore += 0.1;

  // Common-language phrase detection: multi-word names where every token is a
  // generic English word signal a high collision risk ("Job Search", "Just a Moment").
  const nameLower = name.toLowerCase();
  const tokens = nameLower.split(/\s+/).filter(Boolean);
  let genericRatio = 0;
  if (tokens.length >= 2) {
    const genericTokenCount = tokens.filter((t) => GENERIC_ENGLISH_TOKENS.has(t)).length;
    genericRatio = genericTokenCount / tokens.length;
    if (genericRatio >= 1.0) ambiguityScore += 0.3;       // fully generic phrase
    else if (genericRatio >= 0.67) ambiguityScore += 0.15; // mostly generic
  }

  ambiguityScore = Math.min(1, ambiguityScore);

  // ─── Genericness Score (0 = clear brand, 1 = pure common-language concept)
  const genericnessScore = tokens.length >= 2 ? genericRatio : 0;

  // ─── Category Confidence (0 = unknown, 1 = clear category from page)
  const categoryConfidence = productTopics.length > 0 ? Math.min(1, 0.5 + productTopics.length * 0.25) : 0.2;

  // ─── Domain Confidence (how distinctive the domain is)
  const domain = identity.domain.toLowerCase();
  const isDomainBrand = domain.split('.')[0] === name.toLowerCase().replace(/\s/g, '');
  // Canonical URL matching domain is an additional domain-brand confirmation
  const canonicalMatchesDomain = entitySignals.canonical
    ? entitySignals.canonical.includes(domain)
    : false;
  const domainConfidence = isDomainBrand ? (canonicalMatchesDomain ? 0.95 : 0.9) : 0.6;

  // ─── Schema Confidence (structured data coverage + Wikipedia/Wikidata bonus)
  let schemaConfidence = schemaTypes.length > 0 ? Math.min(0.8, schemaTypes.length * 0.3) : 0;
  // Wikipedia/Wikidata sameAs = very high-confidence entity signal (third-party corroboration)
  if (entityGraph.wikipediaUrl) schemaConfidence = Math.min(1, schemaConfidence + 0.25);
  if (entityGraph.wikidataUrl) schemaConfidence = Math.min(1, schemaConfidence + 0.15);
  // ogSiteName == primaryEntity is another strong brand signal
  if (entitySignals.ogSiteName && entitySignals.ogSiteName.toLowerCase() === name.toLowerCase()) {
    schemaConfidence = Math.min(1, schemaConfidence + 0.10);
  }

  // ─── Alias Confidence (secondary identity signals)
  // Now uses entityGraph.aliases (enriched) rather than just the raw candidates list
  const totalAliasCount = new Set([...aliases, ...entityGraph.alternateNames, ...entityGraph.aliases]).size;
  const aliasConfidence = totalAliasCount > 0 ? Math.min(1, 0.25 + totalAliasCount * 0.15) : 0;

  // ─── Entity Confidence (composite: weighted certainty across all signals)
  const entityConfidence =
    categoryConfidence * 0.35 +
    domainConfidence * 0.25 +
    schemaConfidence * 0.25 +
    aliasConfidence * 0.15;

  // ─── Brand Recognition (proxy for market maturity / AI model awareness)
  // Wikipedia presence elevates brand recognition significantly — if Wikipedia has an article,
  // AI training data almost certainly contains this entity.
  const wikiBonus = entityGraph.wikipediaUrl ? 0.3 : (entityGraph.wikidataUrl ? 0.15 : 0);
  const brandRecognition = Math.min(1, schemaConfidence * 0.5 + aliasConfidence * 0.5 + wikiBonus);

  return {
    name,
    ambiguityScore,
    genericnessScore,
    entityConfidence,
    brandRecognition,
    categoryConfidence,
    domainConfidence,
    schemaConfidence,
    aliasConfidence,
  };
}

/**
 * Derive query policy from entity profile.
 * This determines which query families are allowed BEFORE any templates are selected.
 *
 * Policy-driven architecture: families are constrained by entity uncertainty,
 * not selected after the fact.
 */
function derivePolicy(profile: EntityProfile): QueryPolicy {
  // ── Tier 0: Generic concept (not a brand at all)
  // Multi-word names composed entirely of common English words with low entity signal
  // (e.g. "Job Search", "Just a Moment", "Quick Start") are category concepts, not brands.
  // Generating brand queries for them produces nonsense like "Job Search indeed.com reviews".
  // Instead, pivot to category-only queries that use the page's topic/category, not the name.
  const isGenericConcept = profile.genericnessScore >= 0.8 && profile.entityConfidence < 0.65;
  if (isGenericConcept) {
    return {
      mode: 'categoryOnly',
      isCategoryMode: true,
      allowBrandOnly: false,
      requireDomain: false,
      requireCategory: true,
      allowedFamilies: ['categoryQualified', 'problemSolution', 'useCase'],
      blockedFamilies: ['definition', 'reviews', 'pricing', 'comparison', 'alternatives', 'trust', 'domainQualified'],
      maxQueries: 10,
    };
  }

  // ── Tier 1: Restricted — highly ambiguous + no clear category
  const isHighlyAmbiguous = profile.ambiguityScore > 0.8;
  const hasWeakCategory = profile.categoryConfidence < 0.6;
  const isRestricted = isHighlyAmbiguous && hasWeakCategory;

  if (isRestricted) {
    return {
      mode: 'restricted',
      isCategoryMode: false,
      allowBrandOnly: false,
      requireDomain: true,
      requireCategory: false,
      allowedFamilies: ['domainQualified'],
      blockedFamilies: ['definition', 'reviews', 'pricing', 'comparison', 'alternatives', 'trust'],
      maxQueries: 8,
    };
  }

  // ── Tier 2: Highly ambiguous but has category — safe families only
  if (isHighlyAmbiguous) {
    return {
      mode: 'ambiguous',
      isCategoryMode: false,
      allowBrandOnly: false,
      requireDomain: true,
      requireCategory: true,
      allowedFamilies: ['domainQualified', 'categoryQualified', 'problemSolution', 'useCase'],
      blockedFamilies: ['definition', 'reviews', 'pricing', 'comparison', 'alternatives', 'trust'],
      maxQueries: 12,
    };
  }

  // ── Tier 3: Emerging brand — real but new/niche brand with low market recognition
  // entityConfidence is decent (page clearly describes one entity) but schema and
  // aliases are sparse, meaning AI models haven't indexed much about this brand.
  // Comparison, reviews, alternatives, pricing produce false negatives here: the
  // absence of results reflects market immaturity, not a citation gap.
  if (profile.entityConfidence >= 0.65 && profile.brandRecognition < 0.30) {
    return {
      mode: 'emergingBrand',
      isCategoryMode: false,
      allowBrandOnly: false,
      requireDomain: true,
      requireCategory: false,
      allowedFamilies: ['domainQualified', 'problemSolution', 'useCase', 'featureExploration'],
      blockedFamilies: ['reviews', 'alternatives', 'comparison', 'pricing', 'definition', 'trust'],
      maxQueries: 12,
    };
  }

  // ── Tier 4: Qualified — ambiguity >= 0.6 OR low entity confidence
  // Catches names that aren't obviously ambiguous but lack corroborating page signals.
  // comparison removed: assumes market awareness that ambiguous entities don't have.
  if (profile.ambiguityScore >= 0.6 || profile.entityConfidence < 0.75) {
    return {
      mode: 'ambiguous',
      isCategoryMode: false,
      allowBrandOnly: false,
      requireDomain: true,
      requireCategory: profile.categoryConfidence >= 0.5,
      allowedFamilies: ['domainQualified', 'categoryQualified', 'problemSolution', 'useCase', 'featureExploration'],
      blockedFamilies: ['definition', 'reviews', 'pricing', 'alternatives', 'comparison'],
      maxQueries: 14,
    };
  }

  // ── Tier 5: High confidence — full family access, brand-only probes permitted
  return {
    mode: 'normal',
    isCategoryMode: false,
    allowBrandOnly: true,
    requireDomain: false,
    requireCategory: false,
    allowedFamilies: ['definition', 'reviews', 'pricing', 'comparison', 'alternatives', 'trust', 'domainQualified', 'categoryQualified', 'problemSolution', 'useCase', 'featureExploration'],
    blockedFamilies: [],
    maxQueries: 16,
  };
}

// ─── Entity Profiling ─────────────────────────────────────────────────────────

/**
 * EntityProfile: measures of uncertainty about the entity.
 * Used to derive QueryPolicy before any templates are chosen.
 */
interface EntityProfile {
  name: string;
  ambiguityScore: number;           // 0 = unambiguous, 1 = highly ambiguous
  genericnessScore: number;         // 0 = proper noun/brand, 1 = pure common-language phrase
  entityConfidence: number;         // composite: weighted certainty across all signals
  brandRecognition: number;         // 0 = unknown/emerging, 1 = well-established in market
  categoryConfidence: number;       // 0 = no category, 1 = clear category
  domainConfidence: number;         // 0 = weak, 1 = strong domain signal
  schemaConfidence: number;         // 0 = no schema, 1 = rich schema
  aliasConfidence: number;          // 0 = no aliases, 1 = strong aliases
}

// ─── Query Families (Risk-Tiered) ─────────────────────────────────────────────

type SafeQueryFamily = 'domainQualified' | 'categoryQualified' | 'problemSolution' | 'useCase' | 'featureExploration';
type RiskyQueryFamily = 'definition' | 'reviews' | 'pricing' | 'comparison' | 'alternatives' | 'trust';

type QueryFamily = SafeQueryFamily | RiskyQueryFamily;

interface QueryPolicy {
  mode: 'normal' | 'ambiguous' | 'restricted' | 'categoryOnly' | 'emergingBrand';
  allowBrandOnly: boolean;
  requireDomain: boolean;
  requireCategory: boolean;
  allowedFamilies: QueryFamily[];
  blockedFamilies: QueryFamily[];
  maxQueries: number;               // reduce for highly ambiguous entities
  /** When true the generator replaces brand queries with generic category queries */
  isCategoryMode: boolean;
}

type GenerationMode = 'high_confidence' | 'medium_confidence' | 'ambiguous';

/**
 * Query context: the policy output, passed to generator BEFORE family selection.
 * The generator iterates over allowedFamilies, never attempts blocked families.
 */
interface QueryContext {
  mode: GenerationMode;
  policy: QueryPolicy;
  entityProfile: EntityProfile;
  // Pre-resolved brand forms — generator uses these, not raw brand
  brandForDirect: string;
  brandForComparison: string;
  brandForTrust: string;
  canonicalBrand: string;
  canonicalDomain: string;
  canonicalCategory: string;
  identity: IdentityExtraction;
}

/**
 * Apply disambiguation guard BEFORE family selection.
 * Creates QueryPolicy based on entity profile, then pre-qualifies brand forms.
 *
 * This is the hard enforcement point: families are chosen by policy, not template selection.
 * The generator will only iterate over allowedFamilies.
 */
export function applyDisambiguationGuard(identity: IdentityExtraction, canonicalName: string): QueryContext {
  const domain = toRootDomain(identity.domain);
  const primaryCategory = identity.productTopics[0]?.split(/\s+/)[0] || '';

  // ─── CRITICAL: Profile entity and derive policy BEFORE family selection
  const entityProfile = profileEntity(identity, canonicalName);
  const policy = derivePolicy(entityProfile);

  // Assign generation mode from policy
  const mode: GenerationMode = policy.mode === 'restricted'
    ? 'ambiguous'
    : policy.mode === 'ambiguous'
      ? 'medium_confidence'
      : 'high_confidence';

  // Pre-resolve brand forms — generator uses these based on policy constraints
  const brandForDirect = policy.requireDomain
    ? `${canonicalName} ${domain}`
    : policy.requireCategory && primaryCategory
      ? `${canonicalName} ${primaryCategory}`
      : canonicalName;

  const brandForComparison = policy.requireDomain && policy.requireCategory
    ? `${canonicalName} ${primaryCategory || domain}`
    : policy.requireDomain
      ? `${canonicalName} ${domain}`
      : policy.requireCategory && primaryCategory
        ? `${canonicalName} ${primaryCategory}`
        : canonicalName;

  const brandForTrust = policy.requireDomain
    ? `${canonicalName} ${domain}`
    : canonicalName;

  return {
    mode,
    policy,
    entityProfile,
    brandForDirect,
    brandForComparison,
    brandForTrust,
    canonicalBrand: canonicalName,
    canonicalDomain: domain,
    canonicalCategory: primaryCategory,
    identity,
  };
}

/**
 * Validate query against policy.
 * Final safety gate: even with policy enforcement, check that the query complies.
 */
function validateQueryAgainstPolicy(queryText: string, policy: QueryPolicy, domain: string, category: string): boolean {
  const lower = queryText.toLowerCase();

  // Brand-only check: query must contain domain or category qualifier when brand-only is disallowed.
  // The word "official" is not a qualifier — removing the escape hatch prevents queries like
  // "Peec official" from bypassing the domain/category requirement.
  if (!policy.allowBrandOnly && !lower.includes(domain) && !lower.includes(category)) {
    return false;
  }

  // Domain requirement check
  if (policy.requireDomain && !lower.includes(domain)) {
    return false;
  }

  // Category requirement check
  if (policy.requireCategory && category && !lower.includes(category)) {
    return false;
  }

  return true;
}

/**
 * For short software brand names (≤6 non-space chars), append a TLD-derived or
 * topic-derived qualifier so probes target the right entity.
 * e.g. "Peec" on peec.ai → "Peec AI"; "Nova" on nova.io → "Nova IO"
 */
export function buildCanonicalName(identity: IdentityExtraction): string {
  const { primaryEntity: name, domain, businessCategory, productTopics } = identity;
  if (businessCategory !== 'software') return name;
  if (name.replace(/\s/g, '').length > 6) return name;

  const tld = domain.split('.').pop()?.toLowerCase() ?? '';
  const tldSuffix = TLD_QUALIFIERS[tld] ?? '';
  if (tldSuffix && !name.toLowerCase().endsWith(tldSuffix.toLowerCase())) {
    return `${name} ${tldSuffix}`;
  }
  if (!tldSuffix && productTopics[0]) {
    const firstWord = productTopics[0].split(/\s+/)[0] ?? '';
    if (firstWord.length >= 2 && !name.toLowerCase().includes(firstWord.toLowerCase())) {
      return `${name} ${firstWord}`;
    }
  }
  return name;
}

/**
 * Generate queries from policy-derived context.
 *
 * CRITICAL: This function is policy-driven, not template-driven.
 * - Receives QueryContext with allowedFamilies
 * - Only generates from allowed families
 * - Validates each query against policy before adding
 *
 * Generator never sees raw brand in isolation — only pre-qualified forms.
 * Generator never attempts blocked families — they don't exist in the code path.
 *
 * Query count is bounded by policy.maxQueries.
 */
export function generateQueries(context: QueryContext, bodyText = ''): GeneratedQuery[] {
  const {
    mode, policy, entityProfile,
    brandForDirect, brandForComparison, brandForTrust,
    canonicalBrand, canonicalDomain, canonicalCategory,
    identity
  } = context;
  const { primaryEntity: name, h1Texts, schemaTypes, repeatedPhrases, addressLocality, businessCategory } = identity;

  const raw: GeneratedQuery[] = [];
  const seen = new Set<string>();

  /**
   * Policy-aware push: only adds query if policy allows it.
   * This is the final safety gate: even with family gating, validate policy compliance.
   */
  const push = (text: string, intent: QueryIntent, rationale: string, family: QueryFamily, brandScoped?: boolean) => {
    // ─── Gate 1: Family is allowed by policy
    if (!policy.allowedFamilies.includes(family)) return;

    const key = text.trim().toLowerCase();
    if (seen.has(key) || key.length < 6 || STOP_PREFIXES_RE.test(key)) return;

    // ─── Gate 2: Query complies with policy constraints
    if (!validateQueryAgainstPolicy(text, policy, canonicalDomain, canonicalCategory)) return;

    seen.add(key);
    const entry: GeneratedQuery = { text, intent, rationale };
    if (brandScoped !== undefined) entry.brandScoped = brandScoped;
    raw.push(entry);
  };

  // ── A. Universal direct queries (brand-based — skipped in categoryOnly mode)
  // In categoryOnly mode the entity name IS the category (e.g. "Job Search"), so brand
  // probes like "what is Job Search indeed.com" are nonsense. Skip and let section B
  // generate category queries instead.
  if (!policy.isCategoryMode) {
    push(`what is ${brandForDirect}`, 'direct', `[${mode}] Core identity query`, 'domainQualified');
    push(`${brandForDirect} official site`, 'direct', `[${mode}] Official site verification`, 'domainQualified');
    // Exact-match + site operator queries — these use search operators that force accurate
    // hits in Google/Bing regardless of entity ambiguity. Included in addition to the
    // natural-language queries above so AI probes get the NL form while web search
    // benefits from the operator-qualified form.
    push(`"${canonicalBrand}" ${canonicalDomain}`, 'direct', `[${mode}] Exact-match brand + domain`, 'domainQualified');
    push(`"${canonicalBrand}" -site:${canonicalDomain}`, 'direct', `[${mode}] Third-party mentions (off-site)`, 'domainQualified');
    push(`site:${canonicalDomain}`, 'direct', 'Site index verification', 'domainQualified');
    push(`"${canonicalBrand}" OR "${canonicalDomain}"`, 'direct', 'Brand OR domain presence', 'domainQualified');
    if (policy.allowBrandOnly && canonicalBrand !== name) {
      push(`what is ${name}`, 'direct', 'Bare name identity probe (fallback)', 'definition');
    }

    // Disambiguated web layer: relationship + exclusion operator queries
    // These find third-party pages that mention the brand without being on the brand's domain.
    push(
      `"${canonicalBrand}" AND (citation OR mention OR review OR interview OR directory)`,
      'direct',
      'Relationship query: third-party citations/mentions',
      'domainQualified',
    );
  }

  // ── B. Business-type-specific intent queries (using pre-qualified brand forms from context)
  if (policy.isCategoryMode) {
    // Category-only mode: entity is a generic concept, not a unique brand.
    // Generate queries using the page's topic/category rather than the brand name.
    // brandScoped=false: these queries don't contain the brand, so absence of the
    // brand in results is expected and should NOT be counted as a citation gap.
    const topic = identity.productTopics[0] ?? canonicalCategory ?? name.toLowerCase();
    const topic2 = identity.productTopics[1];
    push(`best ${topic} tools`, 'intent', `Category discovery: top tools for "${topic}"`, 'categoryQualified', false);
    push(`best ${topic} platforms`, 'intent', `Category discovery: top platforms for "${topic}"`, 'categoryQualified', false);
    push(`how to ${topic}`, 'intent', `How-to category query for "${topic}"`, 'problemSolution', false);
    push(`${topic} comparison`, 'comparative', `Category-level comparison: "${topic}"`, 'categoryQualified', false);
    push(`free ${topic} tools`, 'intent', `Free-tier discovery for "${topic}"`, 'useCase', false);
    push(`${topic} for small business`, 'intent', `Use-case query: "${topic}" for SMB`, 'useCase', false);
    if (topic2 && topic2 !== topic) {
      push(`best ${topic2} services`, 'intent', `Secondary category axis: "${topic2}"`, 'categoryQualified', false);
    }
    const city = addressLocality?.trim() || '';
    if (city) push(`${topic} services in ${city}`, 'intent', `Local category discovery: "${topic}" + "${city}"`, 'useCase', false);

  } else if (businessCategory === 'local_service') {
    const city = addressLocality?.trim() || '';
    const serviceH1 = sanitizeQueryPhrase(h1Texts[0] ?? '');
    const serviceDomain = identity.domain.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z]/g, ' ').trim();
    const serviceRaw = serviceH1 || serviceDomain;
    const serviceClean = serviceRaw
      .replace(new RegExp(name.split(/\s+/)[0], 'gi'), '')
      .replace(city ? new RegExp(city, 'gi') : /(?:)/, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 40) || 'services';

    if (city) {
      push(`${serviceClean} in ${city}`, 'intent', `Local service discovery: service + city (${city})`, 'useCase');
      push(`best ${serviceClean} ${city}`, 'intent', 'Local service ranking query: best service in city', 'useCase');
      push(`${name} ${city}`, 'direct', 'Brand + city association query', 'domainQualified');
    } else {
      push(`best ${serviceClean} near me`, 'intent', 'Local service discovery without known city', 'useCase');
      push(`${serviceClean} appointment`, 'intent', 'Booking-intent query for local service', 'useCase');
    }
    push(`${name} ${serviceClean}`, 'longtail', 'Brand + service type query', 'useCase');
    push(`is ${name} a good ${serviceClean}`, 'longtail', 'Trust query for local service', 'trust');

  } else if (businessCategory === 'software') {
    const primaryTopic = identity.productTopics[0];
    const secondaryTopic = identity.productTopics[1];

    if (primaryTopic) {
      push(`what is ${primaryTopic}`, 'intent', `Core category definition query: "${primaryTopic}"`, 'definition');
      push(`best ${primaryTopic}s`, 'intent', `Primary category discovery: "${primaryTopic}"`, 'useCase');
      push(`${brandForComparison} ${primaryTopic} features`, 'intent', `Brand-scoped feature query for "${primaryTopic}"`, 'featureExploration');
      push(`how to improve ${primaryTopic}`, 'intent', `Pain-point query for "${primaryTopic}"`, 'problemSolution');
      push(`${brandForComparison} vs competitors`, 'comparative', 'Competitive query', 'comparison');
      push(`${brandForTrust} pricing`, 'longtail', 'Commercial intent query', 'pricing');
      push(`is ${brandForTrust} worth it`, 'longtail', 'Trust and value query', 'trust');
      push(`best ${primaryTopic} alternatives`, 'comparative', `Alternatives query for "${primaryTopic}"`, 'alternatives');
      push(`${brandForTrust} reviews`, 'direct', 'Reviews query', 'reviews');

      if (secondaryTopic && secondaryTopic !== primaryTopic) {
        push(`best ${secondaryTopic}s`, 'intent', `Secondary product axis: "${secondaryTopic}"`, 'useCase');
      }
    } else {
      // No primaryTopic — use pre-qualified forms throughout
      push(`what does ${brandForDirect} do`, 'direct', 'Brand identity probe', 'definition');
      push(`${brandForDirect} features`, 'intent', 'Feature exploration', 'featureExploration');
      push(`how to use ${brandForDirect}`, 'intent', 'How-to query', 'problemSolution');
      push(`${brandForComparison} vs competitors`, 'comparative', 'Competitive presence probe', 'comparison');
      push(`is ${brandForTrust} legitimate`, 'longtail', 'Trust check', 'trust');
    }

  } else if (businessCategory === 'ecommerce') {
    const product = sanitizeQueryPhrase(h1Texts[0] ?? 'products');
    push(`buy ${product}`, 'intent', 'Purchase-intent query', 'useCase');
    push(`${name} shipping`, 'longtail', 'E-commerce trust query', 'trust');
    push(`is ${brandForTrust} legitimate`, 'longtail', 'Trust check', 'trust');

  } else if (businessCategory === 'media') {
    push(`${name} shows`, 'intent', 'Content discovery', 'useCase');
    push(`${name} schedule`, 'intent', 'Schedule query', 'useCase');
    push(`${name} news`, 'intent', 'News/editorial presence', 'useCase');
    push(`${name} entertainment`, 'intent', 'Genre/category query', 'categoryQualified');
    push(`${name} network`, 'direct', 'Brand disambiguation', 'domainQualified');
    push(`best shows on ${name}`, 'comparative', 'Editorial ranking query', 'comparison');

  } else {
    // Generic / organization
    const schemaFallback = schemaTypes.find((t) => t !== 'Organization' && t !== 'WebPage' && t !== 'WebSite');
    const phraseCategory = repeatedPhrases
      .map((p) => sanitizeQueryPhrase(p))
      .find((p) => p.length > 5 && !STOP_PREFIXES_RE.test(p));
    const category = phraseCategory || sanitizeQueryPhrase(schemaFallback ?? '');
    if (category && category.length > 3) push(category, 'category', `Category/topic query from body phrases: "${category.slice(0, 40)}"`, 'categoryQualified');
    if (h1Texts[1] && !phraseCategory) {
      const secondary = sanitizeQueryPhrase(h1Texts[1]);
      if (secondary && !/^(you|your)\b/i.test(secondary) && secondary.length > 3) {
        push(secondary, 'category', `Secondary heading topic: "${secondary.slice(0, 30)}"`, 'categoryQualified');
      }
    }
    push(`${brandForComparison} vs competitors`, 'comparative', 'Competitive query', 'comparison');
    push(`is ${brandForTrust} legitimate`, 'longtail', 'Legitimacy check', 'trust');
  }

  // ── C. Schema-gated extras (all business types)
  if (schemaTypes.includes('Organization') || schemaTypes.includes('Corporation')) {
    push(`${canonicalBrand} company`, 'longtail', 'Organization schema entity disambiguation', 'domainQualified');
  }

  // JS_GARBAGE: tokens that appear in script text but have no search intent.
  const JS_GARBAGE_RE = /\b(void\s+\d+|undefined|null|function\s*\(|return\s+\w|const\s+\w|let\s+\w|var\s+\w|typeof|instanceof|prototype|__proto__|window\.|document\.|console\.|NaN\b|Infinity\b|\breturn\b|\bexport\b|\bimport\b)\b/i;

  // Sanitize and filter — protect canonical brand token from camelCase split
  const sanitized = raw
    .map((q) => ({ ...q, text: sanitizeQueryPhrase(q.text, canonicalBrand), normalizedText: sanitizeQueryPhrase(q.text, canonicalBrand) }))
    .filter((q) => {
      const t = q.text.trim();
      if (t.length < 6) return false;
      if (/^\d+$/.test(t)) return false;
      if (JS_GARBAGE_RE.test(t)) return false;
      if (/^[^a-z]{3,}$/i.test(t)) return false;
      return true;
    });

  // Minimal fallback: the direct queries are never rejected
  const fallback = sanitized.filter((q) => q.intent === 'direct').slice(0, 2);

  // Validation pass: score, reject tagline-heavy queries, deduplicate near-duplicates
  const validated = validateAndRankQueries(sanitized, identity.productTopics, bodyText, fallback);

  // Respect policy.maxQueries for highly ambiguous entities
  return validated.slice(0, policy.maxQueries) as GeneratedQuery[];
}

// ─── STEP 3: Query Presence Testing ──────────────────────────────────────────

interface RawSearchResult {
  title: string;
  url: string;
  snippet: string;
}

/**
 * Build the full set of normalized forms to check for brand presence.
 * Includes: canonical brand, all alias forms (camelCase splits), and domain.
 * A match on ANY form counts as a brand hit — alias-aware entity matching.
 */
function buildBrandMatchForms(brandName: string, domain: string, extraAliases?: string[]): string[] {
  const forms = new Set<string>();

  // Canonical form(s)
  forms.add(brandName.toLowerCase().trim());

  // Short brand token (first word if multi-word)
  const shortBrand = brandName.split(/\s+/)[0].toLowerCase().trim();
  if (shortBrand && shortBrand.length > 2) forms.add(shortBrand);

  // CamelCase split variant: "AiVIS Cite Ledger" → "ai vis cite ledger"
  const camelSplit = brandName.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().trim();
  if (camelSplit !== brandName.toLowerCase()) forms.add(camelSplit);

  // All-caps first segment: "AI VIS Cite Ledger" → "ai vis cite ledger"
  const upperFirst = camelSplit.replace(/^([a-z]+)(\s)/, (_, seg, sp) => seg.toUpperCase().toLowerCase() + sp);
  if (upperFirst !== camelSplit) forms.add(upperFirst);

  // Domain root (catches URL and domain text mentions)
  const domainRoot = toRootDomain(domain);
  if (domainRoot) forms.add(domainRoot);

  // Domain first segment ("aivis" from "aivis.biz")
  const domainShort = domainRoot.split('.')[0];
  if (domainShort && domainShort.length > 2) forms.add(domainShort);

  // EntityGraph aliases — all pre-computed variants (no-space, CamelCase split, alternateNames, etc.)
  if (extraAliases) {
    for (const a of extraAliases) {
      const al = a.toLowerCase().trim();
      if (al.length > 2) forms.add(al);
    }
  }

  return [...forms].filter(f => f.length > 2);
}

/** Web search via You.com API. Results are labeled source:'web_search_presence'. */
async function testOneQuery(
  query: GeneratedQuery,
  brandName: string,
  targetDomain: string,
  valueSignals: string[],
  entityAliases?: string[],
  tier?: string,
  apiKey?: string,
  entityResolvable?: boolean,
  entityConfidence?: number,
): Promise<QueryEvidence> {
  const domainLower = toRootDomain(targetDomain);
  // Alias-aware match forms — includes EntityGraph aliases so AiVIS/AIVIS/aivis.biz all match
  const brandForms = buildBrandMatchForms(brandName, targetDomain, entityAliases);
  // queryValid = this is a brand-scoped or qualified query (not bare-brand in ambiguous mode)
  const queryValid = query.brandScoped !== false;

  // ── Real AI probe path (alignment+ tiers with API key) ─────────────────────
  // ON by default for all paid tiers. Set AUDIT_AUTO_CITATION_TEST=false to disable.
  const AI_TIERS = new Set<string>(['alignment', 'signal', 'agency', 'scorefix']); // alignment+ only; starter gets web-presence signal
  // Skip AI probes for queries containing search operators (site:, -site:, "quoted") —
  // these are web-search-specific and produce garbage when sent to language models.
  // A bare "site:aivis.biz ..." query (no leading quote or minus) used to slip
  // through and was asked to language models, which then "missed" the brand.
  const hasSearchOperators = /(^|\s)-?site:|^"/i.test(query.text);
  const useAiProbe = !!apiKey && !!tier && AI_TIERS.has(tier) && !hasSearchOperators &&
    String(process.env.AUDIT_AUTO_CITATION_TEST ?? 'true').trim().toLowerCase() !== 'false';

  if (useAiProbe) {
    try {
      const probe = await probeQueryViaAI(
        query.text,
        brandName,
        entityAliases ?? [],
        tier!,
        apiKey!,
      );

      const modelEntries = Object.entries(probe.models);
      const citationStrength = probe.citation_probability;

      const aiRetrievalSucceeded = probe.successful_models > 0;
      const aiCategoryMatched = aiRetrievalSucceeded;

      // ── Verification layer: don't trust probe.mentioned directly ─────────────
      // A model "cites" the entity when its answer contains the name, which is
      // also true of a refusal ("I don't have evidence that a product named SEO
      // Control...") or a definition of the phrase. Each citing model's own
      // answer is checked. Before 17 Dec 2026 only the first citing answer was
      // checked, so seocontrol.app counted a refusal as a mention and showed it
      // as the evidence, and a real Perplexity answer after a refusal was lost.
      let finalMentioned = false;
      let verifyConfidence: MatchConfidence = 'false_positive';
      let verifyMethod: QueryEvidence['match_method'] = 'fuzzy';
      let verifiedSnippet: string | undefined;
      const verifiedLabels = new Set<string>();

      if (probe.mentioned && aiRetrievalSucceeded) {
        for (const [label, m] of modelEntries) {
          if (m.status !== 'ok' || !m.entity_cited || !m.answer) continue;
          const verification = await verifyModelMention(
            m.answer,
            brandName,
            entityAliases ?? [],
            targetDomain,
          );
          if (!verification.mentioned) continue;
          verifiedLabels.add(label);
          if (!finalMentioned) {
            finalMentioned = true;
            verifyConfidence = verification.confidence;
            verifyMethod = verification.method;
            verifiedSnippet = m.answer.slice(0, 240);
          }
        }

        // URL-grounded override: Perplexity/Gemini return cited_sources.
        // If the brand's own domain appears there, that's higher signal than
        // snippet fuzzy matching — treat as confirmed regardless of text match.
        if (!finalMentioned && probe.cited_sources.some((u) => u.includes(targetDomain))) {
          finalMentioned = true;
          verifyConfidence = 'high';
          verifyMethod = 'url';
        }
      }
      const snippet = verifiedSnippet ?? probe.snippet;
      const brandMentionsInResults = verifiedLabels.size || (finalMentioned ? 1 : 0);

      const aiDomainMatched = finalMentioned;
      const aiEvidenceReliability = !queryValid ? EVIDENCE_RELIABILITY.RESOLUTION_FAIL
        : !aiRetrievalSucceeded ? EVIDENCE_RELIABILITY.RETRIEVAL_FAIL
          : finalMentioned ? EVIDENCE_RELIABILITY.QUALIFIED_HIT
            : EVIDENCE_RELIABILITY.CLEAN_MISS_AI;

      return {
        query: query.text,
        intent: query.intent,
        source: 'ai_simulation',
        search_identifier: `ai_simulation:${probe.tier}`,
        presence_layer: 'model' as const,
        mentioned: finalMentioned,
        // A non-mention is a true negative. It is only a false positive when
        // the probe reported a mention that verification then rejected.
        match_confidence: finalMentioned
          ? verifyConfidence
          : !aiRetrievalSucceeded ? undefined
            : probe.mentioned ? 'false_positive' : 'true_negative',
        match_method: verifyMethod,
        ...(snippet !== undefined ? { snippet } : {}),
        citation_strength: finalMentioned ? citationStrength : 0,
        results_inspected: probe.successful_models,
        brand_mentions_in_results: finalMentioned ? brandMentionsInResults : 0,
        competitor_mentions_in_results: 0,
        citations_owned: probe.cited_sources.filter((u) => u.includes(targetDomain)).length,
        citations_total: probe.cited_sources.length,
        competitor_sources: [],
        contextual_hit: finalMentioned && isContextualQuery(query),
        // Per-model outcome so reports can show which engines named the brand.
        // null = that model did not answer.
        model_results: modelEntries.map(([label, m]) => ({
          label,
          cited: m.status === 'ok' ? verifiedLabels.has(label) : null,
        })),
        sentiment: finalMentioned ? classifySentiment(snippet ?? '') : 'neutral',
        accuracy_pass: finalMentioned ? evaluateAccuracy(snippet, valueSignals) : false,
        qualification: {
          queryValid,
          entityResolvable: entityResolvable ?? true,
          retrievalSucceeded: aiRetrievalSucceeded,
          categoryMatched: aiCategoryMatched,
          domainMatched: aiDomainMatched,
          evidenceReliability: aiEvidenceReliability,
        },
      };
    } catch (aiErr) {
      console.warn(`[AnswerPresence] AI probe failed for "${query.text.slice(0, 60)}", falling back to web search: ${aiErr instanceof Error ? aiErr.message : aiErr}`);
      // Fall through to web search
    }
  }

  // ── Web search path (all tiers, or when AI probe unavailable/failed) ────────
  // scrapeSearchRaw cascades: You.com API → Geekflare API → Bing HTML scrape (no key needed)
  // so this always returns real results regardless of which API keys are configured.
  try {
    const raw = await scrapeSearchRaw(query.text, 10);
    const results: RawSearchResult[] = raw.map((r) => ({ title: r.title, url: r.href, snippet: r.snippet }));

    let mentioned = false;
    let position: number | undefined;
    let snippet: string | undefined;
    let citation_strength = 0;
    let brandMentionsInResults = 0;
    let competitorMentionsInResults = 0;
    let citationsOwned = 0;
    let competitorCitations = 0;
    const competitorSources = new Map<string, number>();

    // Track best match_confidence across all results for this query
    let bestConfidence: MatchConfidence = 'false_positive';
    const entityForClassify = {
      canonicalName: brandName,
      aliases: entityAliases ?? [],
      domains: [domainLower],
      categories: [],
    };

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const combined = `${r.title} ${r.url} ${r.snippet}`.toLowerCase();
      const host = extractHost(r.url);
      const hostRoot = toRootDomain(host);
      const isOwnedCitation = !!hostRoot && (hostRoot === domainLower || hostRoot.endsWith(`.${domainLower}`));
      const isGeneric = !!hostRoot && [...GENERIC_HOSTS].some((g) => hostRoot === g || hostRoot.endsWith(`.${g}`));

      if (isOwnedCitation) citationsOwned += 1;
      else if (hostRoot && !isGeneric) {
        competitorCitations += 1;
        competitorSources.set(hostRoot, (competitorSources.get(hostRoot) ?? 0) + 1);
      }

      const brandHit = brandForms.some(f => combined.includes(f))
        || testMentionPatterns(combined, targetDomain);

      // Spec-graded confidence per result
      const classified = auditClassifyResult(
        { title: r.title, url: r.url, snippet: r.snippet, sourceEngine: 'web' },
        entityForClassify,
      );
      const confOrder: MatchConfidence[] = ['exact', 'high', 'partial', 'ambiguous', 'false_positive', 'false_negative'];
      if (confOrder.indexOf(classified.confidence) < confOrder.indexOf(bestConfidence)) {
        bestConfidence = classified.confidence;
      }

      if (brandHit || classified.entityMatch) {
        brandMentionsInResults += 1;
        if (!mentioned) {
          mentioned = true;
          position = i + 1;
          snippet = r.snippet.slice(0, 180);
          // Higher citation strength for better position (top 3 = strong)
          citation_strength = Math.max(0.1, 1 - i * 0.1);
        }
      } else if (hostRoot && !isGeneric && !isOwnedCitation) {
        competitorMentionsInResults += 1;
      }
    }

    const citationsTotal = citationsOwned + competitorCitations;
    const topCompetitorSources = [...competitorSources.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([domain]) => domain);
    const contextualHit = mentioned && isContextualQuery(query);
    const sentiment = mentioned ? classifySentiment(snippet || '') : 'neutral';
    const accuracyPass = mentioned ? evaluateAccuracy(snippet, valueSignals) : false;

    const webRetrievalSucceeded = results.length > 0;
    const totalRelevant = brandMentionsInResults + competitorMentionsInResults;
    // categoryMatched: the SERP returned results in the brand's competitive space
    const categoryMatched = competitorMentionsInResults > 0;
    // domainMatched: the brand's own domain appeared in any result
    const domainMatched = mentioned || citationsOwned > 0;
    // Dampen clean-miss reliability when entity is poorly resolved — if we can't
    // confidently identify the entity, its absence isn't authoritative evidence.
    const entityResolutionFactor = !(entityResolvable ?? true) ? 0.50
      : (entityConfidence ?? 1) < 0.65 ? 0.80
        : 1.0;
    const webEvidenceReliability = !queryValid ? EVIDENCE_RELIABILITY.RESOLUTION_FAIL
      : !webRetrievalSucceeded ? EVIDENCE_RELIABILITY.RETRIEVAL_FAIL
        : totalRelevant === 0 ? EVIDENCE_RELIABILITY.RESOLUTION_FAIL
          : mentioned ? EVIDENCE_RELIABILITY.WEB_HIT
            : EVIDENCE_RELIABILITY.WEB_CLEAN_MISS * entityResolutionFactor;

    const presenceLayer = query.text.includes('-site:') ? 'thirdparty' : query.text.match(/^site:/) ? 'web_own' : 'web';
    return {
      query: query.text,
      intent: query.intent,
      source: 'web_search_presence',
      search_identifier: 'web_search_presence',
      presence_layer: presenceLayer as 'web_own' | 'thirdparty' | 'web',
      match_confidence: mentioned ? bestConfidence : (results.length > 0 ? 'true_negative' : undefined),
      match_method: 'fuzzy' as const,
      mentioned,
      ...(position !== undefined ? { position } : {}),
      ...(snippet !== undefined ? { snippet } : {}),
      citation_strength,
      results_inspected: results.length,
      brand_mentions_in_results: brandMentionsInResults,
      competitor_mentions_in_results: competitorMentionsInResults,
      citations_owned: citationsOwned,
      citations_total: citationsTotal,
      competitor_sources: topCompetitorSources,
      contextual_hit: contextualHit,
      sentiment,
      accuracy_pass: accuracyPass,
      qualification: {
        queryValid,
        entityResolvable: entityResolvable ?? true,
        retrievalSucceeded: webRetrievalSucceeded,
        categoryMatched,
        domainMatched,
        evidenceReliability: webEvidenceReliability,
      },
    };
  } catch {
    const catchPresenceLayer = query.text.includes('-site:') ? 'thirdparty' : query.text.match(/^site:/) ? 'web_own' : 'web';
    return {
      query: query.text,
      intent: query.intent,
      source: 'web_search_presence',
      search_identifier: 'web_search_presence',
      presence_layer: catchPresenceLayer as 'web_own' | 'thirdparty' | 'web',
      mentioned: false,
      citation_strength: 0,
      results_inspected: 0,
      brand_mentions_in_results: 0,
      competitor_mentions_in_results: 0,
      citations_owned: 0,
      citations_total: 0,
      competitor_sources: [],
      contextual_hit: false,
      sentiment: 'neutral',
      accuracy_pass: false,
      qualification: {
        queryValid,
        entityResolvable: entityResolvable ?? true,
        retrievalSucceeded: false,
        categoryMatched: false,
        domainMatched: false,
        evidenceReliability: EVIDENCE_RELIABILITY.RETRIEVAL_FAIL,
      },
    };
  }
}

// ─── Verification Layer ───────────────────────────────────────────────────────

/**
 * Verifies whether an AI model response actually mentions the target brand/entity.
 *
 * Acts as a false-positive filter on top of probeQueryViaAI.mentioned.
 * Uses word-boundary regex matching as the primary signal; URL-grounded source
 * matching is handled in testOneQuery before this is called.
 *
 * Extensibility: LLM-as-Judge hook implemented below for higher-accuracy
 * verification on ambiguous cases. Toggle via `ENABLE_LLM_JUDGE` and provide
 * a valid provider key (OpenRouter / OpenAI) to enable full-response judgement.
 */
/**
 * Verifies whether a model snippet actually mentions the target brand/entity.
 * Uses Fuse.js fuzzy search on text word-tokens — handles Unicode, punctuation,
 * and minor spelling variations that word-boundary regex cannot tolerate.
 *
 * Direction: Fuse is built from the text's word tokens (the "haystack") and
 * queried with each brand form (the "needle"). This prevents short brand names
 * from matching against the full long text string, which produces bad scores.
 *
 * LLM-as-Judge hook: add `response` field to AiProbeResult to enable full-response
 * verification. Currently only the snippet is available.
 */
const NO_INFO_RE =
  /\b(?:i (?:do not|don't) have (?:enough |any )?(?:verified |reliable |specific |current |public )?(?:information|details|data|evidence|records?|knowledge)|i(?:'m| am) not (?:familiar|aware)|(?:no|not enough) (?:verified |reliable )?(?:information|details|evidence) (?:about|on|that)|i (?:could not|couldn't|cannot|can't) (?:find|verify|confirm)|i (?:do not|don't) know (?:of )?(?:a|any|the) (?:specific )?(?:product|company|tool|service|app)|please (?:provide|share) (?:a |the )?(?:product |website |vendor )?(?:link|url|name|website)|without access to (?:a )?verified)/i;
const PRODUCT_CONTEXT_RE =
  /\b(?:apps?|tools?|platforms?|services?|software|products?|subscriptions?|pricing|priced|plans?|company|startup|brand|website|site|extension|saas|founded|launched|offers?|users?|customers?)\b|\$\s?\d/i;

/**
 * Why an answer that contains the brand string still does not mention the
 * brand, or null. seocontrol.app (17 Dec 2026) counted 7 of 16 mentions where
 * three were a "no verified information" refusal, a raw JSON blob, and a
 * definition of the generic phrase "SEO control".
 */
export function brandMentionRejection(text: string, brandName: string, domain = ''): string | null {
  const t = text.trim();
  if (/^[[{]/.test(t) && /"\s*:/.test(t)) return 'structured_output';
  if (NO_INFO_RE.test(t)) return 'no_information';
  const label = toRootDomain(domain || '').split('.')[0] || '';
  if (label && t.toLowerCase().includes(label.toLowerCase())) return null;
  // A brand made of plain lowercase-able words ("SEO Control", "Job Search")
  // is also an ordinary phrase. Without the domain, count it only when the
  // answer talks about it as a product or business.
  const words = brandName.trim().split(/\s+/).filter(Boolean);
  const plainPhrase = words.length >= 2 && words.every((w) => /^[A-Za-z]+$/.test(w) && !/[a-z][A-Z]/.test(w));
  if (plainPhrase && !PRODUCT_CONTEXT_RE.test(t)) return 'generic_phrase';
  // A product name keeps its capitals; "an SEO control/review" is the phrase
  // (seocontrol.app, 17 Dec 2026: counted as a mention of "SEO Control").
  if (plainPhrase) {
    const exact = new RegExp(`(^|[^A-Za-z])${words.join('\\s+')}(?![A-Za-z/])`);
    if (!exact.test(t)) return 'generic_phrase';
  }
  return null;
}

async function verifyModelMention(
  text: string,
  brandName: string,
  entityAliases: string[] = [],
  domain = '',
): Promise<{ mentioned: boolean; confidence: MatchConfidence; method: QueryEvidence['match_method'] }> {
  const normalized = text.toLowerCase().trim();
  if (!normalized || normalized.length < 3) {
    return { mentioned: false, confidence: 'false_positive', method: 'fuzzy' };
  }
  if (brandMentionRejection(text, brandName, domain)) {
    return { mentioned: false, confidence: 'false_positive', method: 'fuzzy' };
  }

  const allForms = buildBrandMatchForms(brandName, '', entityAliases);

  // Build Fuse from word tokens (haystack), search for each brand form (needle).
  // threshold 0.25 = tight production setting: tolerates 1-2 char transpositions
  // but rejects unrelated words. Increase to 0.35 if recall becomes too low.
  const tokens = normalized.split(/\s+/).filter((w) => w.length > 1);
  const fuse = new Fuse(tokens, {
    includeScore: true,
    threshold: 0.25,
    minMatchCharLength: 2,
    ignoreLocation: true,
  });

  let bestScore = Infinity;
  for (const form of allForms) {
    const results = fuse.search(form);
    if (results.length > 0) {
      const score = results[0].score ?? 1;
      if (score < bestScore) bestScore = score;
    }
  }

  // Only exact/high token matches count as a mention. A "partial" token match
  // (Fuse score 0.12-0.25) is a near-spelling, not the brand: on 15 Dec 2026
  // the aivis.biz audit counted an answer naming only Profound, Otterly.ai and
  // Peec.ai as a mention ("AiVIS" ~ "visibility"), giving "5 of 9" where 4
  // answers named the brand. Partial matches fall through to the optional
  // LLM judge below and are otherwise not counted.
  if (bestScore <= 0.12) {
    const confidence: MatchConfidence = bestScore <= 0.05 ? 'exact' : 'high';
    return { mentioned: true, confidence, method: 'fuzzy' };
  }

  // Feature-flagged LLM-as-Judge: optional higher-accuracy check for paraphrase/near-miss cases.
  // Enable by setting `ENABLE_LLM_JUDGE=true` and configuring OpenRouter / provider env keys.
  if (process.env.ENABLE_LLM_JUDGE === 'true') {
    try {
      const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
      const prompt = `Judge whether the following text snippet mentions the brand or entity named "${brandName}".\n\nSnippet:\n"""${text}\n"""\n\nAliases: ${entityAliases.join(', ')}\n\nRespond with JSON: {"mentioned": true|false, "confidence": <0-100>, "reason": "short explanation"}. Only emit JSON.`;
      const raw = await callAIProvider({ providerInput: SIGNAL_AI1.model, prompt, apiKey, opts: { timeoutMs: 8000, responseFormat: 'text' } });
      try {
        const parsed = extractJsonValue<{ mentioned?: unknown; confidence?: unknown }>(raw);
        if (!parsed) throw new Error('judge returned no JSON');
        const mentioned = !!parsed?.mentioned;
        const confNum = Number(parsed?.confidence || 0);
        const confLabel: MatchConfidence = confNum >= 95 ? 'exact' : confNum >= 80 ? 'high' : confNum >= 40 ? 'partial' : 'false_positive';
        if (mentioned) return { mentioned: true, confidence: confLabel, method: 'llm-judge' };
      } catch (e) {
        // ignore parse failures and fall back to fuzzy
      }
    } catch (err) {
      // Best-effort: do not fail the pipeline if the judge call errors
      console.warn('[answerPresenceService] LLM judge failed:', (err as any)?.message || err);
    }
  }

  return { mentioned: false, confidence: 'false_positive', method: 'fuzzy' };
}

function computeSynthesisInclusionMetrics(
  evidence: QueryEvidence[],
  queriesTested: number,
  mentionsFound: number,
): AnswerPresenceResult['synthesis_inclusion'] {
  const totalResults = evidence.reduce((acc, item) => acc + (item.results_inspected ?? 0), 0);
  const brandResultMentions = evidence.reduce((acc, item) => acc + (item.brand_mentions_in_results ?? 0), 0);
  const competitorResultMentions = evidence.reduce(
    (acc, item) => acc + (item.competitor_mentions_in_results ?? 0),
    0,
  );

  const citationsOwned = evidence.reduce((acc, item) => acc + (item.citations_owned ?? 0), 0);
  const citationsTotal = evidence.reduce((acc, item) => acc + (item.citations_total ?? 0), 0);

  const contextualHits = evidence.filter((item) => item.contextual_hit && item.mentioned).length;
  const mentionedItems = evidence.filter((item) => item.mentioned);
  const accuracyPasses = mentionedItems.filter((item) => item.accuracy_pass).length;

  const sentimentValues: number[] = mentionedItems.map((item) => {
    if (item.sentiment === 'positive') return 1;
    if (item.sentiment === 'negative') return -1;
    return 0;
  });
  const avgSentiment = sentimentValues.length > 0
    ? sentimentValues.reduce<number>((sum, v) => sum + v, 0) / sentimentValues.length
    : -1;

  const brandMentionRate = totalResults > 0 ? (brandResultMentions / totalResults) * 100 : 0;
  const promptCoverage = queriesTested > 0 ? (mentionsFound / queriesTested) * 100 : 0;
  const aiShareOfVoiceBase = brandResultMentions + competitorResultMentions;
  const aiShareOfVoice = aiShareOfVoiceBase > 0 ? (brandResultMentions / aiShareOfVoiceBase) * 100 : 0;
  const citationShare = citationsTotal > 0 ? (citationsOwned / citationsTotal) * 100 : 0;
  const contextualCitationDensity = mentionsFound > 0 ? (contextualHits / mentionsFound) * 100 : 0;
  const sentimentAlignmentScore = Math.max(0, Math.min(100, ((avgSentiment + 1) / 2) * 100));
  const informationAccuracyScore = mentionedItems.length > 0 ? (accuracyPasses / mentionedItems.length) * 100 : 0;

  const weights = getVisibilityWeights();
  const aiVisibilityScoreRaw =
    brandMentionRate * weights.bmr +
    aiShareOfVoice * weights.sov +
    informationAccuracyScore * weights.accuracy;

  return {
    brand_mention_rate: Math.round(brandMentionRate * 100) / 100,
    prompt_coverage: Math.round(promptCoverage * 100) / 100,
    ai_share_of_voice: Math.round(aiShareOfVoice * 100) / 100,
    citation_share: Math.round(citationShare * 100) / 100,
    contextual_citation_density: Math.round(contextualCitationDensity * 100) / 100,
    sentiment_alignment_score: Math.round(sentimentAlignmentScore * 100) / 100,
    information_accuracy_score: Math.round(informationAccuracyScore * 100) / 100,
    ai_visibility_score: Math.round(aiVisibilityScoreRaw * 100) / 100,
    score_weights: {
      bmr: Math.round(weights.bmr * 1000) / 1000,
      sov: Math.round(weights.sov * 1000) / 1000,
      accuracy: Math.round(weights.accuracy * 1000) / 1000,
    },
  };
}

// ─── STEP 5+6: Authority Mapping + Gap Detection ──────────────────────────────

/**
 * Determine whether a missing citation reflects a true absence or an entity-
 * resolution failure.
 *
 * A "resolution failure" is when the query used a bare/ambiguous brand token
 * that search systems couldn't map to the right entity — the result is noisy
 * rather than authoritative evidence of absence.
 *
 * Signals of resolution failure (any one is sufficient):
 *   1. The query text contains only the raw brand name with no domain/category
 *      qualifier AND the generation mode was not high_confidence.
 *   2. results_inspected > 0 but brand_mentions_in_results is 0 and
 *      competitor_mentions_in_results is also 0 (search returned unrelated results
 *      — brand collision rather than genuine absence).
 */
function classifyGapCause(
  _queryText: string,
  ev: QueryEvidence | undefined,
  brandScoped: boolean,
  brandRecognition: number,
): GapItem['cause'] {
  // An absent brand on a category-relevant SERP is only a genuine, fixable citation gap
  // when the brand has enough market recognition to be expected there. For an emerging
  // brand, that same absence is market position, not an on-page problem → market_absence.
  const genuineAbsence: GapItem['cause'] =
    brandRecognition < EMERGING_BRAND_RECOGNITION ? 'market_absence' : 'true_absence';

  if (!ev) return genuineAbsence;

  // Use qualification object when present (authoritative — computed during evidence collection
  // and incorporates all resolution signals including entity confidence).
  if (ev.qualification) {
    // Empty SERP — nothing to be cited alongside. For low-recognition brands this is market
    // immaturity; either way evidenceReliability (0.10) already suppresses it downstream.
    if (!ev.qualification.retrievalSucceeded) return genuineAbsence;
    if (!ev.qualification.categoryMatched) return 'resolution_failure'; // SERP had no category context
    if (!ev.qualification.queryValid) return 'resolution_failure'; // bare/ambiguous query
    return genuineAbsence; // category-matched SERP, brand absent
  }

  // Fallback: re-derive from raw counts when qualification is unavailable
  const resultsInspected = ev.results_inspected ?? 0;
  if (resultsInspected === 0) return genuineAbsence;
  const totalRelevantMentions = (ev.brand_mentions_in_results ?? 0) + (ev.competitor_mentions_in_results ?? 0);
  if (totalRelevantMentions === 0) return 'resolution_failure';
  if (!brandScoped && (ev.brand_mentions_in_results ?? 0) === 0) return 'resolution_failure';
  return genuineAbsence;
}

/**
 * Findings with reliability below this threshold are excluded from both score penalties
 * AND the gap array (they are noise, not actionable findings).
 * resolution_failure lands at 0.34 — safely below.
 * retrieval_failure lands at 0.10 — well below.
 */
const FINDING_RELIABILITY_THRESHOLD = 0.50;

/** Named thresholds for evidence reliability — inline literals are banned. */
const EVIDENCE_RELIABILITY = {
  QUALIFIED_HIT: 0.92, // AI model responded and mentioned brand
  CLEAN_MISS_AI: 0.88, // AI model responded, brand absent — reliable gap
  WEB_HIT: 0.88, // SERP returned brand mention
  WEB_CLEAN_MISS: 0.85, // SERP has relevant results but no brand — reliable gap (damped by entity resolution)
  RESOLUTION_FAIL: 0.34, // no relevant results / resolution uncertainty — not a gap signal
  RETRIEVAL_FAIL: 0.10, // network/API failure — not a gap signal
} as const;

/** Penalty weights per entity-clarity gap cause. */
const ENTITY_GAP_PENALTY = {
  true_absence: 20,
  schema_missing: 8,
  default: 10,
} as const;

/** Schema base score: present = 75, absent = 55 (schema is required for reliable entity resolution). */
const SCHEMA_BASE = { present: 75, absent: 55 } as const;

/** Confidence-point weights for match_confidence values. */
const CONF_PTS: Record<string, number> = {
  exact: 3, high: 2, partial: 1, ambiguous: 0, false_positive: -1, false_negative: -2,
  // Same weight non-mentions had when they were labelled false_positive, so
  // the relabel does not move any score. Whether a clean miss should cost a
  // point at all is a separate scoring decision.
  true_negative: -1,
};

/** Intent-family sort priority — higher = probed first. */
const INTENT_FAMILY_PRIORITY: Record<string, number> = {
  problem: 5, product: 4, comparison: 3, alternatives: 2, evaluation: 1, definition: 0,
};

/**
 * brandRecognition below this value marks an emerging/new brand whose absence from an
 * established competitive SERP is expected market position, not a fixable citation gap.
 * Mirrors the emergingBrand query-policy threshold in derivePolicy() so classification
 * and query generation agree on what "emerging" means.
 */
const EMERGING_BRAND_RECOGNITION = 0.30;

/**
 * Map gap cause to a finding reliability score (0–1).
 * Scores are used to weight gap evidence in computeScores():
 *   - true_absence with qualified query → high reliability (0.92): evidence is clean
 *   - schema_missing → moderate reliability (0.75): structural gap, real but different fix
 *   - resolution_failure → low reliability (0.34): query returned unrelated results;
 *     absence could be disambiguation noise, not a genuine citation gap
 */
function gapReliability(cause: GapItem['cause']): number {
  switch (cause) {
    case 'true_absence': return 0.92;
    case 'schema_missing': return 0.75;
    case 'market_absence': return 0.45; // below FINDING_RELIABILITY_THRESHOLD → not penalised
    case 'resolution_failure': return 0.34;
    default: return 0.70;
  }
}

function detectGaps(
  identity: IdentityExtraction,
  queries: GeneratedQuery[],
  evidence: QueryEvidence[],
  brandRecognition: number,
): GapItem[] {
  const gaps: GapItem[] = [];
  const evidenceByQuery = new Map(evidence.map((e) => [e.query, e]));
  const hasSchema = identity.schemaTypes.length > 0;

  for (const q of queries) {
    const ev = evidenceByQuery.get(q.text);
    const dominantSources = (ev?.competitor_sources ?? []).slice(0, 4);

    if (!ev || !ev.mentioned) {
      const cause = classifyGapCause(q.text, ev, q.brandScoped ?? false, brandRecognition);

      // findingReliability is the MINIMUM of the cause-based reliability and the
      // evidence row's evidenceReliability. This closes the loop between entity-
      // resolution damping (applied during evidence collection) and gap suppression:
      // a poorly-resolved entity (evidenceReliability 0.425) will cap a true_absence
      // gap at 0.425, pulling it below the threshold and suppressing it.
      const evidenceReliability = ev?.qualification?.evidenceReliability ?? gapReliability(cause);
      const findingReliability = Math.min(gapReliability(cause), evidenceReliability);

      // Below-threshold findings are noise — they don't affect scoring and should not
      // appear in the gap array as actionable findings. resolution_failure (0.34) and
      // poorly-resolved entity misses (< 0.50) are both caught here.
      if (findingReliability < FINDING_RELIABILITY_THRESHOLD) continue;

      if (q.intent === 'direct') {
        gaps.push({
          type: 'entity_clarity',
          cause,
          findingReliability,
          description: `Entity not found for direct query: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: 'Add structured schema.org entity markup and ensure brand name appears in title + h1',
        });
      } else if (q.intent === 'intent') {
        gaps.push({
          type: 'content',
          cause,
          findingReliability,
          description: `Missing from category query: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: `Create content targeting "${q.text}" intent with clear entity attribution`,
        });
      } else if (q.intent === 'comparative') {
        gaps.push({
          type: 'citation',
          cause,
          findingReliability,
          description: `Absent from comparative results: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: 'Build coverage on comparison/review sites for this query category',
        });
      } else {
        gaps.push({
          type: 'authority',
          cause,
          findingReliability,
          description: `Not found for long-tail query: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: `Target "${q.text}" with supporting documentation or FAQ pages`,
        });
      }
    }
  }

  // Entity clarity gap: check both schema AND entityGraph signals for a fuller picture.
  // sameAs links, alternateNames, or ogSiteName count as secondary signals even when
  // the local aliases[] list is empty (different extraction paths).
  const hasEntityGraphSignals =
    identity.entityGraph.alternateNames.length > 0 ||
    identity.entityGraph.sameAs.length > 0 ||
    identity.entityGraph.socialProfiles.length > 0 ||
    !!identity.entityGraph.wikipediaUrl ||
    !!identity.entitySignals.ogSiteName;

  if (!hasSchema && identity.aliases.length === 0 && !hasEntityGraphSignals) {
    gaps.push({
      type: 'entity_clarity',
      cause: 'schema_missing',
      findingReliability: gapReliability('schema_missing'),
      description: 'No schema markup or clear entity signals found on page — search systems cannot reliably identify this entity',
      action: 'Add Organization/WebSite schema with name, url, description, and sameAs properties',
    });
  } else if (!hasEntityGraphSignals || (!hasSchema && identity.aliases.length === 0)) {
    // Schema or aliases present but no secondary graph signals — softer warning
    gaps.push({
      type: 'entity_clarity',
      cause: 'schema_missing',
      findingReliability: gapReliability('schema_missing'),
      description: 'Entity signals detected but no secondary identity signals (sameAs, alternateNames) — entity may be ambiguous under brand-only queries',
      action: 'Add sameAs links and alternate brand names to existing schema to strengthen entity graph coverage',
    });
  }

  // Authority gap: mentioned overall but only in low-position results
  const highPositionMentions = evidence.filter((e) => e.mentioned && (e.position ?? 99) <= 3);
  const anyMentions = evidence.filter((e) => e.mentioned);
  if (anyMentions.length > 0 && highPositionMentions.length === 0) {
    gaps.push({
      type: 'authority',
      findingReliability: 0.80,
      description: 'Entity appears in search results but not in top-3 positions',
      action: 'Build authority backlinks and improve entity association with primary keywords',
    });
  }

  return gaps;
}

// ─── STEP 7: Evidence Scoring ─────────────────────────────────────────────────

function computeScores(
  evidence: QueryEvidence[],
  gaps: GapItem[],
  identity: IdentityExtraction,
): Pick<
  AnswerPresenceResult,
  | 'entity_clarity_score'
  | 'citation_coverage_score'
  | 'authority_alignment_score'
  | 'answer_presence_score'
  | 'measurement_status'
  | 'measured_query_count'
> {
  if (evidence.length === 0) {
    return {
      entity_clarity_score: 0,
      citation_coverage_score: 0,
      authority_alignment_score: 0,
      answer_presence_score: 0,
      measurement_status: 'not_measured',
      measured_query_count: 0,
    };
  }

  // Only probes whose retrieval succeeded measured anything. A failed probe is
  // neither a hit nor a miss, so it must not enter the coverage denominator.
  // Before this, misses from failed probes were dropped from the numerator
  // while staying in the denominator, so a run where every provider failed
  // reported 100% citation coverage.
  const measured = evidence.filter((e) => !e.qualification || e.qualification.retrievalSucceeded !== false);
  const measurement_status: 'measured' | 'partial' | 'not_measured' =
    measured.length === 0 ? 'not_measured' : measured.length < evidence.length ? 'partial' : 'measured';

  // Citation coverage: weight each miss by findingReliability.
  // Gaps below FINDING_RELIABILITY_THRESHOLD are already excluded from the gap array
  // (filtered in detectGaps), but double-check here for defensive correctness.

  // Only count gaps backed by evidence above the reliability threshold that actually
  // retrieved category-relevant results. retrievalSucceeded=false and categoryMatched=false
  // are already expressed via low findingReliability but checked explicitly for clarity.
  const reliabilityWeightedMisses = gaps
    .filter((g) => !!g.query)
    .reduce((sum, g) => {
      const rel = g.findingReliability ?? gapReliability(g.cause);
      if (rel < FINDING_RELIABILITY_THRESHOLD) return sum;
      const ev = evidence.find((e) => e.query === g.query);
      if (ev?.qualification && (!ev.qualification.retrievalSucceeded || ev.qualification.categoryMatched === false)) return sum;
      return sum + rel;
    }, 0);

  const adjustedTotal = measured.length;
  const adjustedMisses = Math.min(adjustedTotal, reliabilityWeightedMisses);
  const adjustedMentions = Math.max(0, adjustedTotal - adjustedMisses);
  const mentionRate = adjustedTotal > 0 ? adjustedMentions / adjustedTotal : 0;
  const citation_coverage_score = Math.round(mentionRate * 100);

  // Entity clarity: weight penalties by findingReliability so that low-confidence
  // gaps (resolution_failure) don't drag down the score as much as verified gaps.
  const hasSchema = identity.schemaTypes.length > 0;
  // sameAs or ogSiteName present = entity has some secondary signals even without aliases
  const hasEntityGraph =
    identity.entityGraph.sameAs.length > 0 ||
    identity.entityGraph.alternateNames.length > 0 ||
    !!identity.entityGraph.wikipediaUrl ||
    !!identity.entitySignals.ogSiteName;
  const aliasBonus = (identity.aliases.length > 0 || hasEntityGraph) ? 10 : 0;

  const entityGaps = gaps.filter((g) => g.type === 'entity_clarity');
  const entityPenalty = entityGaps.reduce((sum, g) => {
    const rel = g.findingReliability ?? gapReliability(g.cause);
    if (rel < FINDING_RELIABILITY_THRESHOLD) return sum;
    const basePenalty = ENTITY_GAP_PENALTY[g.cause as keyof typeof ENTITY_GAP_PENALTY] ?? ENTITY_GAP_PENALTY.default;
    return sum + basePenalty * rel;
  }, 0);

  const schemaBase = hasSchema ? SCHEMA_BASE.present : SCHEMA_BASE.absent;
  const entity_clarity_score = Math.max(0, Math.min(100, schemaBase - entityPenalty + aliasBonus));

  // Authority alignment: average citation_strength of top positions
  const topEvidence = evidence
    .filter((e) => e.mentioned)
    .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
    .slice(0, 5);
  const authority_alignment_score = topEvidence.length > 0
    ? Math.round(topEvidence.reduce((s, e) => s + e.citation_strength, 0) / topEvidence.length * 100)
    : 0;

  // Composite answer presence score, weighted average
  const answer_presence_score = Math.round(
    citation_coverage_score * 0.4 +
    entity_clarity_score * 0.3 +
    authority_alignment_score * 0.3,
  );

  return {
    entity_clarity_score,
    citation_coverage_score,
    authority_alignment_score,
    // With nothing measured there is no presence evidence at all.
    answer_presence_score: measurement_status === 'not_measured' ? 0 : answer_presence_score,
    measurement_status,
    measured_query_count: measured.length,
  };
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

export interface AnswerPresenceOpts {
  url: string;
  domain: string;
  /** Raw scraped HTML of the target page */
  html: string;
  /** Optional brand name override (from user input or AI extraction) */
  brandName?: string;
  /** Optional scrape result for SPA visibility instrumentation */
  scrapeResult?: ScrapeResult;
  /**
   * User subscription tier — determines whether real AI models are called.
   * observer/starter → web search fallback (no cost).
   * alignment/signal/agency/scorefix → real AI probing via OpenRouter.
   */
  tier?: 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';
  /** OpenRouter API key for real AI probing. Required for tier >= alignment. */
  apiKey?: string;
  /** Audit ID for persisting QTE scores to audit_queries / audit_signals. Optional — skipped if absent. */
  auditId?: string;
}

// ─── Orchestrator Helpers ─────────────────────────────────────────────────────

function injectFallbackQueries(brand: string, domain: string): GeneratedQuery[] {
  const root = toRootDomain(domain);
  return [
    { text: `what is ${brand}`, intent: 'direct', rationale: 'Fallback: identity probe', synthesis: 'template' as const },
    { text: `${brand} ${root}`, intent: 'direct', rationale: 'Fallback: domain-qualified probe', synthesis: 'template' as const },
    { text: `site:${root} ${brand}`, intent: 'direct', rationale: 'Fallback: domain probe', synthesis: 'template' as const },
  ];
}

async function buildSpaVisibilityReportIfAvailable(
  scrapeResult: ScrapeResult,
  primaryEntity: string,
  synthesis: AnswerPresenceResult['synthesis_inclusion'],
): Promise<Record<string, unknown> | undefined> {
  try {
    const report = generateSpaVisibilityReport(scrapeResult, primaryEntity, synthesis);
    console.info(
      `[AnswerPresence] SPA visibility: ${report.is_spa ? 'detected' : 'not detected'}, alignment=${report.alignment_status}`,
    );
    return report as unknown as Record<string, unknown>;
  } catch (err: any) {
    console.warn(`[AnswerPresence] SPA visibility report failed (non-fatal): ${err?.message || err}`);
    return undefined;
  }
}

interface FinalResultInput {
  resolvedBrand: string;
  identity: IdentityExtraction;
  queries: GeneratedQuery[];
  evidence: QueryEvidence[];
  gaps: GapItem[];
  scores: ReturnType<typeof computeScores>;
  synthesis: AnswerPresenceResult['synthesis_inclusion'];
  spaReport: Record<string, unknown> | undefined;
  synthesisOutcome: { generation: AnswerPresenceResult['query_generation']; model?: string };
  entityProfile: EntityProfile;
  tier: string | undefined;
}

function buildFinalAnswerPresenceResult(
  input: FinalResultInput,
): AnswerPresenceResult & { spa_visibility_report?: Record<string, unknown> } {
  const { resolvedBrand, identity, queries, evidence, gaps, scores, synthesis, spaReport, synthesisOutcome, entityProfile, tier } = input;

  const webOwnEvidence = evidence.filter((e) => e.presence_layer === 'web_own');
  const thirdPartyEvidence = evidence.filter((e) => e.presence_layer === 'thirdparty');
  const modelEvidence = evidence.filter((e) => e.source === 'ai_simulation');

  const layerPoints = (evArr: QueryEvidence[]) =>
    evArr.reduce((sum, e) => sum + (CONF_PTS[e.match_confidence ?? (e.mentioned ? 'high' : 'true_negative')] ?? 0), 0);

  const webMax = webOwnEvidence.length * 3;
  const web_presence_score = webMax > 0
    ? Math.max(0, Math.min(100, Math.round((layerPoints(webOwnEvidence) / webMax) * 100))) : 0;

  const tpMax = thirdPartyEvidence.length * 3;
  const third_party_score = tpMax > 0
    ? Math.max(0, Math.min(100, Math.round((layerPoints(thirdPartyEvidence) / tpMax) * 100))) : 0;

  const model_presence_score = modelEvidence.length > 0
    ? Math.round(modelEvidence.filter((e) => e.mentioned).length / modelEvidence.length * 100) : null;

  const false_zero = web_presence_score === 0 && webOwnEvidence.some((e) => e.mentioned);
  const model_under_retrieval = modelEvidence.length > 0
    && !modelEvidence.some((e) => e.mentioned)
    && webOwnEvidence.some((e) => e.mentioned);
  const webNonEntityResults = evidence.filter((e) =>
    (e.presence_layer === 'web' || e.presence_layer === 'web_own') &&
    !e.mentioned && (e.competitor_mentions_in_results ?? 0) > 0,
  ).length;
  const entity_collision = evidence.length > 3 && (webNonEntityResults / Math.max(evidence.length, 1)) > 0.6;

  const debug_trace = queries.map((q, idx) => {
    const ev = evidence[idx];
    return {
      queryId: `q-${idx}`,
      query: q.text,
      engine: ev?.source ?? 'unknown',
      layer: ev?.presence_layer ?? 'web',
      rawResultCount: ev?.results_inspected ?? 0,
      matchedCount: ev?.brand_mentions_in_results ?? (ev?.mentioned ? 1 : 0),
      topConfidence: ev?.match_confidence ?? null,
    };
  });

  const aiProbeCount = evidence.filter((e) => e.source === 'ai_simulation').length;
  const webProbeCount = evidence.filter((e) => e.source === 'web_search_presence').length;
  const retrievalFailures = evidence.filter((e) => e.qualification && !e.qualification.retrievalSucceeded).length;

  const result: AnswerPresenceResult & { spa_visibility_report?: Record<string, unknown> } = {
    primary_entity: resolvedBrand,
    aliases: identity.aliases,
    queries_tested: queries.length,
    mentions_found: evidence.filter((e) => e.mentioned).length,
    evidence,
    gaps,
    ...scores,
    synthesis_inclusion: synthesis,
    query_generation: synthesisOutcome.generation,
    query_generation_model: synthesisOutcome.model,
    web_presence_score,
    third_party_score,
    model_presence_score,
    queries_debug: queries.map((q) => ({ text: q.text, intent: q.intent, synthesis: (q as any).synthesis ?? 'template' })),
    debug_trace,
    false_zero,
    model_under_retrieval,
    entity_collision,
    identity_debug: {
      business_category: identity.businessCategory,
      product_topics: identity.productTopics,
      probe_summary: { ai_probes: aiProbeCount, web_search_probes: webProbeCount, retrieval_failures: retrievalFailures, probe_tier: tier ?? 'observer' },
      entity_confidence: {
        score: Math.round(entityProfile.entityConfidence * 100),
        ambiguity: Math.round(entityProfile.ambiguityScore * 100),
        genericness: Math.round(entityProfile.genericnessScore * 100),
        brand_recognition: Math.round(entityProfile.brandRecognition * 100),
        query_mode: derivePolicy(entityProfile).mode,
      },
      entity_graph: {
        canonical: identity.entityGraph.canonical,
        aliases: identity.entityGraph.aliases,
        domains: identity.entityGraph.domains,
        alternateNames: identity.entityGraph.alternateNames,
        sameAs: identity.entityGraph.sameAs.slice(0, 6),
      },
      entity_signals: {
        og_site_name: identity.entitySignals.ogSiteName,
        organization_name: identity.entitySignals.organizationName,
        canonical: identity.entitySignals.canonical,
        schema_types: identity.entitySignals.schemaTypes.slice(0, 4),
        breadcrumb: identity.entitySignals.breadcrumb.slice(0, 4),
      },
    },
  };

  if (spaReport) result.spa_visibility_report = spaReport;
  return result;
}

/**
 * Remove domain fragments that leak into a brand name ("Nike com",
 * "www.acme.io", "Acme.com") when the rest is the domain label itself.
 * Returns the input unchanged if stripping would leave nothing usable.
 */
export function stripBrandDomainArtifacts(brand: string, domain: string): string {
  const original = String(brand || '').trim();
  if (!original) return original;
  const label = (toRootDomain(String(domain || '')).toLowerCase().split('.')[0] || '').trim();
  const cleaned = original
    .replace(/^www\./i, '')
    .replace(/\.(com|net|org|io|ai|app|co|biz|dev)\b/gi, '')
    .replace(/\s+(com|net|org|io|ai|app|co|biz|dev)$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (cleaned.length < 2) return original;
  if (label && !cleaned.toLowerCase().includes(label) && original.toLowerCase().includes(label)) return original;
  return cleaned;
}

/**
 * Run the full answer presence pipeline.
 *
 * Deterministic: same (html, domain) always produces the same queries.
 * All evidence derived from actual search results, zero synthetic scores.
 *
 * Designed to be called fire-and-forget after the main audit pipeline
 * (attach result to response as `answer_presence`).
 */
export async function runAnswerPresenceAnalysis(
  opts: AnswerPresenceOpts,
): Promise<AnswerPresenceResult & { spa_visibility_report?: Record<string, unknown> }> {
  const { domain, html, brandName, scrapeResult, tier, apiKey, auditId, url } = opts;

  // STEP 1: Identity extraction
  const identity = extractIdentity(html, domain);
  const rawBrand = brandName ? normalizeEntityName(brandName, url || domain) : identity.primaryEntity;
  const synthIdentity = { ...identity, primaryEntity: rawBrand };
  // STEP 2: Policy + query generation
  // Titles like "Nike. Just Do It. Nike.com" can yield "Nike com"; strip the
  // domain tokens instead of failing the whole answer-presence step on them.
  const canonicalName = stripBrandDomainArtifacts(buildCanonicalName(synthIdentity), domain);
  const resolvedBrand = canonicalName;
  const queryContext = applyDisambiguationGuard(synthIdentity, canonicalName);

  // Entity resolution — best-effort; degrades gracefully if registry table missing
  const entityType = identity.schemaTypes[0] ?? 'Organization';
  const entityResolution = await resolveEntityCandidate({ name: resolvedBrand, entity_type: entityType }).catch(() => null);

  const $corpus = cheerio.load(html);
  const corpus = {
    metaDescription: $corpus('meta[name="description"]').attr('content') || undefined,
    bodyExcerpt: $corpus('body').text().replace(/\s+/g, ' ').trim().slice(0, 1500) || undefined,
    faqQuestions: $corpus('h2, h3, [itemprop="name"]')
      .map((_, el) => $corpus(el).text().trim())
      .get()
      .filter((t) => t.length > 12 && t.length < 160 && /\?$/.test(t))
      .slice(0, 8),
  };
  const synthesisOutcome = await synthesizeQueriesFromCorpus({
    identity: synthIdentity,
    corpus,
    templateFallback: () => generateQueries(queryContext, $corpus('body').text()),
    queryContext: {
      allowBrandOnly: queryContext.policy.allowBrandOnly,
      requireDomain: queryContext.policy.requireDomain,
      requireCategory: queryContext.policy.requireCategory,
      brandForDirect: queryContext.brandForDirect,
      brandForComparison: queryContext.brandForComparison,
      canonicalDomain: queryContext.canonicalDomain,
      canonicalCategory: queryContext.canonicalCategory,
    },
  });
  if (synthesisOutcome.generation === 'template') {
    console.info(`[AnswerPresence] Query synthesis fell back to templates (${synthesisOutcome.fallback_reason})`);
  } else {
    console.info(`[AnswerPresence] Corpus synthesis: ${synthesisOutcome.queries.length} queries via ${synthesisOutcome.model}`);
  }

  // STEP 3: Probe execution (batched for concurrency control)
  const entityProfile = profileEntity(identity, resolvedBrand);
  const entityAliases = identity.entityGraph.aliases;
  const entityResolvable =
    entityAliases.length > 0 ||
    !!identity.entityGraph.wikipediaUrl ||
    !!identity.entitySignals.ogSiteName ||
    identity.entitySignals.alternateNames.length > 0 ||
    identity.schemaTypes.length > 0;
  const valueSignals = [...identity.h1Texts, ...identity.repeatedPhrases, ...identity.schemaTypes, resolvedBrand].filter(Boolean);

  let queries = synthesisOutcome.queries.length > 0
    ? synthesisOutcome.queries
    : (() => {
      console.warn(`[AnswerPresence] 0 queries after synthesis for "${resolvedBrand}" — injecting fallback probes`);
      return injectFallbackQueries(resolvedBrand, domain);
    })();

  // Preflight validation — NON-FATAL. Coverage gaps (missing_domain_probe,
  // missing_direct_query) are warnings, not entity-normalization failures.
  // A valid brand name must never block the entire Answer Presence feature
  // because a `site:` operator query wasn't generated. We log the issues,
  // inject a domain probe if missing, and continue with probe execution.
  const preflight = validateEntityPreflight(resolvedBrand, queryContext.canonicalDomain, queries);
  if (!preflight.ok) {
    console.warn(`[AnswerPresence] Preflight warnings for "${resolvedBrand}": ${preflight.issues.join(', ')}`);
    // Only hard-fail on genuine brand corruption (domain token leaked into the
    // brand name itself), never on query-coverage gaps.
    const fatalIssues = preflight.issues.filter((i) =>
      i === 'brand_empty' || i === 'brand_contains_domain_artifacts' || i === 'brand_contains_domain_token'
    );
    if (fatalIssues.length > 0) {
      throw new Error(`Invalid entity normalization: domain leaked into brand name (${fatalIssues.join(',')})`);
    }
    // Ensure a domain probe exists so the site: operator query is always tested.
    if (preflight.issues.includes('missing_domain_probe')) {
      const root = toRootDomain(queryContext.canonicalDomain);
      queries = [
        ...queries,
        { text: `site:${root} ${resolvedBrand}`, intent: 'direct', rationale: 'Injected: domain probe', synthesis: 'template' as const },
      ];
    }
  }

  const CONCURRENCY = Math.max(1, parseInt(process.env.ANSWER_PRESENCE_CONCURRENCY ?? '6', 10) || 6);
  const evidence: QueryEvidence[] = [];
  for (let i = 0; i < queries.length; i += CONCURRENCY) {
    const batch = queries.slice(i, i + CONCURRENCY);
    evidence.push(...await Promise.all(
      batch.map((q) => testOneQuery(q, resolvedBrand, domain, valueSignals, entityAliases, tier, apiKey, entityResolvable, entityProfile.entityConfidence)),
    ));
  }

  // STEP 4+5: Gap detection + scoring
  const gaps = detectGaps(identity, queries, evidence, entityProfile.brandRecognition);
  const scores = computeScores(evidence, gaps, identity);
  const synthesis = computeSynthesisInclusionMetrics(evidence, queries.length, evidence.filter((e) => e.mentioned).length);

  // STEP 6: SPA visibility (optional, non-fatal)
  const spaReport = scrapeResult
    ? await buildSpaVisibilityReportIfAvailable(scrapeResult, identity.primaryEntity, synthesis)
    : undefined;

  // STEP 6b: Query Trust Engine — pure deterministic scoring, no LLM calls
  const brandTokens = [resolvedBrand, ...entityAliases].filter(Boolean).map(s => s.toLowerCase());
  const categoryTokens = topicTokens([
    ...identity.productTopics,
    queryContext.canonicalCategory,
    identity.businessCategory,
  ]);
  const qteQueries = queries.map(q => ({ text: q.text, intent: q.intent }));
  const qteResult = scoreAudit(qteQueries, evidence, brandTokens, categoryTokens);

  // Attach SIS to each evidence row (index-aligned)
  for (let i = 0; i < evidence.length; i++) {
    const sis = qteResult.signal_integrity_scores[i];
    if (sis) (evidence[i] as QueryEvidence & { signal_integrity?: typeof sis }).signal_integrity = sis;
  }

  if (qteResult.audit_confidence.warnings.length > 0) {
    console.info(`[QTE] Audit confidence ${qteResult.audit_confidence.score}/100 — ${qteResult.audit_confidence.human_readable}`);
    for (const w of qteResult.audit_confidence.warnings) {
      console.info(`[QTE] Warning: ${w}`);
    }
  }

  // Persist QTE scores to audit_queries / audit_signals (fire-and-forget, never blocks response)
  if (auditId) {
    void (async () => {
      try {
        const pool = getPool();
        const { randomUUID } = await import('node:crypto');
        for (let i = 0; i < queries.length; i++) {
          const q = queries[i]!;
          const qqs = qteResult.query_quality_scores[i];
          const sis = qteResult.signal_integrity_scores[i];
          if (!qqs) continue;
          const queryRowId = randomUUID();
          await pool.query(
            `INSERT INTO audit_queries
               (id, audit_id, query_text, human_score, brand_score, intent_score,
                surface_score, duplicate_score, query_quality_score, weak_reasons, verdict)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             ON CONFLICT (id) DO NOTHING`,
            [
              queryRowId, auditId, q.text,
              qqs.human_intent, qqs.brand_specificity, qqs.intent_clarity,
              qqs.surface_relevance, qqs.uniqueness, qqs.total,
              qqs.weak_reasons, qqs.verdict,
            ],
          );
          if (sis) {
            await pool.query(
              `INSERT INTO audit_signals
                 (id, query_id, audit_id, identity_score, context_score,
                  authority_score, citation_score, signal_integrity_score, classification, evidence_state)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
               ON CONFLICT (id) DO NOTHING`,
              [
                randomUUID(), queryRowId, auditId,
                sis.identity_match, sis.context_match, sis.authority_match,
                sis.citation_strength_score, sis.total, sis.classification, sis.evidence_state,
              ],
            );
          }
        }
      } catch (persistErr: any) {
        console.warn('[QTE] audit_queries/audit_signals persist failed (non-fatal):', persistErr?.message);
      }
    })();
  }

  // STEP 7: Assemble final result
  const finalResult = buildFinalAnswerPresenceResult({ resolvedBrand, identity, queries, evidence, gaps, scores, synthesis, spaReport, synthesisOutcome, entityProfile, tier });

  // Attach QTE scores to the result
  finalResult.query_quality_scores = qteResult.query_quality_scores;
  finalResult.coverage_confidence = qteResult.coverage_confidence;
  finalResult.audit_confidence = qteResult.audit_confidence;

  // Fire-and-forget external entity linking (Wikidata/Wikipedia/GitHub/npm etc.)
  // Never blocks the response; logged on failure for observability.
  linkEntity(resolvedBrand, entityType).catch((err: unknown) => {
    console.warn('[AnswerPresence] linkEntity fire-and-forget failed:', (err as Error)?.message ?? err);
  });

  return finalResult;
}

/** Exported for regression tests of the scoring maths. */
export { computeScores as computeAnswerPresenceScores };
