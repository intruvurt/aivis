/* Canonical scoring dimensions and derived types shared across codebases */

export const CANONICAL_DIMENSIONS = [
    'schema_structured_data',
    'entity_heading_signals',
    'authority_eeat',
    'meta_tags_open_graph',
    'content_depth',
    'crawlability_bot_access',
    'renderability_page_speed',
    'citation_signal_quality',
    'indexability_link_graph',
    'security_trust_signals',
] as const;

export type CanonicalDimension = (typeof CANONICAL_DIMENSIONS)[number];

export const CANONICAL_WEIGHTS: Record<CanonicalDimension, number> = {
    schema_structured_data: 18,
    entity_heading_signals: 14,
    authority_eeat: 12,
    meta_tags_open_graph: 10,
    content_depth: 10,
    crawlability_bot_access: 8,
    renderability_page_speed: 8,
    citation_signal_quality: 8,
    indexability_link_graph: 6,
    security_trust_signals: 6,
};

export const TOTAL_WEIGHT_SUM = Object.values(CANONICAL_WEIGHTS).reduce((s, v) => s + v, 0);

/**
 * Human-readable display labels for each canonical dimension.
 * These are the authoritative display names used across server, client, and documentation.
 */
export const CANONICAL_DIMENSION_LABELS: Record<CanonicalDimension, string> = {
    schema_structured_data: 'Schema & Structured Data',
    entity_heading_signals: 'Entity & Heading Signals',
    authority_eeat: 'Authority & E-E-A-T',
    meta_tags_open_graph: 'Meta Tags & Open Graph',
    content_depth: 'Content Depth',
    crawlability_bot_access: 'Crawlability & Bot Access',
    renderability_page_speed: 'Renderability & Page Speed',
    citation_signal_quality: 'Citation Signal Quality',
    indexability_link_graph: 'Indexability & Link Graph',
    security_trust_signals: 'Security & Trust Signals',
};

/**
 * Short labels for compact UI display (e.g., table headers, badges).
 */
export const CANONICAL_DIMENSION_SHORT_LABELS: Record<CanonicalDimension, string> = {
    schema_structured_data: 'Schema',
    entity_heading_signals: 'Entity & Headings',
    authority_eeat: 'Authority',
    meta_tags_open_graph: 'Meta & OG',
    content_depth: 'Content Depth',
    crawlability_bot_access: 'Crawlability',
    renderability_page_speed: 'Renderability',
    citation_signal_quality: 'Citation Signals',
    indexability_link_graph: 'Indexability',
    security_trust_signals: 'Security',
};

export const CANONICAL_DIMENSION_META = CANONICAL_DIMENSIONS.map((k) => ({
    key: k,
    label: CANONICAL_DIMENSION_LABELS[k],
    description: `Canonical metric for ${k}`,
    weight: CANONICAL_WEIGHTS[k],
}));

export type CanonicalDimensionMeta = typeof CANONICAL_DIMENSION_META[number];

export type AiVisDimensionKey = CanonicalDimension;
export type AiVisDimensions = Record<AiVisDimensionKey, number>;

export type FreshnessScores = Partial<Record<AiVisDimensionKey, number>>;
export type DecayVector = 'citation' | 'schema' | 'heading' | 'seo' | 'multi' | 'none';

export interface AuditScoreSnapshotExtended {
    audit_id: string;
    visibility_score: number;
    freshness_scores: FreshnessScores | null;
    decay_vector: DecayVector | null;
    prior_decay_rate: number | null;
    created_at: string;
}

export default {
    CANONICAL_DIMENSIONS,
    CANONICAL_WEIGHTS,
    TOTAL_WEIGHT_SUM,
    CANONICAL_DIMENSION_META,
    CANONICAL_DIMENSION_LABELS,
    CANONICAL_DIMENSION_SHORT_LABELS,
};

// Sanity guard: ensure AVS-v3 contract remains exactly 10 canonical dimensions.
if (CANONICAL_DIMENSIONS.length !== 10) {
    throw new Error(
        `AVS-v3 contract violation: expected 10 CANONICAL_DIMENSIONS, got ${CANONICAL_DIMENSIONS.length}`,
    );
}
