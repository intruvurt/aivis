/**
 * Query Trust Engine (QTE) — shared types.
 *
 * Every audit query receives three independent scores that gate whether a
 * visibility conclusion is surfaced to the user:
 *
 *   QQS – Query Quality Score    (was the query good enough to produce signal?)
 *   CCS – Coverage Confidence    (was the query SET large and diverse enough?)
 *   SIS – Signal Integrity Score (is each mention genuine, not a false positive?)
 *
 * Final audit confidence:
 *   (QQS_avg × 0.35) + (CCS × 0.35) + (SIS_avg × 0.30)
 *
 * No-drift law: all scoring is pure deterministic math — no LLM calls.
 */

// ─── Evidence State Machine ────────────────────────────────────────────────

/** Ordered states a single citation signal passes through before being counted. */
export type EvidenceState =
  | 'DISCOVERED'          // Mention found in raw results
  | 'VALIDATED'           // Entity name confirmed in snippet
  | 'CITED'               // Owning URL found in citation set
  | 'AUTHORITY_CONFIRMED'; // Citation authority measured (high SIS)

/** Final classification of a single signal. */
export type SignalClassification = 'VALID' | 'FALSE_POSITIVE' | 'AMBIGUOUS';

// ─── Query Quality Score (QQS) ────────────────────────────────────────────

export interface QueryQualityScore {
  /** Composite 0–100. Weighted sum of components minus weak penalties. */
  total: number;
  /** 0–100. Does the query read like a real human question? */
  human_intent: number;
  /** 0–100. Does the query reference a specific brand/product? */
  brand_specificity: number;
  /** 0–100. Can we classify the intent (comparison, how-to, definition…)? */
  intent_clarity: number;
  /** 0–100. Does the query match the audit domain/category? */
  surface_relevance: number;
  /** 0–100. How different is this query from others in the set? */
  uniqueness: number;
  /** Total penalty subtracted for weak-query signals. */
  weak_penalty: number;
  /** Human-readable reasons for any penalty. */
  weak_reasons: string[];
  /** trusted ≥ 70 | warning 50–69 | rejected < 50 */
  verdict: 'trusted' | 'warning' | 'rejected';
}

// ─── Coverage Confidence Score (CCS) ─────────────────────────────────────

export type CoverageConfidenceBand =
  | 'unreliable'  // 0–39
  | 'weak'        // 40–59
  | 'moderate'    // 60–79
  | 'strong'      // 80–94
  | 'high';       // 95–100

export interface CoverageConfidenceScore {
  /** Composite 0–100. */
  total: number;
  /** 0–25. Fraction of intent types covered (direct, comparison, longtail, category, trust). */
  intent_coverage: number;
  /** 0–25. Fraction of queries that reference the target entity. */
  entity_coverage: number;
  /** 0–20. Diversity of evidence sources (own/thirdparty/model layers). */
  surface_coverage: number;
  /** 0–20. Log-scaled volume score (20 queries = full marks). */
  query_volume: number;
  /** 0–10. Deduplication quality — penalised for near-duplicate queries. */
  temporal_stability: number;
  /** Human-readable band. */
  confidence_band: CoverageConfidenceBand;
}

// ─── Signal Integrity Score (SIS) ─────────────────────────────────────────

export interface SignalIntegrityScore {
  /** Composite 0–100. */
  total: number;
  /** 0–25. Entity name found exactly (100), fuzzy (60), absent (0). */
  identity_match: number;
  /** 0–25. Snippet context aligns with the query intent. */
  context_match: number;
  /** 0–25. Citation URL resolves to a non-generic, in-category source. */
  authority_match: number;
  /** 0–25. Raw citation_strength × 25. */
  citation_strength_score: number;
  /** VALID ≥ 70 | AMBIGUOUS 40–69 | FALSE_POSITIVE < 40 */
  classification: SignalClassification;
  /** Highest evidence state reached. */
  evidence_state: EvidenceState;
}

// ─── Audit Confidence (composite) ─────────────────────────────────────────

export interface AuditConfidence {
  /** Final composite 0–100. */
  score: number;
  /** Average QQS across trusted+warning queries. */
  qqs_average: number;
  /** CCS for the full query set. */
  ccs: number;
  /** Average SIS across VALID+AMBIGUOUS signals. */
  sis_average: number;
  /** Queries that passed QQS threshold (≥ 50). */
  trusted_query_count: number;
  /** Total queries generated. */
  total_query_count: number;
  /** Queries filtered as rejected (QQS < 50). */
  rejected_query_count: number;
  /**
   * Human-readable conclusion.
   * e.g. "High confidence: no meaningful AI answer visibility detected across 18 qualified queries."
   */
  human_readable: string;
  /**
   * Inline warnings surfaced to the user.
   * e.g. "4 of 20 queries were excluded — too broad or entity-ambiguous."
   */
  warnings: string[];
  /** Relative competitor context for interpreting a brand's visibility score. */
  competitorBaseline?: {
    avgCompetitorSurfaceRate: number;
    brandRelativeVisibility: number;
  };
}
