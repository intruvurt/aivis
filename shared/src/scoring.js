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
];
export const CANONICAL_WEIGHTS = {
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
export const CANONICAL_DIMENSION_META = CANONICAL_DIMENSIONS.map((k) => ({
    key: k,
    label: k.replace(/_/g, ' '),
    description: `Canonical metric for ${k}`,
    weight: CANONICAL_WEIGHTS[k],
}));
export default {
    CANONICAL_DIMENSIONS,
    CANONICAL_WEIGHTS,
    TOTAL_WEIGHT_SUM,
    CANONICAL_DIMENSION_META,
};
