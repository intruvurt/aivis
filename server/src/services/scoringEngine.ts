/**
 * Scoring Engine - Deterministic evidence-based scoring.
 *
 * Core composite follows the canonical seven-dimension framework
 * aligned with published UI/FAQ and masterSystemProfile weights:
 * Schema & Structured Data (20%), Content Depth (18%), Technical Trust (15%),
 * Meta Tags & Open Graph (15%), AI Readability (12%), Heading Structure (10%),
 * Security & Trust (10%).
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
} from '../../../shared/types.js';
import {
  getCitationGuideReferences,
  mapEvidenceKeyToCitationReason,
  type CitationReasonCode,
} from '../constants/citationGuideRegistry.js';

// ─── Core category weights (canonical 7-dimension, sum = 1.0) ─────────────
// Aligned with UI/FAQ, HelpCenter, and masterSystemProfile.ts.
// security_trust is now a scored composite dimension, not diagnostic-only.

export const CORE_CATEGORY_WEIGHTS: ReadonlyArray<readonly [ScoringCategory, number]> = [
  ['schema_structured_data', 0.20],
  ['content_depth', 0.18],
  ['technical_seo', 0.15],
  ['meta_tags_og', 0.15],
  ['ai_readability', 0.12],
  ['heading_structure', 0.10],
  ['security_trust', 0.10],
];

// No diagnostic-only categories remain, all seven dimensions contribute
// to the composite score. Array retained for future use without breaking
// the iteration path in scoreEvidence().
const DIAGNOSTIC_CATEGORY_WEIGHTS: ReadonlyArray<readonly [ScoringCategory, number]> = [];

export const CATEGORY_DISPLAY_NAMES: Record<ScoringCategory, string> = {
  schema_structured_data: 'Schema & Structured Data',
  content_depth: 'Content Depth',
  technical_seo: 'Technical Trust',
  meta_tags_og: 'Meta Tags & Open Graph',
  ai_readability: 'AI Readability',
  heading_structure: 'Heading Structure',
  security_trust: 'Security & Trust',
};

// ─── Evidence key → category mapping ────────────────────────────────────────

export const CATEGORY_EVIDENCE_KEYS: Record<ScoringCategory, string[]> = {
  content_depth: [
    'word_count', 'question_headings', 'tldr_block',
    'external_links', 'image_alt_coverage',
  ],
  heading_structure: [
    'h1_heading', 'heading_hierarchy',
  ],
  schema_structured_data: [
    'organization_schema', 'json_ld_schemas', 'faq_schema',
    'author_entity', 'same_as_links', 'schema_depth',
  ],
  // og_type, og_url_consistency, og_image_quality added per OGP spec wiring:
  // type declaration (unset = misclassified as generic website), og:url vs
  // canonical identity agreement, and structured image props (alt/dimensions).
  // article_dates is deliberately NOT mapped: it is a type-specific ledger
  // diagnostic — mapping it would zero-penalize every non-article page
  // (absent keys score 0 at weight 1).
  meta_tags_og: [
    'title_tag', 'meta_description', 'og_tags',
    'twitter_card', 'lang_attribute',
    'og_type', 'og_url_consistency', 'og_image_quality',
  ],
  // hreflang removed, irrelevant for English-only sites and creates systematic
  // score depression for monolingual publishers. internal_links replaces it:
  // site-wide internal linking structure is a universal technical quality signal.
  technical_seo: [
    'robots_txt', 'sitemap', 'canonical_url', 'performance', 'internal_links',
  ],
  // faq_schema added as third key: FAQPage markup creates machine-readable Q&A
  // pairs that AI models extract directly for citation. Its presence is the
  // single strongest individual AI-readability signal beyond crawler access.
  ai_readability: [
    'llms_txt', 'ai_crawler_access', 'faq_schema', 'cf_markdown_agents',
  ],
  // Decoupled from schema_structured_data: same_as_links and author_entity
  // already contribute to the schema category. Reusing them here was creating
  // a double-penalty for the same missing element across two dimensions.
  // Link profile signals are the correct trust proxy, they measure external
  // credibility through the diversity and balance of the site's link graph.
  security_trust: [
    'link_diversity', 'external_links', 'internal_links',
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
  performance: 'TECHNICAL_CONFIG_PATCH',
  hreflang: 'TECHNICAL_CONFIG_PATCH',
  llms_txt: 'LLMS_TXT_CREATE',
  ai_crawler_access: 'CRAWLABILITY_REPAIR',
  cf_markdown_agents: 'TECHNICAL_CONFIG_PATCH',
  internal_links: 'INTERNAL_LINK_PATCH',
  link_diversity: 'INTERNAL_LINK_PATCH',
};

const WHITEPAPER_SCHEMA_ZERO_CAP = 52;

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

  const schemaScore = categories.find((c) => c.category === 'schema_structured_data')?.score_0_100 ?? 0;
  const schemaCapTriggered = schemaScore === 0;
  const overallScore = schemaCapTriggered
    ? Math.min(WHITEPAPER_SCHEMA_ZERO_CAP, uncappedScore)
    : uncappedScore;

  const hardBlockers = schemaCapTriggered
    ? ['Schema & Structured Data is 0 - composite score capped at 52 per white-paper specification.']
    : [];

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
    score_cap: schemaCapTriggered ? WHITEPAPER_SCHEMA_ZERO_CAP : null,
    score_cap_reason: schemaCapTriggered
      ? 'Schema & Structured Data hard-blocker: composite capped at 52'
      : null,
    citation_reason_codes: Array.from(citationReasonCodes),
    guidance_references: guideReferences,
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
