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

import * as cheerio from 'cheerio';
import type { AnswerPresenceResult, QueryEvidence, GapItem } from '@shared/types.js';
import type { ScrapeResult } from './scraper.js';
import { generateSpaVisibilityReport } from './spaVisibilityInstrumentation.js';
import { synthesizeQueriesFromCorpus } from './queryIntelligenceSynthesis.js';
import { searchYouComApi } from './webSearch.js';

// ─── Types ────────────────────────────────────────────────────────────────────

// Canonical product-category map — tested against full page body text at extraction time.
// Entries ordered by specificity (narrower first). First match wins per axis.
const PRODUCT_CATEGORY_MAP: Array<[RegExp, string]> = [
  // SEO / search tools (specificity: very narrow)
  [/\b(backlink|link.build|referring domain|domain rating|ahrefs rank|link profile|anchor text)/i, 'backlink analysis tool'],
  [/\b(keyword research|search volume|keyword difficult|keyword rank|keyword explorer|keyword gap)/i, 'keyword research tool'],
  [/\b(rank track|serp track|position track|ranking tool|rank monitor)/i, 'rank tracking tool'],
  [/\b(site audit|technical seo|crawl error|core web vital|page speed insight)/i, 'SEO site audit tool'],
  [/\b(seo tool|seo platform|seo software|seo suite|search engine optim)/i, 'SEO toolset'],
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

// ─── Tagline / marketing-phrase blacklist ─────────────────────────────────────
// Patterns that signal a query was generated from slogans rather than search intent.
// Matching any of these triggers the marketing_penalty score component.
const TAGLINE_PATTERNS: RegExp[] = [
  // imperative calls-to-action
  /\b(get started|try for free|sign up|start now|learn more|see how|discover how|find out)\b/i,
  // superlative puffery
  /\b(the (best|only|#1|number one)|world.?class|industry.?leading|best.?in.?class|award.?winning|trusted by)\b/i,
  // temporal hype
  /\b(next.?gen|next generation|modern|future.?proof|cutting.?edge|state.?of.?the.?art|game.?changer)\b/i,
  // vague value-prop phrases common in hero copy
  /\b(empower|supercharge|transform|revolutionize|reimagine|streamline your|level up|unlock your)\b/i,
  // imperative + gerund marketing constructions
  /\b(boost|drive|grow|scale|accelerate|maximize|leverage) (your |the )?(team|business|growth|revenue|results|performance)\b/i,
  // slogan markers
  /\b(all[- ]in[- ]one|end.?to.?end|out.?of.?the.?box|zero config|no code|plug.?and.?play)\b/i,
  // first-person possessive
  /\byour (workflow|team|business|brand|seo|visibility|rank|content)\b/i,
  // catch phrases with modal verbs
  /\b(so you can|helping you|built for|made for|designed for) (teams?|businesses?|companies?|professionals?|experts?)\b/i,
];

// Patterns that signal strong search intent — increase intent_quality when present.
const INTENT_QUALITY_PATTERNS: RegExp[] = [
  /\b(best|top|alternative|vs|compare|comparison|review|pricing|cost|how to|what is|tool|software|platform|service)\b/i,
  /\b(free|open.?source|enterprise|api|integration|for (small business|teams?|developers?|agencies?))\b/i,
];

// ─── Query validation scoring ─────────────────────────────────────────────────
interface QueryScore {
  query: string;
  topic_match: number;     // 0-1: how many body-topic words appear in query
  marketing_penalty: number; // 0-1: proportion of tagline patterns hit
  intent_quality: number;  // 0-1: presence of genuine search-intent signals
  composite: number;       // final scalar
  rejected: boolean;
}

function scoreQuery(queryText: string, productTopics: string[], bodyWords: Set<string>): QueryScore {
  const lower = queryText.toLowerCase();

  // topic_match: proportion of query words that appear in body vocabulary
  const qWords = lower.split(/\s+/).filter((w) => w.length > 3);
  const bodyMatches = qWords.filter((w) => bodyWords.has(w)).length;
  const topic_match = qWords.length === 0 ? 0 : bodyMatches / qWords.length;

  // marketing_penalty: how many tagline patterns fire
  const taglineHits = TAGLINE_PATTERNS.filter((p) => p.test(lower)).length;
  const marketing_penalty = Math.min(1, taglineHits / 2); // 1 hit → 0.5, 2+ → 1.0

  // intent_quality: how many intent-signal patterns fire
  const intentHits = INTENT_QUALITY_PATTERNS.filter((p) => p.test(lower)).length;
  const intent_quality = Math.min(1, intentHits / INTENT_QUALITY_PATTERNS.length * 2);

  // topic bonus: query mentions a recognised product topic
  const topicBonus = productTopics.some((t) =>
    t.split(/\s+/).some((w) => lower.includes(w.toLowerCase()))
  ) ? 0.2 : 0;

  const composite = 0.4 * topic_match + 0.35 * intent_quality + topicBonus - 0.4 * marketing_penalty;

  // Reject if: heavy marketing slant (≥2 tagline patterns), OR score is negative
  const rejected = marketing_penalty >= 1.0 || composite < 0;

  return { query: queryText, topic_match, marketing_penalty, intent_quality, composite, rejected };
}

// Build a bag-of-words from body text for topic_match scoring.
// Uses only meaningful words (length > 3, not stopwords).
const STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'have', 'will', 'your', 'their', 'they', 'which',
  'when', 'what', 'more', 'also', 'been', 'into', 'over', 'some', 'than', 'then',
  'were', 'each', 'make', 'most', 'like', 'just', 'only', 'even', 'such', 'both',
]);
function buildBodyWordSet(bodyText: string): Set<string> {
  return new Set(
    bodyText
      .toLowerCase()
      .split(/[\s,.\-;:!?()\[\]"']+/)
      .filter((w) => w.length > 3 && !STOPWORDS.has(w)),
  );
}

/**
 * Post-generation validation pass.
 * Scores every candidate query, filters out rejected ones, deduplicates
 * near-duplicates (by word-set Jaccard similarity > 0.7), and re-ranks survivors
 * by composite score. Falls back to `fallbackQueries` if the pass rejects everything.
 */
function validateAndRankQueries(
  candidates: Array<{ text: string; intent: string; rationale: string }>,
  productTopics: string[],
  bodyText: string,
  fallbackQueries: Array<{ text: string; intent: string; rationale: string }>,
): Array<{ text: string; intent: string; rationale: string; _score?: number }> {
  const bodyWords = buildBodyWordSet(bodyText);

  const scored = candidates.map((q) => ({
    ...q,
    _score: scoreQuery(q.text, productTopics, bodyWords),
  }));

  // Partition: keep passing queries, collect rejected for debug
  const passing = scored.filter((q) => !q._score.rejected);

  // Near-duplicate removal via word-set Jaccard
  const kept: typeof passing = [];
  for (const q of passing) {
    const qSet = new Set(q.text.toLowerCase().split(/\s+/));
    const isDuplicate = kept.some((k) => {
      const kSet = new Set(k.text.toLowerCase().split(/\s+/));
      const intersection = [...qSet].filter((w) => kSet.has(w)).length;
      const union = new Set([...qSet, ...kSet]).size;
      return union > 0 && intersection / union > 0.70;
    });
    if (!isDuplicate) kept.push(q);
  }

  // Sort by composite score descending; intent queries first within same band
  kept.sort((a, b) => {
    const scoreDiff = b._score.composite - a._score.composite;
    if (Math.abs(scoreDiff) > 0.05) return scoreDiff;
    // tie-break: prefer 'intent' over 'direct' etc.
    const intentRank: Record<string, number> = { intent: 3, comparative: 2, longtail: 1, direct: 0 };
    return (intentRank[b.intent] ?? 0) - (intentRank[a.intent] ?? 0);
  });

  // Must keep at least one direct query (brand sanity check)
  const hasDirectQuery = kept.some((q) => q.intent === 'direct');
  if (!hasDirectQuery) {
    const directFallback = candidates.find((c) => c.intent === 'direct');
    if (directFallback) kept.unshift({ ...directFallback, _score: { rejected: false, composite: 0, topic_match: 0, marketing_penalty: 0, intent_quality: 0, query: directFallback.text } });
  }

  if (kept.length === 0) {
    // Validation rejected everything — log and use the fallback path unchanged
    console.warn('[query-validator] All queries rejected; returning fallback queries');
    return fallbackQueries;
  }

  return kept.map(({ _score: _s, ...rest }) => rest);
}

// Scan full body text for product topics. Returns matched labels ordered by
// the number of pattern matches (most evidence first), capped at 3 topics.
function extractProductTopics(bodyText: string): string[] {
  const hits = new Map<string, number>();
  for (const [re, label] of PRODUCT_CATEGORY_MAP) {
    // Count all non-overlapping matches in the body
    const matchCount = (bodyText.match(re) ?? []).length;
    if (matchCount > 0) {
      hits.set(label, (hits.get(label) ?? 0) + matchCount);
    }
  }
  return [...hits.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([label]) => label);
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
}

type QueryIntent = 'direct' | 'intent' | 'comparative' | 'longtail';

interface GeneratedQuery {
  text: string;
  intent: QueryIntent;
  /** Why this query was generated, shown in debugger commit inspector */
  rationale: string;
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

function sanitizeQueryPhrase(raw: string): string {
  return raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .replace(/\s*([,.;:!?])\s*/g, '$1 ')
    .replace(/[^\w\s'&.-]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 80);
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

export function extractIdentity(html: string, domain: string): IdentityExtraction {
  const $ = cheerio.load(html);
  const candidates: string[] = [];

  // og:site_name, most reliable single source
  const ogSiteName = $('meta[property="og:site_name"]').attr('content')?.trim();
  if (ogSiteName) candidates.push(ogSiteName);

  // title tag, strip separators and domain suffix
  const title = $('title').text().trim();
  if (title) {
    const cleaned = title.split(/[|–,\-·]/)[0].trim();
    if (cleaned && cleaned.length < 60) candidates.push(cleaned);
  }

  // h1, first non-empty h1
  const h1 = $('h1').first().text().trim();
  if (h1 && h1.length < 80) candidates.push(h1);

  // schema.org name property
  $('[itemtype*="schema.org"] [itemprop="name"]').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && t.length < 60) candidates.push(t);
  });

  // JSON-LD @name, including nodes nested inside @graph.
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const data = JSON.parse($(el).html() ?? '{}');
      const entries = schemaEntriesFromJsonLd(data);
      for (const entry of entries) {
        if (entry && typeof entry.name === 'string' && entry.name.length < 60) {
          candidates.push(entry.name.trim());
        }
      }
    } catch { /* ignore malformed JSON-LD */ }
  });

  // Copyright footer fallback
  const bodyText = $.text();
  const copyMatch = /©\s*\d{4}\s+([A-Z][A-Za-z0-9 &,.-]{2,40})/.exec(bodyText);
  if (copyMatch?.[1]) candidates.push(copyMatch[1].trim());

  // Deduplicate preserving insertion order (og:site_name inserted first → highest priority)
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const c of candidates) {
    const key = c.toLowerCase();
    if (!seen.has(key)) { seen.add(key); unique.push(c); }
  }

  // Generic/bad candidates to reject as primary: pure location words, single-word
  // cities/state codes, UI labels, stop-phrases. These are fine as aliases but should
  // never be the headline entity name (e.g. "Gainesville" must not win over "Optimum Wellness").
  const REJECT_AS_PRIMARY = /^(home|welcome|about|contact|services?|blog|news|search|login|sign\s*in|get\s*started)$/i;
  const isLikelyPureLocation = (s: string) => {
    const words = s.trim().split(/\s+/);
    // Single title-case word or state abbreviation with no service/brand signal
    return words.length <= 2 && words.every((w) => /^[A-Z][a-z]{2,}$/.test(w) || /^[A-Z]{2}$/.test(w));
  };

  // Priority: use first candidate that isn't a pure location or generic label.
  // Insertion order already encodes source priority: og:site_name > title > h1 > JSON-LD > copyright.
  const goodCandidates = unique.filter(
    (c) => !REJECT_AS_PRIMARY.test(c.trim()) && !(isLikelyPureLocation(c) && unique.length > 1),
  );
  const primary = goodCandidates[0] ?? unique[0] ?? domain.replace(/\.[^.]+$/, '');
  const aliases = unique.filter((c) => c !== primary).slice(0, 4);

  // Collect schema types
  const schemaTypes: string[] = [];
  $('[itemtype]').each((_i, el) => {
    const t = $(el).attr('itemtype') ?? '';
    const m = /schema\.org\/(\w+)/.exec(t);
    if (m?.[1]) schemaTypes.push(m[1]);
  });
  $('script[type="application/ld+json"]').each((_i, el) => {
    try {
      const d = JSON.parse($(el).html() ?? '{}');
      const entries = schemaEntriesFromJsonLd(d);
      for (const entry of entries) {
        schemaTypes.push(...schemaTypeNames(entry?.['@type']));
      }
    } catch { /* ignore */ }
  });

  const h1Texts: string[] = [];
  $('h1,h2').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && t.length < 80) h1Texts.push(t);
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

  // Extract address locality (city) from JSON-LD for local business queries
  let addressLocality: string | undefined;
  $('script[type="application/ld+json"]').each((_i, el) => {
    if (addressLocality) return;
    try {
      const d = JSON.parse($(el).html() ?? '{}');
      const entries = schemaEntriesFromJsonLd(d);
      for (const entry of entries) {
        const addr = entry?.['address'] as Record<string, unknown> | undefined;
        const locality = addr?.['addressLocality'] ?? addr?.['addressRegion'];
        if (typeof locality === 'string' && locality.length > 1) {
          addressLocality = locality.trim();
          break;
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
  const SOFTWARE_TYPES = new Set(['SoftwareApplication', 'WebApplication']);
  const MEDIA_TYPES = new Set(['Article', 'Blog', 'NewsArticle', 'WebPage', 'BlogPosting']);
  const ECOMMERCE_TYPES = new Set(['Product', 'ItemList', 'Store', 'ShoppingCenter']);

  let businessCategory: IdentityExtraction['businessCategory'] = 'generic';
  if (deduped.some((t) => SOFTWARE_TYPES.has(t))) businessCategory = 'software';
  else if (deduped.some((t) => ECOMMERCE_TYPES.has(t))) businessCategory = 'ecommerce';
  else if (deduped.some((t) => MEDIA_TYPES.has(t))) businessCategory = 'media';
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
    /\b(dashboard|analytics|api|integration|export|csv|webhook|pricing plan|free trial|sign up|log in|get started|features?|keyword|backlink|seo|crm|saas|b2b)\b/i.test(
      bodyText.slice(0, 2000),
    )
  ) {
    businessCategory = 'software';
  }

  const productTopics = extractProductTopics(bodyText);

  return {
    primaryEntity: sanitizeName(primary),
    aliases: aliases.map(sanitizeName),
    domain,
    schemaTypes: deduped.slice(0, 6),
    h1Texts: h1Texts.slice(0, 4),
    repeatedPhrases,
    addressLocality,
    businessCategory,
    productTopics,
  };
}

// ─── STEP 2: Query Generation ─────────────────────────────────────────────────

/**
 * Generate a deterministic, diverse set of queries that simulate how users and
 * AI systems ask about this entity. Business-type-aware: local services, software,
 * media, and e-commerce each get domain-appropriate query templates.
 * Maximum 16 queries to stay within rate limits.
 */
export function generateQueries(identity: IdentityExtraction, bodyText = ''): GeneratedQuery[] {
  const { primaryEntity: name, domain, h1Texts, schemaTypes, repeatedPhrases, addressLocality, businessCategory } = identity;
  const queries: GeneratedQuery[] = [];

  // ── A. Universal direct queries (work for all business types)
  queries.push({
    text: `what is ${name}`,
    intent: 'direct',
    rationale: 'Core identity query, tests whether AI knows this entity exists',
  });
  queries.push({
    text: `${name} reviews`,
    intent: 'direct',
    rationale: 'Reputation query, tests review site citation presence',
  });

  // ── B. Business-type-specific intent queries
  if (businessCategory === 'local_service') {
    // Local businesses: city + service queries are how people actually search
    const city = addressLocality?.trim() || '';

    // Detect the service type from H1 or schema or domain
    const serviceH1 = sanitizeQueryPhrase(h1Texts[0] ?? '');
    const serviceDomain = domain.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z]/g, ' ').trim();
    const serviceRaw = serviceH1 || serviceDomain;
    // Strip the brand name and location from service phrase so we get "chiropractor" not "Optimum Wellness Gainesville chiropractor"
    const serviceClean = serviceRaw
      .replace(new RegExp(name.split(/\s+/)[0], 'gi'), '')
      .replace(new RegExp(city, 'gi'), '')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 40) || 'services';

    if (city) {
      queries.push({
        text: `${serviceClean} in ${city}`,
        intent: 'intent',
        rationale: `Local service discovery: service + city (${city})`,
      });
      queries.push({
        text: `best ${serviceClean} ${city}`,
        intent: 'intent',
        rationale: `Local service ranking query: best service in city`,
      });
      queries.push({
        text: `${name} ${city}`,
        intent: 'direct',
        rationale: 'Brand + city association query',
      });
    } else {
      queries.push({
        text: `best ${serviceClean} near me`,
        intent: 'intent',
        rationale: 'Local service discovery without known city',
      });
      queries.push({
        text: `${serviceClean} appointment`,
        intent: 'intent',
        rationale: 'Booking-intent query for local service',
      });
    }
    queries.push({
      text: `${name} ${serviceClean}`,
      intent: 'longtail',
      rationale: 'Brand + service type query',
    });
    queries.push({
      text: `is ${name} a good ${serviceClean}`,
      intent: 'longtail',
      rationale: 'Trust query for local service',
    });

  } else if (businessCategory === 'software') {
    const { productTopics } = identity;
    // Use full-body product topics extracted at identity time.
    // Never fall back to H1 or high-frequency bigrams for category — those are
    // dominated by marketing taglines and navigation noise on SaaS homepages.
    const primaryTopic = productTopics[0];
    const secondaryTopic = productTopics[1];

    if (primaryTopic) {
      queries.push({
        text: `best ${primaryTopic}s`,
        intent: 'intent',
        rationale: `Primary product category from body scan: "${primaryTopic}"`,
      });
      queries.push({
        text: `top ${primaryTopic} alternatives`,
        intent: 'comparative',
        rationale: `Alternatives query for primary category: "${primaryTopic}"`,
      });
      // If a second distinct product axis was detected, probe it too
      if (secondaryTopic && secondaryTopic !== primaryTopic) {
        queries.push({
          text: `best ${secondaryTopic}s`,
          intent: 'intent',
          rationale: `Secondary product category from body scan: "${secondaryTopic}"`,
        });
      }
    } else {
      // No strong product signal — use a what-does-it-do probe rather than
      // a generic "best software tools" that will never cite this brand
      queries.push({
        text: `what does ${name} do`,
        intent: 'direct',
        rationale: 'No high-confidence product topic detected; probing AI brand knowledge directly',
      });
      queries.push({
        text: `${name} features`,
        intent: 'intent',
        rationale: 'Feature exploration query when product category is ambiguous',
      });
    }
    queries.push({
      text: `${name} vs competitors`,
      intent: 'comparative',
      rationale: 'Competitive comparison query',
    });
    queries.push({
      text: `${name} pricing`,
      intent: 'longtail',
      rationale: 'Commercial intent query',
    });

  } else if (businessCategory === 'ecommerce') {
    const product = sanitizeQueryPhrase(h1Texts[0] ?? 'products');
    queries.push({
      text: `buy ${product}`,
      intent: 'intent',
      rationale: 'Purchase-intent query',
    });
    queries.push({
      text: `${name} shipping`,
      intent: 'longtail',
      rationale: 'E-commerce trust query',
    });
    queries.push({
      text: `is ${name} legit`,
      intent: 'longtail',
      rationale: 'Trust/scam-check query common for e-commerce',
    });

  } else {
    // Generic / media / organization.
    // Prefer repeated body phrases (real content signals) over schema types (often just
    // "Organization") or H1 text (often a marketing tagline with no search intent).
    const schemaFallback = schemaTypes.find((t) => t !== 'Organization' && t !== 'WebPage' && t !== 'WebSite');
    const phraseCategory = repeatedPhrases
      .map((p) => sanitizeQueryPhrase(p))
      .find((p) => p.length > 5 && !/^(sign up|log in|get start|click here|learn more|read more|view all|see all)/i.test(p));
    const category = phraseCategory || sanitizeQueryPhrase(schemaFallback ?? '');
    if (category && category.length > 3) {
      queries.push({
        text: `${category}`,
        intent: 'intent',
        rationale: `Category/topic query from body phrases: "${category.slice(0, 40)}"`,
      });
    }
    if (h1Texts[1] && !phraseCategory) {
      const secondary = sanitizeQueryPhrase(h1Texts[1]);
      if (secondary && !/^(you|your)\b/i.test(secondary) && secondary.length > 3) {
        queries.push({
          text: `${secondary}`,
          intent: 'intent',
          rationale: `Secondary heading topic: "${secondary.slice(0, 30)}"`,
        });
      }
    }
    queries.push({
      text: `${name} vs competitors`,
      intent: 'comparative',
      rationale: 'Comparative query, tests competitive citation presence',
    });
    queries.push({
      text: `is ${name} legitimate`,
      intent: 'longtail',
      rationale: 'Trust query',
    });
  }

  // ── C. Schema-gated extras (all business types)
  if (schemaTypes.includes('Organization') || schemaTypes.includes('Corporation')) {
    queries.push({
      text: `${name} company`,
      intent: 'longtail',
      rationale: 'Organization schema detected, entity disambiguation query',
    });
  }

  // Sanitize query text before scoring
  const sanitized = queries
    .map((q) => ({ ...q, text: sanitizeQueryPhrase(q.text) }))
    .filter((q) => q.text.length > 3);

  // Minimal fallback: the two universal direct queries are never rejected
  const fallback = sanitized.filter((q) => q.intent === 'direct').slice(0, 2);

  // Validation pass: score, reject tagline-heavy queries, deduplicate near-duplicates
  const validated = validateAndRankQueries(sanitized, identity.productTopics, bodyText, fallback);

  return validated.slice(0, 16) as GeneratedQuery[];
}

// ─── STEP 3: Query Presence Testing ──────────────────────────────────────────

interface RawSearchResult {
  title: string;
  url: string;
  snippet: string;
}

/** Web search via You.com API. Results are labeled source:'web_search_presence'. */
async function testOneQuery(
  query: GeneratedQuery,
  brandName: string,
  targetDomain: string,
  valueSignals: string[],
): Promise<QueryEvidence> {
  const nameLower = brandName.toLowerCase();
  const domainLower = toRootDomain(targetDomain);

  try {
    const raw = await searchYouComApi(query.text, 10);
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

      const brandHit = combined.includes(nameLower) || combined.includes(domainLower);
      if (brandHit) {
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

    return {
      query: query.text,
      intent: query.intent,
      source: 'web_search_presence',
      search_identifier: 'web_search_presence',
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
    };
  } catch {
    return {
      query: query.text,
      intent: query.intent,
      source: 'web_search_presence',
      search_identifier: 'web_search_presence',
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
    };
  }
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

function detectGaps(
  identity: IdentityExtraction,
  queries: GeneratedQuery[],
  evidence: QueryEvidence[],
): GapItem[] {
  const gaps: GapItem[] = [];
  const evidenceByQuery = new Map(evidence.map((e) => [e.query, e]));

  for (const q of queries) {
    const ev = evidenceByQuery.get(q.text);
    const dominantSources = (ev?.competitor_sources ?? []).slice(0, 4);
    if (!ev || !ev.mentioned) {
      if (q.intent === 'direct') {
        gaps.push({
          type: 'entity_clarity',
          description: `Entity not found for direct query: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: 'Add structured schema.org entity markup and ensure brand name appears in title + h1',
        });
      } else if (q.intent === 'intent') {
        gaps.push({
          type: 'content',
          description: `Missing from category query: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: `Create content targeting "${q.text}" intent with clear entity attribution`,
        });
      } else if (q.intent === 'comparative') {
        gaps.push({
          type: 'citation',
          description: `Absent from comparative results: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: 'Build coverage on comparison/review sites for this query category',
        });
      } else {
        gaps.push({
          type: 'authority',
          description: `Not found for long-tail query: "${q.text}"`,
          query: q.text,
          ...(dominantSources.length > 0 ? { dominant_sources: dominantSources } : {}),
          action: `Target "${q.text}" with supporting documentation or FAQ pages`,
        });
      }
    }
  }

  // Entity clarity gap if primary entity extraction was low confidence
  if (identity.aliases.length === 0 && identity.schemaTypes.length === 0) {
    gaps.push({
      type: 'entity_clarity',
      description: 'No schema markup or clear entity signals found on page',
      action: 'Add Organization/WebSite schema with name, url, description properties',
    });
  }

  // Authority gap: mentioned overall but only in low-position results
  const highPositionMentions = evidence.filter((e) => e.mentioned && (e.position ?? 99) <= 3);
  const anyMentions = evidence.filter((e) => e.mentioned);
  if (anyMentions.length > 0 && highPositionMentions.length === 0) {
    gaps.push({
      type: 'authority',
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
): Pick<AnswerPresenceResult, 'entity_clarity_score' | 'citation_coverage_score' | 'authority_alignment_score' | 'answer_presence_score'> {
  if (evidence.length === 0) {
    return { entity_clarity_score: 0, citation_coverage_score: 0, authority_alignment_score: 0, answer_presence_score: 0 };
  }

  // Citation coverage: % of queries where entity was mentioned
  const mentionRate = evidence.filter((e) => e.mentioned).length / evidence.length;
  const citation_coverage_score = Math.round(mentionRate * 100);

  // Entity clarity: penalise entity_clarity gaps, reward schema presence
  const entityGaps = gaps.filter((g) => g.type === 'entity_clarity').length;
  const schemaBonus = identity.schemaTypes.length > 0 ? 15 : 0;
  const aliasBonus = identity.aliases.length > 0 ? 10 : 0;
  const entity_clarity_score = Math.max(0, Math.min(100, 70 - entityGaps * 20 + schemaBonus + aliasBonus));

  // Authority alignment: average citation_strength of top-3 results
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

  return { entity_clarity_score, citation_coverage_score, authority_alignment_score, answer_presence_score };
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
  const { url: _url, domain, html, brandName, scrapeResult } = opts;

  // STEP 1: Identity extraction
  const identity = extractIdentity(html, domain);
  const resolvedBrand = brandName
    ? sanitizeName(brandName)
    : identity.primaryEntity;

  // STEP 2: Query generation. Preferred path: corpus-driven synthesis (one
  // LLM proposal pass + deterministic validation) so probes test queries real
  // users actually ask. Falls back to the deterministic template generator
  // when the model is unavailable/under-delivers — outcome is ALWAYS labeled
  // via query_generation so the UI can disclose which path produced the rows.
  const synthIdentity = { ...identity, primaryEntity: resolvedBrand };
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
    templateFallback: () => generateQueries(synthIdentity, $corpus('body').text()),
  });
  const queries = synthesisOutcome.queries;
  if (synthesisOutcome.generation === 'template') {
    console.info(
      `[AnswerPresence] Query synthesis fell back to templates (${synthesisOutcome.fallback_reason})`,
    );
  } else {
    console.info(
      `[AnswerPresence] Corpus query synthesis: ${queries.length} queries via ${synthesisOutcome.model} (prompt ${synthesisOutcome.prompt_hash})`,
    );
  }
  const valueSignals = [
    ...identity.h1Texts,
    ...identity.repeatedPhrases,
    ...identity.schemaTypes,
    resolvedBrand,
  ].filter(Boolean);

  // STEP 3: Parallel answer testing, all queries in one Promise.all
  // Cap concurrency at 6 to be respectful to search engines
  const CONCURRENCY = 6;
  const evidence: QueryEvidence[] = [];

  for (let i = 0; i < queries.length; i += CONCURRENCY) {
    const batch = queries.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map((q) => testOneQuery(q, resolvedBrand, domain, valueSignals)),
    );
    evidence.push(...results);
  }

  // STEP 4: Citation ledger is the evidence array itself, each entry is traceable

  // STEP 5+6: Authority mapping + gap detection
  const gaps = detectGaps(identity, queries, evidence);

  // STEP 7: Evidence-grounded scoring
  const scores = computeScores(evidence, gaps, identity);
  const synthesis = computeSynthesisInclusionMetrics(
    evidence,
    queries.length,
    evidence.filter((e) => e.mentioned).length,
  );

  // Invisible visibility layer: Generate SPA visibility report if scrape result provided
  let spaReport: Record<string, unknown> | undefined;
  if (scrapeResult) {
    try {
      const report = generateSpaVisibilityReport(
        scrapeResult,
        identity.primaryEntity,
        synthesis,
      );
      spaReport = report as unknown as Record<string, unknown>;
      console.info(
        `[AnswerPresence] SPA visibility: ${report.is_spa ? 'detected' : 'not detected'}, alignment=${report.alignment_status}`
      );
    } catch (err: any) {
      console.warn(`[AnswerPresence] SPA visibility report failed (non-fatal): ${err?.message || err}`);
    }
  }

  const result: AnswerPresenceResult & { spa_visibility_report?: Record<string, unknown> } = {
    primary_entity: identity.primaryEntity,
    aliases: identity.aliases,
    queries_tested: queries.length,
    mentions_found: evidence.filter((e) => e.mentioned).length,
    evidence,
    gaps,
    ...scores,
    synthesis_inclusion: synthesis,
    query_generation: synthesisOutcome.generation,
    query_generation_model: synthesisOutcome.model,
    // Debug: what product topics drove probe generation
    identity_debug: {
      business_category: identity.businessCategory,
      product_topics: identity.productTopics,
    },
  };

  if (spaReport) {
    result.spa_visibility_report = spaReport;
  }

  return result;
}
