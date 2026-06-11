export type AiVisDimensionKey =
  | 'schema_structured_data'
  | 'content_depth'
  | 'technical_trust'
  | 'meta_tags_open_graph'
  | 'ai_readability'
  | 'heading_structure'
  | 'security_trust';

export type AiVisDimensions = Record<AiVisDimensionKey, number>;

// ─── Phase 3: Score snapshot extensions for longitudinal decay ────────────────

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