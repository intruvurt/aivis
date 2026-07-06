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

export default {
    CANONICAL_DIMENSIONS,
    CANONICAL_WEIGHTS,
    TOTAL_WEIGHT_SUM,
};
