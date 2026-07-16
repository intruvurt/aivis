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

/** Per-dimension numeric score map keyed by the canonical avs-v3 dimensions. */
export type AiVisDimensions = Record<CanonicalDimension, number>;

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

// Human-friendly labels and descriptions for UI consumers.
export const CANONICAL_DIMENSION_META: {
    key: CanonicalDimension;
    label: string;
    description: string;
    weight: number;
}[] = CANONICAL_DIMENSIONS.map((k) => ({
    key: k,
    label:
        k === 'schema_structured_data'
            ? 'Schema & Structured Data'
            : k === 'entity_heading_signals'
                ? 'Entity & Heading Signals'
                : k === 'authority_eeat'
                    ? 'Authority & E-E-A-T'
                    : k === 'meta_tags_open_graph'
                        ? 'Meta Tags & Open Graph'
                        : k === 'content_depth'
                            ? 'Content Depth'
                            : k === 'crawlability_bot_access'
                                ? 'Crawlability & Bot Access'
                                : k === 'renderability_page_speed'
                                    ? 'Renderability & Page Speed'
                                    : k === 'citation_signal_quality'
                                        ? 'Citation Signal Quality'
                                        : k === 'indexability_link_graph'
                                            ? 'Indexability & Link Graph'
                                            : 'Security & Trust Signals',
    description:
        k === 'schema_structured_data'
            ? 'Structured data and JSON-LD presence that makes entities machine-readable.'
            : k === 'entity_heading_signals'
                ? 'Clear entity names and semantic headings that surface answers to models.'
                : k === 'authority_eeat'
                    ? 'External authority signals, knowledge graph presence, and E-E-A-T markers.'
                    : k === 'meta_tags_open_graph'
                        ? 'Meta description, Open Graph, and social tags that aid snippet extraction.'
                        : k === 'content_depth'
                            ? 'Comprehensive content that fully answers target intents and queries.'
                            : k === 'crawlability_bot_access'
                                ? 'Robots, sitemaps, and crawl affordances enabling AI crawlers to fetch content.'
                                : k === 'renderability_page_speed'
                                    ? 'Page speed and renderability metrics affecting content exposure.'
                                    : k === 'citation_signal_quality'
                                        ? 'Quality and clarity of citation-like signals (mentions, references, anchors).'
                                        : k === 'indexability_link_graph'
                                            ? 'Internal linking and external backlinks that improve discoverability.'
                                            : 'Security and trust signals such as HTTPS, HSTS, and valid certificates.',
    weight: CANONICAL_WEIGHTS[k],
}));

export type CanonicalDimensionMeta = typeof CANONICAL_DIMENSION_META[number];

export default {
    CANONICAL_DIMENSIONS,
    CANONICAL_WEIGHTS,
    TOTAL_WEIGHT_SUM,
    CANONICAL_DIMENSION_META,
};
