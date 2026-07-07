// Use canonical scoring dimensions from the shared types package to avoid
// duplication and drift between `shared` and `server`.
import {
  CANONICAL_DIMENSIONS,
  CANONICAL_WEIGHTS,
  CANONICAL_DIMENSION_META,
  TOTAL_WEIGHT_SUM,
  type CanonicalDimension,
} from '@aivis/shared-types/scoring';

export type AiVisDimensionKey = CanonicalDimension;
export type AiVisDimensions = Record<AiVisDimensionKey, number>;

// Phase 3: Score snapshot extensions for longitudinal decay
/** Freshness scores per evidence dimension — stored in audit_score_snapshots.freshness_scores */
export type FreshnessScores = Partial<Record<AiVisDimensionKey, number>>;

/** Decay vector dimension — which scoring dimension(s) are decaying */
export type DecayVector = 'citation' | 'schema' | 'heading' | 'seo' | 'multi' | 'none';

/** Extended score snapshot with freshness and decay tracking */
export interface AuditScoreSnapshotExtended {
  audit_id: string;
  visibility_score: number;
  /** Per-dimension freshness factors [0, 1] — 1.0 = fully fresh, 0.5 = half-life reached */
  freshness_scores: FreshnessScores | null;
  /** Which dimension(s) are decaying */
  decay_vector: DecayVector | null;
  /** Exponential decay rate per day from prior audit comparison */
  prior_decay_rate: number | null;
  created_at: string;
}

// Re-export canonical constants for server use
export { CANONICAL_DIMENSIONS, CANONICAL_WEIGHTS, CANONICAL_DIMENSION_META, TOTAL_WEIGHT_SUM };