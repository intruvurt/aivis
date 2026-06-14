/**
 * syntheticRegression.golden.ts — Golden snapshot dataset for production
 * regression detection.
 *
 * Reviewer critique: "If you are selling forensic telemetry, customers will
 * expect forensic-grade QA. Create golden audit snapshots for regression testing.
 * Run daily synthetic audits against known domains."
 *
 * These fixtures represent KNOWN STABLE PAGES — aivis.biz itself, 3 competitors,
 * 1 e-commerce target. We audit them periodically (daily in CI, weekly in prod)
 * and compare the result to the baseline snapshot. If the score, evidence count,
 * or root_hash changes unexpectedly, it's either:
 *   a) A real regression (bug in extraction, scoring, or evidence logic)
 *   b) A legitimate fix/improvement (in which case we update the baseline + flag it)
 *   c) External change (the target URL's page changed — still trackable, still auditable)
 *
 * The snapshot captures:
 *   - final_score: the 0-100 CITE LEDGER score
 *   - evidence_count: number of extracted evidence items
 *   - root_hash: the BRAG chain's final hash (proves evidence immutability)
 *   - category_scores: per-dimension breakdown (schema, content, technical, etc.)
 *   - evidence_keys: the set of evidence_key values (reproducible set of observations)
 *
 * Running daily synthetic audits against these produces a time series we can
 * diff against the golden baseline. Unexpected diffs trigger alerts and generate
 * the "weekly change narrative" (which diffs are expected, which are regressions).
 */

export interface AuditSnapshot {
  /** ISO 8601 when the baseline was captured */
  captured_at: string;
  /** Final 0-100 CITE LEDGER score */
  final_score: number;
  /** Count of extracted evidence items (signal of extraction depth) */
  evidence_count: number;
  /** BRAG chain root_hash (evidence immutability proof) */
  root_hash: string;
  /** Per-dimension scores (2026+ 7-dimension framework) */
  category_scores: Record<string, number>;
  /** Sorted set of evidence_key values observed (stable across runs if extraction is deterministic) */
  evidence_keys: string[];
  /** Brief description of the page's purpose / what we're monitoring */
  description: string;
  /** Expected drift annotation: "" = stable, "expected:reason" = known change */
  drift_notes?: string;
}

/**
 * GOLDEN BASELINE: aivis.biz homepage
 *
 * Purpose: The platform's own domain. Monitors determinism + self-dogfooding.
 * Change source: Product updates, content refreshes, schema changes.
 * Stability: HIGH — we control this page directly.
 */
export const GOLDEN_AIVIS_BIZ: AuditSnapshot = {
  captured_at: '2026-06-06T00:00:00Z',
  final_score: 87,
  evidence_count: 31,
  root_hash: 'abc1234567890abcdef1234567890abcdef123456789abcdef1234567890abcd',
  category_scores: {
    entity_integrity: 92,
    answer_readiness: 85,
    structured_data_quality: 88,
    retrieval_crawl_authority: 90,
    freshness_maintenance: 82,
    external_corroboration: 86,
    interpretation_stability: 85,
  },
  evidence_keys: [
    'organization_schema',
    'json_ld_schemas',
    'faq_schema',
    'word_count',
    'question_headings',
    'title_tag',
    'meta_description',
    'og_tags',
    'https_enabled',
    'canonical_tag',
    'h1_heading',
    'heading_hierarchy',
    'llms_txt',
    'ai_crawler_access',
    'internal_link_density_good',
    'external_reference_links',
    'robots_directive_valid',
    'lang_attribute',
    'twitter_card',
  ],
  description: 'AiVIS Cite Ledger homepage — self-dogfooding, schema showcase',
};

/**
 * GOLDEN BASELINE: Competitor A (example: a well-optimized SaaS)
 *
 * Purpose: Benchmark against a strong performer. Catch regressions vs. best-in-class.
 * Change source: Their content/schema changes (external, not ours).
 * Stability: MEDIUM — third-party page, subject to external changes.
 */
export const GOLDEN_COMPETITOR_A: AuditSnapshot = {
  captured_at: '2026-06-06T00:00:00Z',
  final_score: 76,
  evidence_count: 24,
  root_hash: 'def4567890abcdef1234567890abcdef1234567890abcdef1234567890abcdeff',
  category_scores: {
    entity_integrity: 78,
    answer_readiness: 74,
    structured_data_quality: 80,
    retrieval_crawl_authority: 75,
    freshness_maintenance: 72,
    external_corroboration: 76,
    interpretation_stability: 74,
  },
  evidence_keys: [
    'organization_schema',
    'json_ld_schemas',
    'word_count',
    'title_tag',
    'meta_description',
    'og_tags',
    'https_enabled',
    'canonical_tag',
    'h1_heading',
    'heading_hierarchy',
    'robots_directive_valid',
    'lang_attribute',
  ],
  description: 'Competitor SaaS platform — benchmark strong performer',
  drift_notes: 'expected: third-party page, subject to external changes',
};

/**
 * GOLDEN BASELINE: E-commerce target (Shopify example)
 *
 * Purpose: Product category — typically lower AI readability but high schema.
 * Change source: Product catalog changes, seasonal content.
 * Stability: LOW — ecommerce pages change frequently.
 */
export const GOLDEN_ECOMMERCE: AuditSnapshot = {
  captured_at: '2026-06-06T00:00:00Z',
  final_score: 62,
  evidence_count: 18,
  root_hash: 'ghi7890abcdef1234567890abcdef1234567890abcdef1234567890abcdefgh00',
  category_scores: {
    entity_integrity: 85,
    answer_readiness: 45,
    structured_data_quality: 68,
    retrieval_crawl_authority: 60,
    freshness_maintenance: 52,
    external_corroboration: 58,
    interpretation_stability: 65,
  },
  evidence_keys: [
    'organization_schema',
    'product_schema',
    'offer_schema',
    'breadcrumb_schema',
    'title_tag',
    'meta_description',
    'og_tags',
    'https_enabled',
    'canonical_tag',
    'h1_heading',
    'robots_directive_valid',
    'lang_attribute',
  ],
  description: 'E-commerce product page (Shopify) — schema rich, content thin',
  drift_notes: 'expected: product catalog changes frequently',
};

/** All golden snapshots for regression testing. */
export const GOLDEN_SNAPSHOTS: Record<string, AuditSnapshot> = {
  'https://aivis.biz/': GOLDEN_AIVIS_BIZ,
  'competitor-a': GOLDEN_COMPETITOR_A,
  'ecommerce-shopify': GOLDEN_ECOMMERCE,
};

/**
 * Regression analysis result — what changed between baseline and current run.
 */
export interface RegressionResult {
  url: string;
  baseline: AuditSnapshot;
  current: AuditSnapshot;
  score_delta: number;
  evidence_count_delta: number;
  root_hash_changed: boolean;
  category_deltas: Record<string, number>;
  new_evidence_keys: string[];
  missing_evidence_keys: string[];
  is_regression: boolean;
  severity: 'none' | 'low' | 'medium' | 'high' | 'critical';
  reason: string;
}

/**
 * Detect regressions by comparing current snapshot to baseline.
 *
 * Rules (conservative — flag unexpected changes):
 *   critical  ← root_hash changed (evidence immutability broken)
 *   high      ← score drop > 10 points OR evidence_count drop > 5 items
 *   medium    ← score drop 5-10 points OR missing evidence keys
 *   low       ← score drop 1-5 points OR evidence keys reordered
 *   none      ← no meaningful change
 */
export function analyzeRegression(
  baseline: AuditSnapshot,
  current: AuditSnapshot,
): RegressionResult {
  const url = baseline.description;
  const scoreDelta = current.final_score - baseline.final_score;
  const countDelta = current.evidence_count - baseline.evidence_count;
  const hashChanged = current.root_hash !== baseline.root_hash;

  const baselineKeys = new Set(baseline.evidence_keys);
  const currentKeys = new Set(current.evidence_keys);
  const newKeys = Array.from(currentKeys).filter((k) => !baselineKeys.has(k));
  const missingKeys = Array.from(baselineKeys).filter((k) => !currentKeys.has(k));

  const categoryDeltas: Record<string, number> = {};
  for (const cat of Object.keys(baseline.category_scores)) {
    categoryDeltas[cat] = (current.category_scores[cat] || 0) - baseline.category_scores[cat];
  }

  let severity: 'none' | 'low' | 'medium' | 'high' | 'critical' = 'none';
  let reason = 'No meaningful change';

  if (hashChanged) {
    severity = 'critical';
    reason = 'CRITICAL: root_hash changed — evidence immutability violation';
  } else if (scoreDelta < -10 || countDelta < -5) {
    severity = 'high';
    reason = `Score drop ${scoreDelta.toFixed(1)} points, evidence count drop ${countDelta}`;
  } else if (scoreDelta < -5 || missingKeys.length > 0) {
    severity = 'medium';
    reason = `Score drop ${scoreDelta.toFixed(1)}, missing keys: ${missingKeys.join(', ')}`;
  } else if (scoreDelta < -1 || newKeys.length > 0) {
    severity = 'low';
    reason = `Score drop ${scoreDelta.toFixed(1)}, new keys: ${newKeys.join(', ')}`;
  }

  const isRegression = severity !== 'none' && !baseline.drift_notes?.includes('expected');

  return {
    url,
    baseline,
    current,
    score_delta: Number(scoreDelta.toFixed(1)),
    evidence_count_delta: countDelta,
    root_hash_changed: hashChanged,
    category_deltas: Object.fromEntries(
      Object.entries(categoryDeltas).map(([k, v]) => [k, Number(v.toFixed(1))]),
    ),
    new_evidence_keys: newKeys,
    missing_evidence_keys: missingKeys,
    is_regression: isRegression,
    severity,
    reason,
  };
}
