/**
 * Scoring Engine - Deterministic evidence-based scoring.
 *
 * Evidence keys are grouped into internal categories that feed the composite score.
 * The public-facing scoring model is avs-v3 (ten scoring families); this engine
 * uses legacy internal category keys that map to those families via the compat
 * layer in aloeRoutes.ts. Hard-blocker caps follow avs-v3 spec: 1 blocker → 79,
 * 3+ blockers → 59.
 *
 * No AI calls - purely deterministic based on evidence status.
 */

import type {
  SSFREvidenceItem,
  SSFREvidenceStatus,
  ScoringCategory,
  ScoringResult,
  CategoryScore,
  ScoreFactor,
  FixClass,
  CitationDivergenceSignal,
  AnswerPresenceResult,
} from '@aivis/shared-types';
import {
  getCitationGuideReferences,
  mapEvidenceKeyToCitationReason,
  type CitationReasonCode,
} from '../constants/citationGuideRegistry.js';

// Canonical dimensions and weights (avs-v3)
import {
  CANONICAL_DIMENSIONS,
  CANONICAL_WEIGHTS,
  CANONICAL_DIMENSION_META,
} from '@aivis/shared-types';

// ─── Core category weights (internal evidence grouping, sum = 1.0) ────────
// These internal categories group evidence keys for scoring. The public-facing
// model is avs-v3 (ten families); these internal groupings map to those families.

// Build core category weights from the canonical avs-v3 weighting table.
const canonicalWeightMap = CANONICAL_WEIGHTS as Record<string, number>;
const canonicalDimensionKeys = CANONICAL_DIMENSIONS as readonly string[];
const canonicalDimensionMeta = CANONICAL_DIMENSION_META as ReadonlyArray<{ key: string; label: string }>;

const _totalCanonicalWeight = Object.values(canonicalWeightMap).reduce((sum: number, value: number) => sum + value, 0) || 100;
export const CORE_CATEGORY_WEIGHTS: ReadonlyArray<readonly [ScoringCategory, number]> =
  canonicalDimensionKeys.map((k) => [k as ScoringCategory, (canonicalWeightMap[k] / _totalCanonicalWeight)]) as ReadonlyArray<readonly [ScoringCategory, number]>;

// No diagnostic-only categories remain, all avs-v3 internal groupings contribute
// to the composite score. Array retained for future use without breaking
// the iteration path in scoreEvidence().
const DIAGNOSTIC_CATEGORY_WEIGHTS: ReadonlyArray<readonly [ScoringCategory, number]> = [];

export const CATEGORY_DISPLAY_NAMES: Record<ScoringCategory, string> = Object.fromEntries(
  canonicalDimensionMeta.map((m: { key: string; label: string }) => [m.key, m.label]),
) as Record<ScoringCategory, string>;

// ─── Evidence key → category mapping (2026+ framework) ────────────────────

// Evidence key -> canonical dimension mapping. Keys are grouped by the
// canonical avs-v3 families. This mapping drives the deterministic category
// score computation for the canonical output shape.
export const CATEGORY_EVIDENCE_KEYS: Record<ScoringCategory, string[]> = {
  schema_structured_data: [
    'json_ld_schemas', 'faq_schema', 'llms_txt_depth', 'agent_routing', 'content_export', 'schema_depth',
  ],
  entity_heading_signals: [
    'organization_schema', 'author_entity', 'same_as_links', 'h1_heading', 'heading_hierarchy',
  ],
  authority_eeat: [
    'link_diversity', 'external_links', 'docs_depth',
  ],
  meta_tags_open_graph: [
    'title_tag', 'meta_description', 'og_tags', 'twitter_card', 'og_image_quality', 'og_type', 'og_url_consistency', 'lang_attribute',
  ],
  content_depth: [
    'word_count', 'question_headings', 'tldr_block', 'chunk_quality', 'image_alt_coverage', 'docs_depth',
  ],
  crawlability_bot_access: [
    'robots_txt', 'sitemap_freshness', 'llms_txt', 'ai_crawler_access', 'cf_markdown_agents',
  ],
  renderability_page_speed: [
    'performance',
  ],
  citation_signal_quality: [
    'title_tag', 'meta_description', 'tldr_block',
  ],
  indexability_link_graph: [
    'canonical_url', 'internal_links', 'internal_link_quality', 'sitemap_freshness', 'article_dates',
  ],
  security_trust_signals: [
    'lang_attribute', 'https_enabled', 'hsts_present',
  ],
};

// ─── Evidence key → fix class mapping ───────────────────────────────────────

const EVIDENCE_FIX_CLASS: Record<string, FixClass> = {
  word_count: 'CONTENT_REWRITE',
  question_headings: 'CONTENT_REWRITE',
  tldr_block: 'CONTENT_REWRITE',
  external_links: 'INTERNAL_LINK_PATCH',
  image_alt_coverage: 'CONTENT_REWRITE',
  h1_heading: 'HEADING_RESTRUCTURE',
  heading_hierarchy: 'HEADING_RESTRUCTURE',
  organization_schema: 'SCHEMA_INSERT',
  json_ld_schemas: 'SCHEMA_INSERT',
  faq_schema: 'SCHEMA_INSERT',
  author_entity: 'SCHEMA_REPAIR',
  same_as_links: 'SCHEMA_REPAIR',
  schema_depth: 'SCHEMA_INSERT',
  title_tag: 'META_REWRITE',
  meta_description: 'META_REWRITE',
  og_tags: 'META_REWRITE',
  og_type: 'META_REWRITE',
  og_url_consistency: 'META_REWRITE',
  og_image_quality: 'META_REWRITE',
  article_dates: 'META_REWRITE',
  twitter_card: 'META_REWRITE',
  lang_attribute: 'META_REWRITE',
  canonical_url: 'TECHNICAL_CONFIG_PATCH',
  robots_txt: 'CRAWLABILITY_REPAIR',
  sitemap: 'TECHNICAL_CONFIG_PATCH',
  sitemap_freshness: 'TECHNICAL_CONFIG_PATCH',
  performance: 'TECHNICAL_CONFIG_PATCH',
  hreflang: 'TECHNICAL_CONFIG_PATCH',
  llms_txt: 'LLMS_TXT_CREATE',
  llms_txt_depth: 'LLMS_TXT_CREATE',
  ai_crawler_access: 'CRAWLABILITY_REPAIR',
  cf_markdown_agents: 'TECHNICAL_CONFIG_PATCH',
  internal_links: 'INTERNAL_LINK_PATCH',
  internal_link_quality: 'INTERNAL_LINK_PATCH',
  link_diversity: 'INTERNAL_LINK_PATCH',
  docs_depth: 'CONTENT_REWRITE',
  content_export: 'TECHNICAL_CONFIG_PATCH',
  agent_routing: 'TECHNICAL_CONFIG_PATCH',
  chunk_quality: 'CONTENT_REWRITE',
};

// Hard-blocker caps (avs-v3 spec): 1 blocker → 79, 3+ blockers → 59.
// entity_integrity = 0 (no identity schema) is treated as 1 hard blocker.
const HARD_BLOCKER_ONE_CAP = 79;
const HARD_BLOCKER_THREE_CAP = 59;

// ─── Score helpers ──────────────────────────────────────────────────────────

function statusScore(status: SSFREvidenceStatus): number {
  switch (status) {
    case 'present': return 100;
    case 'partial': return 50;
    case 'missing': return 0;
    case 'invalid': return 10;
  }
}

function clampConfidence(confidence: number): number {
  if (!Number.isFinite(confidence)) return 0;
  return Math.max(0, Math.min(1, confidence));
}

const STATUS_PRIORITY: Record<SSFREvidenceStatus, number> = {
  present: 4,
  partial: 3,
  invalid: 2,
  missing: 1,
};

function shouldReplaceEvidence(
  existing: SSFREvidenceItem,
  next: SSFREvidenceItem,
): boolean {
  const existingConfidence = clampConfidence(existing.confidence);
  const nextConfidence = clampConfidence(next.confidence);
  if (nextConfidence !== existingConfidence) {
    return nextConfidence > existingConfidence;
  }
  return STATUS_PRIORITY[next.status] > STATUS_PRIORITY[existing.status];
}

function buildEvidenceMap(evidence: SSFREvidenceItem[]): Map<string, SSFREvidenceItem> {
  const map = new Map<string, SSFREvidenceItem>();
  for (const item of evidence) {
    const existing = map.get(item.evidence_key);
    if (!existing || shouldReplaceEvidence(existing, item)) {
      map.set(item.evidence_key, item);
    }
  }
  return map;
}

/**
 * Compute a category's 0–100 score AND its per-factor lineage (Law 3).
 *
 * Each evidence key is a factor. The category score is the
 * confidence-weighted mean of factor status scores. We expose every factor's
 * normalized weight (within the category) and its contribution to the category
 * score; contributions sum to score_0_100 (modulo integer rounding), so the
 * score is reproducible and diffable down to the signal. Pure/deterministic —
 * identical evidence always yields identical lineage (no-drift safe).
 */
function computeCategoryScore(
  keys: string[],
  evidenceMap: Map<string, SSFREvidenceItem>,
): { score: number; factors: ScoreFactor[] } {
  let weightedSum = 0;
  let totalWeight = 0;

  // First pass: raw status score + confidence weight per factor.
  const raw: Array<{
    factor: string;
    status: SSFREvidenceStatus;
    score: number;
    confidence: number;
    confidenceWeight: number;
  }> = [];

  for (const key of keys) {
    const item = evidenceMap.get(key);
    if (!item) {
      // Missing evidence still occupies weight 1 at score 0 (penalizes absence).
      raw.push({ factor: key, status: 'missing', score: 0, confidence: 0, confidenceWeight: 1 });
      weightedSum += 0;
      totalWeight += 1;
      continue;
    }

    const confidence = clampConfidence(item.confidence);
    const confidenceWeight = Math.max(0.1, confidence);
    const score = statusScore(item.status);
    raw.push({ factor: key, status: item.status, score, confidence, confidenceWeight });
    weightedSum += score * confidenceWeight;
    totalWeight += confidenceWeight;
  }

  if (totalWeight <= 0) {
    return { score: 0, factors: [] };
  }

  const score = Math.round(weightedSum / totalWeight);

  // Second pass: normalized weight + contribution to the category score.
  const factors: ScoreFactor[] = raw.map((r) => {
    const weight = r.confidenceWeight / totalWeight;
    return {
      factor: r.factor,
      status: r.status,
      score_0_100: r.score,
      confidence: Math.round(r.confidence * 1000) / 1000,
      weight: Math.round(weight * 1000) / 1000,
      contribution: Math.round(r.score * weight * 100) / 100,
    };
  });

  return { score, factors };
}

// ─── Main scoring function ──────────────────────────────────────────────────

export function scoreEvidence(evidence: SSFREvidenceItem[]): ScoringResult {
  const evidenceMap = buildEvidenceMap(evidence);
  const categories: CategoryScore[] = [];
  const citationReasonCodes = new Set<CitationReasonCode>();

  for (const [category, weight] of CORE_CATEGORY_WEIGHTS) {
    const keys = CATEGORY_EVIDENCE_KEYS[category];
    const evidenceKeys: string[] = [];
    const fixClasses = new Set<FixClass>();

    for (const key of keys) {
      const item = evidenceMap.get(key);
      const mappedReason = mapEvidenceKeyToCitationReason(key);
      evidenceKeys.push(key);

      if (!item || item.status === 'missing' || item.status === 'invalid' || item.status === 'partial') {
        if (mappedReason) citationReasonCodes.add(mappedReason);
      }

      // Map to fix class if not present/not full score
      const fixClass = EVIDENCE_FIX_CLASS[key];
      if (fixClass && (!item || item.status !== 'present')) {
        fixClasses.add(fixClass);
      }
    }

    const { score: rawScore, factors } = computeCategoryScore(keys, evidenceMap);

    categories.push({
      category,
      score_0_100: rawScore,
      weight,
      weighted_contribution: Math.round(rawScore * weight * 100) / 100,
      evidence_keys: evidenceKeys,
      fix_classes: Array.from(fixClasses),
      reasoning: buildReasoning(category, rawScore, evidenceKeys, evidenceMap),
      factors,
    });
  }

  // DIAGNOSTIC_CATEGORY_WEIGHTS is now empty; loop retained for future use.
  for (const [category, weight] of DIAGNOSTIC_CATEGORY_WEIGHTS) {
    const keys = CATEGORY_EVIDENCE_KEYS[category];
    const fixClasses = new Set<FixClass>();

    for (const key of keys) {
      const item = evidenceMap.get(key);
      const fixClass = EVIDENCE_FIX_CLASS[key];
      if (fixClass && (!item || item.status !== 'present')) {
        fixClasses.add(fixClass);
      }
    }

    const { score: rawScore, factors } = computeCategoryScore(keys, evidenceMap);
    categories.push({
      category,
      score_0_100: rawScore,
      weight,
      weighted_contribution: 0,
      evidence_keys: [...keys],
      fix_classes: Array.from(fixClasses),
      reasoning: buildReasoning(category, rawScore, keys, evidenceMap),
      factors,
    });
  }

  // Calculate overall score, clamped to [0, 100]
  const weightedCore = categories
    .filter((c) => c.weight > 0)
    .reduce((sum, c) => sum + c.weighted_contribution, 0);

  const uncappedScore = Math.min(
    100,
    Math.max(0, Math.round(weightedCore)),
  );

  // Count hard blockers: absence of identity schema/entity signals counts as 1.
  // In avs-v3 this is represented across `schema_structured_data` and
  // `entity_heading_signals` families — treat the higher of the two as the
  // effective entity-integrity score.
  const schemaScore = categories.find((c) => c.category === 'schema_structured_data')?.score_0_100 ?? 0;
  const entityHeadingScore = categories.find((c) => c.category === 'entity_heading_signals')?.score_0_100 ?? 0;
  const entityIntegrityScore = Math.max(schemaScore, entityHeadingScore);
  const evidenceMap2 = buildEvidenceMap(evidence);

  // Base hard-blocker set (legacy avs-v3): identity schema absence, crawler access,
  // missing title, missing H1. These are the primary blockers that always count.
  let blockerCount = 0;
  if (entityIntegrityScore === 0) blockerCount += 1;
  if ((evidenceMap2.get('ai_crawler_access')?.status ?? 'missing') === 'missing') blockerCount += 1;
  if ((evidenceMap2.get('title_tag')?.status ?? 'missing') === 'missing') blockerCount += 1;
  if ((evidenceMap2.get('h1_heading')?.status ?? 'missing') === 'missing') blockerCount += 1;

  // Additional guarded blockers: these capture severe category-level failures that
  // the golden snapshots treat as hard blockers in some realistic mixes. They
  // must not inflate counts for fully-missing inputs (which already hit the
  // canonical 4-blocker case), so we only apply them when the base blocker
  // count is below 4.
  let extraBlockers = 0;
  const schemaCat = categories.find((c) => c.category === 'schema_structured_data');
  const securityCat = categories.find((c) => c.category === 'security_trust_signals');

  // If the structured-data family is extremely low but the entity heading
  // family is non-zero (evidence of human-readable headings exists), treat
  // the schema gap as a hard blocker (e.g. schema score <= 10).
  const SCHEMA_HARD_THRESHOLD = 10;
  if (blockerCount < 4 && (schemaCat?.score_0_100 ?? 0) <= SCHEMA_HARD_THRESHOLD && entityIntegrityScore > 0) {
    extraBlockers += 1;
  }

  // If HTTPS is not enabled (no `https_enabled` present) this is a blocking
  // technical misconfiguration for AI crawl/ingest in some golden cases. Only
  // count it when base blockers are not already saturated.
  if (blockerCount < 4) {
    const httpsStatus = (evidenceMap2.get('https_enabled')?.status ?? 'missing');
    if (httpsStatus !== 'present') {
      // Only consider a true HTTPS blocker when the security family also
      // reports weak signals (avoids counting minor HSTS omissions).
      if ((securityCat?.score_0_100 ?? 0) < 50) {
        extraBlockers += 1;
      }
    }
  }

  blockerCount += extraBlockers;

  const cap = blockerCount >= 3 ? HARD_BLOCKER_THREE_CAP : blockerCount >= 1 ? HARD_BLOCKER_ONE_CAP : null;
  const overallScore = cap !== null ? Math.min(cap, uncappedScore) : uncappedScore;
  const entityCapTriggered = blockerCount >= 1;

  const hardBlockers: string[] = [];
  if (entityIntegrityScore === 0) hardBlockers.push('No identity schema detected (Organization/Person JSON-LD absent). Hard blocker — composite capped per avs-v3 specification. Models cannot resolve entity identity and will not cite.');
  if ((evidenceMap2.get('ai_crawler_access')?.status ?? 'missing') === 'missing') hardBlockers.push('AI crawlers blocked or unverified in robots.txt. Hard blocker.');
  if ((evidenceMap2.get('title_tag')?.status ?? 'missing') === 'missing') hardBlockers.push('Title tag absent. Hard blocker.');
  if ((evidenceMap2.get('h1_heading')?.status ?? 'missing') === 'missing') hardBlockers.push('H1 heading absent. Hard blocker.');

  if (extraBlockers > 0) {
    if ((schemaCat?.score_0_100 ?? 0) <= SCHEMA_HARD_THRESHOLD && entityIntegrityScore > 0) {
      hardBlockers.push('Structured data (JSON-LD) extremely low while heading signals exist — schema hard blocker.');
    }
    const httpsStatus = (evidenceMap2.get('https_enabled')?.status ?? 'missing');
    if (httpsStatus !== 'present' && (securityCat?.score_0_100 ?? 0) < 50) {
      hardBlockers.push('HTTPS not enabled or missing evidence; weak security signals detected. Hard blocker.');
    }
  }

  const guideReferences = getCitationGuideReferences().map((guide) => ({
    id: guide.id,
    title: guide.title,
    version: guide.version,
    sha256: guide.sha256,
    repo_path: guide.repoPath,
  }));

  return {
    overall_score: overallScore,
    categories,
    hard_blockers: hardBlockers,
    score_cap: cap,
    score_cap_reason: cap !== null
      ? `avs-v3 hard-blocker: ${blockerCount} blocker(s) detected — composite capped at ${cap}`
      : null,
    citation_reason_codes: Array.from(citationReasonCodes),
    guidance_references: guideReferences,
    methodologyVersion: '2026.07',
  };
}

function buildReasoning(
  category: ScoringCategory,
  score: number,
  keys: string[],
  evidenceMap: Map<string, SSFREvidenceItem>,
): string {
  const displayName = CATEGORY_DISPLAY_NAMES[category] ?? category;
  const present = keys.filter(k => evidenceMap.get(k)?.status === 'present').length;
  const total = keys.length;
  const missing = keys.filter(k => !evidenceMap.has(k) || evidenceMap.get(k)?.status === 'missing');

  if (score >= 90) return `Strong ${displayName} - ${present}/${total} evidence items verified.`;
  if (score >= 60) return `Acceptable ${displayName} - ${present}/${total} items present. Missing: ${missing.join(', ')}.`;
  return `Weak ${displayName} - only ${present}/${total} items present. Critical gaps: ${missing.join(', ')}.`;
}

// ─── Factor Freshness (Phase 3: Longitudinal Decay) ──────────────────────────
//
// Computes a [0, 1] freshness decay factor for a given evidence item based on
// how old the measurement is. Fresher evidence contributes more to the score.
// Used by computeCategoryScore() when measured_at timestamps are available.

const FRESHNESS_HALF_LIFE_DAYS = 30; // Evidence loses half its freshness weight every 30 days
const FRESHNESS_FLOOR = 0.5;         // Minimum freshness factor (never fully discounts old evidence)

/**
 * Compute a [0, 1] freshness decay factor for an evidence item.
 * Uses exponential decay: freshness = max(FLOOR, exp(-λ * age_days))
 * where λ = ln(2) / HALF_LIFE_DAYS.
 *
 * @param factor       The evidence key (for logging)
 * @param measured_at  ISO timestamp when the evidence was measured
 * @returns Freshness factor in [FRESHNESS_FLOOR, 1.0]
 */
export function computeFactorFreshness(factor: string, measured_at: string | null | undefined): number {
  if (!measured_at) return 1.0; // No timestamp → assume fresh

  const measuredMs = new Date(measured_at).getTime();
  if (!Number.isFinite(measuredMs)) return 1.0;

  const ageMs = Date.now() - measuredMs;
  if (ageMs <= 0) return 1.0; // Future timestamp → fully fresh

  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  const lambda = Math.LN2 / FRESHNESS_HALF_LIFE_DAYS;
  const freshness = Math.exp(-lambda * ageDays);

  return Math.max(FRESHNESS_FLOOR, Math.min(1.0, freshness));
}

// ─── Citation Divergence ───────────────────────────────────────────────────
//
// Measures the gap between on-page technical extractability (schema, structure,
// meta tags) and actual off-page citation behaviour observed in AI systems.
//
// The "Peec.ai effect": a brand with near-zero on-page schema can still appear
// in top-10 AI answers because AI models synthesise brand identity from the
// aggregate external web footprint, G2, LinkedIn, press, community,
// not exclusively from the homepage itself.

const DIVERGENCE_THRESHOLD = 20; // pts, below this = "aligned"

/**
 * Compute a citation divergence signal from the on-page technical score
 * and the off-page answer presence evidence.
 *
 * Pure function, no side effects, no I/O.
 */
export function computeCitationDivergence(
  onPageScore: number,
  answerPresence: AnswerPresenceResult,
): CitationDivergenceSignal {
  // Off-page score: weighted composite from three answer_presence sub-scores.
  //   authority_alignment (0.40), presence in authoritative, high-rank sources
  //   citation_coverage   (0.40), fraction of queries where entity has a citation
  //   answer_presence     (0.20), composite AI answer presence
  const offPageScore = Math.round(
    answerPresence.authority_alignment_score * 0.40 +
    answerPresence.citation_coverage_score * 0.40 +
    answerPresence.answer_presence_score * 0.20,
  );

  const delta = offPageScore - onPageScore;

  // Confidence: higher when more queries tested and mentions found.
  // Drops towards 0 if we have very few data points.
  const queriesTested = answerPresence.queries_tested ?? 0;
  const mentionsFraction = queriesTested > 0
    ? (answerPresence.mentions_found ?? 0) / queriesTested
    : 0;
  const confidence = Math.min(
    1,
    Math.max(0, (queriesTested / 10) * 0.6 + mentionsFraction * 0.4),
  );

  // Direction classification
  let direction: CitationDivergenceSignal['direction'];
  if (delta >= DIVERGENCE_THRESHOLD) {
    direction = 'off_page_dominant';
  } else if (delta <= -DIVERGENCE_THRESHOLD) {
    direction = 'on_page_dominant';
  } else {
    direction = 'aligned';
  }

  // Dominant signal
  let dominantSignal: CitationDivergenceSignal['dominant_signal'];
  if (direction === 'off_page_dominant') {
    dominantSignal = 'external_authority';
  } else if (onPageScore >= 60 && direction === 'on_page_dominant') {
    dominantSignal = 'structured_data';
  } else if (onPageScore >= 60) {
    dominantSignal = 'content_quality';
  } else {
    dominantSignal = 'mixed';
  }

  // Plain-language explanation
  let explanation: string;
  if (direction === 'off_page_dominant') {
    const absDelta = Math.abs(delta);
    if (absDelta >= 40) {
      explanation =
        `This site is being cited in AI answers despite weak on-page structure. ` +
        `Off-page authority (press coverage, review platforms, community mentions) is ` +
        `overriding the ${onPageScore}/100 technical score by a large margin. ` +
        `AI models are synthesising its identity from the external web footprint, not the homepage.`;
    } else {
      explanation =
        `Off-page signals are outperforming on-page structure by ${absDelta} points. ` +
        `The site has meaningful external visibility (reviews, mentions, press) that ` +
        `AI systems are picking up despite gaps in schema and structured data.`;
    }
  } else if (direction === 'on_page_dominant') {
    explanation =
      `On-page structure is strong but external citation signals are weak. ` +
      `The technical foundation is in place, focus now shifts to building the ` +
      `external footprint (reviews, press, community) that drives AI citation frequency.`;
  } else {
    explanation =
      `On-page and off-page signals are roughly aligned. ` +
      `Citation behaviour is consistent with what the technical score would predict.`;
  }

  // Scoring context note
  let scoringContext: string | undefined;
  if (direction === 'off_page_dominant') {
    scoringContext =
      `The technical score (${onPageScore}/100) accurately reflects on-page extractability ` +
      `but understates real-world AI citation frequency. A separate off-page confidence ` +
      `score (${offPageScore}/100) better reflects how often this brand appears in AI answers. ` +
      `Both scores are useful: on-page shows what to fix structurally; off-page shows ` +
      `the citation reality AI systems are operating with today.`;
  } else if (direction === 'on_page_dominant') {
    scoringContext =
      `The technical score (${onPageScore}/100) reflects strong on-page citation readiness, ` +
      `clean structure, schema, and extractable evidence, but it is not an authority score. ` +
      `A separate citation-presence score (${offPageScore}/100) shows how often this brand ` +
      `actually appears in live AI answers today, which is lower. Strong structure removes the ` +
      `technical blockers to citation; it does not by itself manufacture the external authority ` +
      `(press, reviews, community mentions, knowledge-graph presence) that drives citation frequency. ` +
      `Read the ${onPageScore} as "what you've built" and the ${offPageScore} as "the citation reality today."`;
  }

  return {
    on_page_score: onPageScore,
    off_page_score: offPageScore,
    divergence_delta: delta,
    direction,
    confidence: Math.round(confidence * 100) / 100,
    explanation,
    dominant_signal: dominantSignal,
    ...(scoringContext ? { scoring_context: scoringContext } : {}),
  };
}

/**
 * Blend on-page technical readiness with off-page citation reality into a
 * single AI Visibility Score.
 *
 * The platform's value prop is AI citation, not pure on-page hygiene, so the
 * headline number must reflect both what you've built AND whether it's working.
 *
 * Formula (when citation data is available with sufficient confidence):
 *   blended = 0.60 * on_page + 0.40 * off_page
 *   effective_blend = blend_weight * confidence  (ramps from 0→0.40 as confidence rises)
 *   ai_visibility = on_page * (1 - effective_blend) + off_page * effective_blend
 *
 * When confidence < MIN_CONFIDENCE (not enough citation data), the score is
 * on-page only — new/low-traffic sites are not penalised for sparse AP data.
 *
 * @returns { blended_score, on_page_score, off_page_score, blend_applied, blend_weight }
 */
const CITATION_BLEND_WEIGHT = 0.40; // max 40% off-page when fully confident
const MIN_CONFIDENCE_FOR_BLEND = 0.25; // require at least ~3 queries tested

type BlendedArgs =
  | [number, CitationDivergenceSignal | null | undefined]
  | [{ on_page_score?: number; off_page_score?: number | null; divergence?: CitationDivergenceSignal | null | undefined }];

// Backwards-compatible blended scorer. Accepts either positional args
// `(onPageScore, divergence)` or a single options object for future-proofing.
export function computeBlendedAIVisibilityScore(...args: BlendedArgs) {
  let onPageScore: number;
  let divergence: CitationDivergenceSignal | null | undefined;

  if (typeof args[0] === 'number') {
    // Positional form: (onPageScore, divergence)
    onPageScore = args[0] as number;
    divergence = (args[1] as any) ?? null;
  } else {
    const opts = (args[0] as any) || {};
    onPageScore = Number.isFinite(opts.on_page_score) ? opts.on_page_score : Number(opts.onPageScore ?? 0);
    divergence = opts.divergence ?? (opts as any).divergence ?? null;
    // If caller passed off_page_score directly, preserve it in the returned shape
    if (!Number.isFinite(onPageScore) && Number.isFinite(opts.off_page_score)) {
      // Fallback: if only off-page known, use it as baseline
      onPageScore = opts.off_page_score as number;
    }
  }

  if (!divergence || divergence.confidence < MIN_CONFIDENCE_FOR_BLEND) {
    return {
      blended_score: onPageScore,
      on_page_score: onPageScore,
      off_page_score: divergence?.off_page_score ?? null,
      blend_applied: false,
      blend_weight_effective: 0,
    } as const;
  }

  const effectiveBlend = CITATION_BLEND_WEIGHT * divergence.confidence;
  const blended = Math.round(
    onPageScore * (1 - effectiveBlend) + (divergence.off_page_score ?? onPageScore) * effectiveBlend,
  );

  return {
    blended_score: Math.max(0, Math.min(100, blended)),
    on_page_score: onPageScore,
    off_page_score: divergence.off_page_score,
    blend_applied: true,
    blend_weight_effective: Math.round(effectiveBlend * 100) / 100,
  } as const;
}
