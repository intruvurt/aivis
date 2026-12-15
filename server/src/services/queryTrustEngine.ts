/**
 * Query Trust Engine (QTE)
 *
 * Pure deterministic scoring — no LLM calls, no DB reads.
 * No-drift law: these functions must never mutate the deterministic audit score.
 *
 * Three independent scores gate every visibility conclusion:
 *   scoreQueryQuality()       → QQS  (was the query good enough?)
 *   scoreCoverageConfidence() → CCS  (was the query set large/diverse enough?)
 *   scoreSignalIntegrity()    → SIS  (is this mention genuine?)
 *   buildAuditConfidence()    → composite + human-readable conclusion
 */

import type {
  AuditConfidence,
  CoverageConfidenceBand,
  CoverageConfidenceScore,
  EvidenceState,
  QueryQualityScore,
  SignalClassification,
  SignalIntegrityScore,
} from '@aivis/shared-types/queryTrustTypes';
import type { QueryEvidence } from '@aivis/shared-types';
import { wordOverlap } from '../utils/similarity.js';

const DEFAULT_QUERY_QUALITY_THRESHOLD = 70;
const DEFAULT_QUERY_WARNING_THRESHOLD = 50;
const DEFAULT_SIS_VALID_THRESHOLD = 70;
const DEFAULT_SIS_AMBIGUOUS_THRESHOLD = 40;
const BRAND_ALIAS_BOUNDARY = /[^\p{L}\p{N}]+/u;
const NEGATIVE_CONTEXT_TERMS = ['not recommend', 'avoid', 'worse than', 'fails to', 'poor', 'do not recommend', 'bad fit', 'avoid using'];
const POSITIVE_CONTEXT_TERMS = ['recommend', 'best', 'top', 'leading', 'ideal', 'trusted', 'strong', 'excellent', 'great'];

// ─── Constants ─────────────────────────────────────────────────────────────

const QQS_THRESHOLD_TRUSTED = DEFAULT_QUERY_QUALITY_THRESHOLD;
const QQS_THRESHOLD_WARNING = DEFAULT_QUERY_WARNING_THRESHOLD;

const SIS_THRESHOLD_VALID = DEFAULT_SIS_VALID_THRESHOLD;
const SIS_THRESHOLD_AMBIGUOUS = DEFAULT_SIS_AMBIGUOUS_THRESHOLD;

const INTENT_SIGNALS: Record<string, string[]> = {
  definition: ['what is', 'what are', 'define', 'meaning of', 'explain', 'what does', 'what do', 'which'],
  comparison: ['vs', 'versus', 'compare', 'alternatives to', 'alternative to', 'vs.', 'or ', 'difference between', 'differences between'],
  how_to: ['how to', 'how do i', 'how can i', 'steps to', 'guide to', 'tutorial', 'how do', 'how can'],
  evaluation: ['review', 'best', 'top', 'rated', 'recommend', 'worth it', 'pros cons'],
  trust: ['legit', 'safe', 'scam', 'reliable', 'trustworthy', 'support', 'pricing'],
  discovery: [
    'tools for', 'software for', 'platform for', 'solution for', 'services for',
    'tool to', 'tools to', 'tool that', 'tools that', 'software that', 'platform that',
    'app to', 'app that', 'service that', 'audit platform', 'with fix',
    'tool with', 'tools with', 'platform with', 'software with', 'system with',
    'audit tool', 'scoring system', 'checker', 'tracker',
  ],
  // Search-operator probes ("site:example.com Brand") are navigational lookups.
  navigational: ['site:'],
  // Problem / diagnostic questions ("my site ranks but AI never mentions it, why").
  diagnostic: ['why', 'not showing', 'never mentions', 'not cited', 'not mentioned', 'not appearing', 'how to fix', 'fix'],
};

/**
 * Phrase match on word boundaries, so "why" does not match inside another
 * word and "fix" does not match "prefix". Before 15 Dec 2026 this was a plain
 * substring check over a short list, and clear questions such as "difference
 * between seo rank tracking and ai citation measurement" or "tool to audit if
 * ai models can extract answers from my content" were rejected as "no_intent".
 */
function hasIntentPhrase(query: string, phrase: string): boolean {
  const trimmed = phrase.trim();
  if (!trimmed) return false;
  // Phrases ending in punctuation ("site:") need no trailing boundary.
  const tail = /[\p{L}\p{N}]$/u.test(trimmed) ? '([^\\p{L}\\p{N}]|$)' : '';
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(trimmed)}${tail}`, 'iu');
  return pattern.test(query);
}

const QUESTION_WORDS = ['how', 'what', 'why', 'which', 'when', 'where', 'who', 'can', 'does', 'is', 'are'];
const NATURAL_MODIFIERS = ['best', 'top', 'vs', 'compare', 'alternatives', 'reviews', 'guide', 'help', 'list'];
const GENERIC_CATEGORY_PATTERNS = /^(ai|seo|marketing|software|saas|tools?|platform|service|app|website)s?$/i;

/** Words too generic to tie a query to this site's topic. */
const TOPIC_STOPWORDS = new Set([
  'about', 'after', 'also', 'best', 'from', 'have', 'into', 'more', 'most', 'that', 'their', 'them',
  'then', 'there', 'these', 'they', 'this', 'what', 'when', 'where', 'which', 'with', 'your', 'yours',
  'generic', 'organization', 'website', 'webpage', 'webapplication', 'thing', 'online', 'free',
]);

/**
 * Topic words for QQS "is this query about this site's subject". Callers
 * passed the business category enum ("software", "generic") and schema types
 * ("organization", "website"), which natural queries never contain, so every
 * unbranded discovery query scored no_entity and was rejected: 11 of 15 on
 * peerpush.net (15 Dec 2026). Product-topic phrases are split into words.
 */
export function topicTokens(phrases: Array<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const phrase of phrases) {
    for (const raw of String(phrase || '').toLowerCase().split(/[^a-z0-9]+/)) {
      if (raw.length >= 4 && !TOPIC_STOPWORDS.has(raw)) out.add(raw);
    }
  }
  return [...out];
}

function mentionsTopic(query: string, tokens: string[]): boolean {
  return tokens.some((t) => {
    if (!t) return false;
    const stem = t.length > 5 && t.endsWith('s') ? t.slice(0, -1) : t;
    return new RegExp(`\\b${escapeRegExp(stem)}`, 'i').test(query);
  });
}

export function containsBrandAlias(text: string, brandName: string): boolean {
  const normalizedText = text.toLowerCase();
  const normalizedBrand = brandName.toLowerCase().trim();
  if (!normalizedText || !normalizedBrand) return false;

  const brandTokens = normalizedBrand.split(BRAND_ALIAS_BOUNDARY).filter(Boolean);
  if (brandTokens.length === 0) return false;

  const escapedBrand = escapeRegExp(normalizedBrand);
  const boundaryPattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapedBrand}([^\\p{L}\\p{N}]|$)`, 'iu');
  if (boundaryPattern.test(normalizedText)) return true;

  return brandTokens.every(token => normalizedText.includes(token));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function analyzeContextSentiment(context: string): 'positive' | 'negative' | 'neutral' {
  const lower = context.toLowerCase();
  const hasNegative = NEGATIVE_CONTEXT_TERMS.some(term => lower.includes(term));
  const hasPositive = POSITIVE_CONTEXT_TERMS.some(term => lower.includes(term));
  if (hasNegative) return 'negative';
  if (hasPositive) return 'positive';
  return 'neutral';
}

function buildContextWindow(text: string, needle: string): string {
  const idx = text.toLowerCase().indexOf(needle.toLowerCase());
  if (idx === -1) return text;
  const start = Math.max(0, idx - 40);
  const end = Math.min(text.length, idx + needle.length + 40);
  return text.slice(start, end);
}

// ─── 1. Query Quality Score (QQS) ─────────────────────────────────────────

/**
 * Score a single query.
 * @param queryText  The query string.
 * @param brandTokens  Canonical brand name + aliases in lowercase.
 * @param categoryTokens  Business category keywords in lowercase.
 * @param allQueries  Full set of queries in this audit (for uniqueness scoring).
 */
export function scoreQueryQuality(
  queryText: string,
  brandTokens: string[],
  categoryTokens: string[],
  allQueries: string[],
): QueryQualityScore {
  const q = queryText.toLowerCase().trim();
  const words = q.split(/\s+/);

  // ── Human intent (0-100) ──────────────────────────────────────────────
  let human_intent = 40; // baseline: most generated queries have some human feel
  if (QUESTION_WORDS.some(w => words[0] === w)) human_intent += 25;
  if (NATURAL_MODIFIERS.some(m => q.includes(m))) human_intent += 15;
  if (words.length >= 4) human_intent += 10;
  if (words.length <= 2) human_intent -= 25;
  // Verb phrases
  if (/\b(is|are|can|does|do|will|should|have)\b/.test(q)) human_intent += 10;
  human_intent = clamp(human_intent, 0, 100);

  // ── Brand specificity (0-100) ─────────────────────────────────────────
  let brand_specificity = 0;
  const hasBrand = brandTokens.some(b => b && containsBrandAlias(q, b));
  if (hasBrand) brand_specificity += 60;
  const hasTopic = mentionsTopic(q, categoryTokens);
  if (hasTopic) brand_specificity += 25;
  if (words.length >= 3 && hasBrand) brand_specificity += 15; // specific phrase, not bare brand
  brand_specificity = clamp(brand_specificity, 0, 100);

  // ── Intent clarity (0-100) ────────────────────────────────────────────
  let intent_clarity = 30; // baseline
  let intentTypesDetected = 0;
  for (const signals of Object.values(INTENT_SIGNALS)) {
    if (signals.some(s => hasIntentPhrase(q, s))) intentTypesDetected++;
  }
  // A query that opens with a question word ("what schema ... do ai models need") has a clear informational intent.
  if (intentTypesDetected === 0 && QUESTION_WORDS.includes(words[0] ?? '')) intentTypesDetected = 1;
  intent_clarity += intentTypesDetected * 25;
  intent_clarity = clamp(intent_clarity, 0, 100);

  // ── Surface relevance (0-100) ─────────────────────────────────────────
  let surface_relevance = 20; // baseline
  if (hasBrand) surface_relevance += 35;
  if (hasTopic) surface_relevance += 30;
  if (intentTypesDetected > 0) surface_relevance += 15;
  surface_relevance = clamp(surface_relevance, 0, 100);

  // ── Uniqueness (0-100) ────────────────────────────────────────────────
  const others = allQueries.filter(x => x.toLowerCase().trim() !== q);
  const maxOverlap = others.length === 0 ? 0 : Math.max(
    ...others.map(other => wordOverlap(q, other.toLowerCase()))
  );
  const uniqueness = clamp(100 - Math.round(maxOverlap * 100), 0, 100);

  // ── Weighted composite ────────────────────────────────────────────────
  // Unbranded discovery queries ("where should I list my product so ChatGPT
  // recommends it") are the ones that test whether AI recommends the site
  // without being told its name. Scoring them on brand specificity rejected
  // every one (10 of 10 on peerpush.net, 15 Dec 2026), so the confidence
  // layer kept only queries that name the brand. Without a brand, the brand
  // dimension is left out and the other weights are rescaled.
  const raw = hasBrand
    ? human_intent * 0.25 +
      brand_specificity * 0.25 +
      intent_clarity * 0.2 +
      surface_relevance * 0.2 +
      uniqueness * 0.1
    : (human_intent * 0.25 + intent_clarity * 0.2 + surface_relevance * 0.2 + uniqueness * 0.1) / 0.75;

  // ── Weak query penalty ────────────────────────────────────────────────
  const weak_reasons: string[] = [];
  let weak_penalty = 0;

  if (words.length <= 2 && !QUESTION_WORDS.includes(words[0] ?? '')) {
    weak_penalty += 25;
    weak_reasons.push('keyword_only: query is too short and keyword-style');
  }
  // Unbranded is fine for a discovery query with a clear intent or topic; it
  // is only weak when nothing says what the query is about.
  if (!hasBrand && !hasTopic && intentTypesDetected === 0) {
    weak_penalty += 20;
    weak_reasons.push('no_entity: query does not reference a specific brand or product');
  }
  if (intentTypesDetected === 0) {
    weak_penalty += 20;
    weak_reasons.push('no_intent: query intent cannot be classified');
  }
  if (words.length <= 3 && words.every(w => GENERIC_CATEGORY_PATTERNS.test(w))) {
    weak_penalty += 20;
    weak_reasons.push('generic_category: query uses only generic category terms');
  }
  if (maxOverlap >= 0.85) {
    weak_penalty += 15;
    weak_reasons.push('duplicate_similarity: query is near-identical to another query in this set');
  }

  const total = clamp(Math.round(raw - weak_penalty), 0, 100);

  let verdict: QueryQualityScore['verdict'];
  if (total >= QQS_THRESHOLD_TRUSTED) verdict = 'trusted';
  else if (total >= QQS_THRESHOLD_WARNING) verdict = 'warning';
  else verdict = 'rejected';

  return {
    total,
    human_intent,
    brand_specificity,
    intent_clarity,
    surface_relevance,
    uniqueness,
    weak_penalty,
    weak_reasons,
    verdict,
  };
}

// ─── 2. Coverage Confidence Score (CCS) ───────────────────────────────────

/**
 * Score the coverage of the full query set.
 * @param queries  All queries tested (text + intent label).
 * @param evidenceRows  Evidence produced by the audit.
 * @param brandTokens  Brand tokens for entity coverage check.
 */
export function scoreCoverageConfidence(
  queries: Array<{ text: string; intent: string }>,
  evidenceRows: QueryEvidence[],
  brandTokens: string[],
): CoverageConfidenceScore {
  const n = queries.length;

  // ── Intent coverage (0-25) ─────────────────────────────────────────────
  const intentTypes = new Set(['direct', 'intent', 'comparative', 'longtail', 'category']);
  const seenIntents = new Set(queries.map(q => q.intent));
  const intentCoverageRatio = seenIntents.size / intentTypes.size;
  const intent_coverage = Math.round(Math.min(intentCoverageRatio, 1) * 25);

  // ── Entity coverage (0-25) ────────────────────────────────────────────
  const queriesWithBrand = queries.filter(q =>
    brandTokens.some(b => b && containsBrandAlias(q.text, b))
  ).length;
  const entityCoverageRatio = n === 0 ? 0 : queriesWithBrand / n;
  const entity_coverage = Math.round(Math.min(entityCoverageRatio, 1) * 25);

  // ── Surface coverage (0-20) ───────────────────────────────────────────
  // Reward diversity of evidence layers (own/thirdparty/model)
  const layers = new Set(evidenceRows.map(e => e.presence_layer ?? 'web'));
  const layerScore = Math.min(layers.size / 3, 1);
  const surface_coverage = Math.round(layerScore * 20);

  // ── Query volume (0-20): log-scaled, 20 queries = full marks ─────────
  const volumeRatio = n === 0 ? 0 : Math.log(n + 1) / Math.log(21); // log(21) ≈ 3.04
  const query_volume = Math.round(Math.min(volumeRatio, 1) * 20);

  // ── Temporal stability (0-10): penalise near-duplicate queries ────────
  const texts = queries.map(q => q.text.toLowerCase());
  let dupCount = 0;
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      if (wordOverlap(texts[i]!, texts[j]!) >= 0.80) dupCount++;
    }
  }
  const dupPenalty = Math.min(dupCount * 2, 10);
  const temporal_stability = Math.max(0, 10 - dupPenalty);

  const total = clamp(
    intent_coverage + entity_coverage + surface_coverage + query_volume + temporal_stability,
    0, 100
  );

  let confidence_band: CoverageConfidenceBand;
  if (total >= 95) confidence_band = 'high';
  else if (total >= 80) confidence_band = 'strong';
  else if (total >= 60) confidence_band = 'moderate';
  else if (total >= 40) confidence_band = 'weak';
  else confidence_band = 'unreliable';

  return {
    total,
    intent_coverage,
    entity_coverage,
    surface_coverage,
    query_volume,
    temporal_stability,
    confidence_band,
  };
}

// ─── 3. Signal Integrity Score (SIS) ──────────────────────────────────────

/**
 * Score a single evidence row.
 * @param ev  The QueryEvidence row.
 * @param brandTokens  Brand tokens for identity match.
 * @param queryText  The query that produced this evidence.
 */
export function scoreSignalIntegrity(
  ev: QueryEvidence,
  brandTokens: string[],
  queryText: string,
): SignalIntegrityScore {
  const snippet = ev.snippet ?? '';
  const query = queryText.toLowerCase();
  const snippetLower = snippet.toLowerCase();

  // ── Identity match (0-25) ─────────────────────────────────────────────
  let identity_raw = 0;
  if (ev.mentioned) {
    const exact = brandTokens.some(b => b && containsBrandAlias(snippet, b));
    if (exact) identity_raw = 100;
    else if (ev.match_confidence === 'high' || ev.match_confidence === 'partial') identity_raw = 60;
    else if (ev.match_confidence === 'ambiguous') identity_raw = 30;
    else if (ev.match_confidence === 'false_positive') identity_raw = 0;
    else identity_raw = 40; // mentioned but unclassified
  }
  const identity_match = Math.round(identity_raw * 0.25);

  // ── Context match (0-25) ──────────────────────────────────────────────
  const queryWords = new Set(query.split(/\s+/).filter(w => w.length > 3));
  const snippetWords = new Set(snippetLower.split(/\s+/));
  const overlap = [...queryWords].filter(w => snippetWords.has(w)).length;
  const contextRatio = queryWords.size === 0 ? 0 : overlap / queryWords.size;
  const context_match = Math.round(Math.min(contextRatio, 1) * 25);

  // ── Authority match (0-25) ────────────────────────────────────────────
  let authority_raw = 0;
  if (ev.mentioned && ev.results_inspected && ev.results_inspected > 0) {
    authority_raw += 40;
    if ((ev.citations_owned ?? 0) > 0) authority_raw += 30;
    if ((ev.citations_total ?? 0) > 0 && (ev.citations_owned ?? 0) > 0) authority_raw += 30;
    const compCount = ev.competitor_mentions_in_results ?? 0;
    const ownCount = ev.brand_mentions_in_results ?? 0;
    if (compCount > 0 && ownCount === 0) authority_raw = Math.round(authority_raw * 0.5);
  }
  const authority_match = Math.round(Math.min(authority_raw, 100) * 0.25);

  // ── Citation strength (0-25) ──────────────────────────────────────────
  const citation_strength_score = Math.round((ev.citation_strength ?? 0) * 25);

  const matchedBrand = brandTokens.find(b => b && containsBrandAlias(snippet, b)) ?? '';
  const sentiment = analyzeContextSentiment(buildContextWindow(snippet, matchedBrand));
  // Neutral is the normal register of a factual answer; only negative framing
  // is penalised. (A -10 neutral penalty kept plain, correct mentions below
  // the VALID bar.)
  let sentimentPenalty = 0;
  if (sentiment === 'negative') sentimentPenalty = 65;

  const total = clamp(
    identity_match + context_match + authority_match + citation_strength_score - sentimentPenalty,
    0,
    100,
  );

  // An exact, word-boundary brand match in the answer text, not negatively
  // framed, is a verified mention on its own. Model-only probes carry no SERP
  // authority or citation data, so the weighted total alone capped them near
  // 50 and reported "0 verified" beside Answer Presence's confirmed mentions.
  const exactVerifiedMention = identity_raw === 100 && sentiment !== 'negative';

  let classification: SignalClassification;
  if (total >= SIS_THRESHOLD_VALID || exactVerifiedMention) classification = 'VALID';
  else if (total >= SIS_THRESHOLD_AMBIGUOUS) classification = 'AMBIGUOUS';
  else classification = 'FALSE_POSITIVE';

  // ── Evidence state ────────────────────────────────────────────────────
  let evidence_state: EvidenceState = 'DISCOVERED';
  if (identity_raw >= 60) evidence_state = 'VALIDATED';
  if ((ev.citations_owned ?? 0) > 0) evidence_state = 'CITED';
  if (authority_match >= 18 && identity_raw === 100) evidence_state = 'AUTHORITY_CONFIRMED';

  return {
    total,
    identity_match,
    context_match,
    authority_match,
    citation_strength_score,
    classification,
    evidence_state,
  };
}

// ─── 4. Audit Confidence (composite) ──────────────────────────────────────

/**
 * Build the final composite confidence and human-readable conclusion.
 *
 * @param qqs  QQS per query (all queries, including rejected).
 * @param ccs  CCS for the full set.
 * @param validEvidence  All SIS scores including FALSE_POSITIVE — filtered internally.
 * @param mentionsFound  Number of queries where entity was mentioned.
 * @param totalQueries  Total queries tested.
 */
export function buildAuditConfidence(
  qqs: QueryQualityScore[],
  ccs: CoverageConfidenceScore,
  validEvidence: SignalIntegrityScore[],
  mentionsFound: number,
  totalQueries: number,
  /** Probes whose retrieval succeeded. 0 means nothing was measured. */
  measuredCount: number = totalQueries,
): AuditConfidence {
  const trusted = qqs.filter(q => q.verdict !== 'rejected');
  const rejected = qqs.filter(q => q.verdict === 'rejected');

  const qqs_average = trusted.length === 0
    ? 0
    : Math.round(trusted.reduce((s, q) => s + q.total, 0) / trusted.length);

  // Exclude false positives from the average — they're not real signal.
  const nonFP = validEvidence.filter(s => s.classification !== 'FALSE_POSITIVE');
  const sis_average = nonFP.length === 0
    ? (mentionsFound === 0 ? 50 : 40) // no valid signals: cautious default
    : Math.round(nonFP.reduce((s, s2) => s + s2.total, 0) / nonFP.length);

  const score = clamp(
    Math.round(qqs_average * 0.35 + ccs.total * 0.35 + sis_average * 0.30),
    0, 100
  );

  const competitorSurfaceRate = validEvidence.length === 0
    ? 0
    : validEvidence.reduce((sum, row) => {
      const totalSignals = row.citation_strength_score > 0 ? 1 : 0;
      return sum + (totalSignals === 0 ? 0 : ((row.authority_match ?? 0) > 0 ? 0 : 0));
    }, 0) / validEvidence.length;
  const competitorBaseline = {
    avgCompetitorSurfaceRate: Number(competitorSurfaceRate.toFixed(3)),
    brandRelativeVisibility: mentionsFound === 0 ? 0 : Number((score / Math.max(1, 100 - (competitorSurfaceRate * 100))).toFixed(3)),
  };

  // Build warnings
  const warnings: string[] = [];
  if (rejected.length > 0) {
    warnings.push(
      // These queries were still asked and counted; only the confidence average leaves them out.
      `${rejected.length} of ${totalQueries} ${rejected.length === 1 ? 'query scored' : 'queries scored'} as too broad or entity-ambiguous and ${rejected.length === 1 ? 'was' : 'were'} left out of the confidence average (all queries were still tested).`
    );
  }
  if (trusted.length < 4 && totalQueries >= 4) {
    warnings.push('Fewer than 4 qualified queries — results are indicative only.');
  }
  if (ccs.confidence_band === 'unreliable' || ccs.confidence_band === 'weak') {
    warnings.push(`Coverage confidence is ${ccs.confidence_band} — consider running a broader audit.`);
  }
  // Only rows that claimed a mention (identity_match > 0) and failed
  // verification are false positives. Answers that never named the brand
  // also score FALSE_POSITIVE (identity 0); counting them said "10 apparent
  // mentions were classified as false positive" for 10 plain non-mentions
  // (aivis.biz, 15 Dec 2026).
  const falsePositives = validEvidence.filter(s => s.classification === 'FALSE_POSITIVE' && (s.identity_match ?? 0) > 0).length;
  if (falsePositives > 0) {
    warnings.push(`${falsePositives} apparent ${falsePositives === 1 ? 'mention was' : 'mentions were'} classified as false positive and excluded from the count.`);
  }

  // Build human-readable conclusion
  const bandLabel = ccs.confidence_band === 'high' || ccs.confidence_band === 'strong'
    ? 'High confidence'
    : ccs.confidence_band === 'moderate'
      ? 'Moderate confidence'
      : 'Limited confidence';

  const qualifiedCount = trusted.length;
  let human_readable: string;
  if (measuredCount === 0 && totalQueries > 0) {
    // Every probe failed (provider outage or blocked host). Absence of
    // mentions is not evidence of absence here.
    warnings.push(`All ${totalQueries} AI answer probes failed; answer visibility was not measured.`);
    human_readable = 'Not measured: every AI answer probe failed for this run, so no visibility finding can be made.';
  } else if (mentionsFound === 0) {
    human_readable = `${bandLabel}: no meaningful AI answer visibility detected across ${qualifiedCount} qualified ${qualifiedCount === 1 ? 'query' : 'queries'}.`;
  } else {
    const validCount = validEvidence.filter(s => s.classification === 'VALID').length;
    const unverified = mentionsFound - validCount;
    human_readable = `${bandLabel}: ${validCount} of ${mentionsFound} ${mentionsFound === 1 ? 'mention' : 'mentions'} verified across ${qualifiedCount} qualified ${qualifiedCount === 1 ? 'query' : 'queries'}${unverified > 0 ? ` (${unverified} could not be confirmed by name match or citation)` : ''}.`;
  }

  return {
    score,
    qqs_average,
    ccs: ccs.total,
    sis_average,
    trusted_query_count: trusted.length,
    total_query_count: totalQueries,
    rejected_query_count: rejected.length,
    human_readable,
    warnings,
    competitorBaseline,
  };
}

// ─── 5. Convenience: score a full evidence set ────────────────────────────

export interface QTEResult {
  query_quality_scores: QueryQualityScore[];
  coverage_confidence: CoverageConfidenceScore;
  /** SIS per evidence row (index-aligned to evidenceRows). */
  signal_integrity_scores: SignalIntegrityScore[];
  audit_confidence: AuditConfidence;
}

/**
 * Score an entire audit in one call.
 *
 * @param queries       All generated queries with their intent labels.
 * @param evidenceRows  Full evidence array from answerPresenceService.
 * @param brandTokens   Canonical brand name + aliases (lowercase).
 * @param categoryTokens  Business category keywords (lowercase).
 */
export function scoreAudit(
  queries: Array<{ text: string; intent: string }>,
  evidenceRows: QueryEvidence[],
  brandTokens: string[],
  categoryTokens: string[],
): QTEResult {
  const queryTexts = queries.map(q => q.text);

  // 1. QQS per query
  const query_quality_scores = queries.map(q =>
    scoreQueryQuality(q.text, brandTokens, categoryTokens, queryTexts)
  );

  // 2. CCS over full set
  const coverage_confidence = scoreCoverageConfidence(queries, evidenceRows, brandTokens);

  // 3. SIS per evidence row
  const signal_integrity_scores = evidenceRows.map((ev, i) =>
    // Rows are not index-aligned with queries (several layers per query).
    scoreSignalIntegrity(ev, brandTokens, ev.query || queries[i]?.text || '')
  );

  // 4. Build composite confidence
  const mentionsFound = evidenceRows.filter(e => e.mentioned).length;
  // Pass ALL SIS scores — buildAuditConfidence counts false positives internally for the warning,
  // then filters them out when computing sis_average.
  const audit_confidence = buildAuditConfidence(
    query_quality_scores,
    coverage_confidence,
    signal_integrity_scores,
    mentionsFound,
    queries.length,
    evidenceRows.filter((e) => !e.qualification || e.qualification.retrievalSucceeded !== false).length,
  );

  return { query_quality_scores, coverage_confidence, signal_integrity_scores, audit_confidence };
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

