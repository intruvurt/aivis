export declare const CANONICAL_DIMENSIONS: readonly ["schema_structured_data", "entity_heading_signals", "authority_eeat", "meta_tags_open_graph", "content_depth", "crawlability_bot_access", "renderability_page_speed", "citation_signal_quality", "indexability_link_graph", "security_trust_signals"];
export type CanonicalDimension = (typeof CANONICAL_DIMENSIONS)[number];
/** Per-dimension numeric score map keyed by the canonical avs-v3 dimensions. */
export type AiVisDimensions = Record<CanonicalDimension, number>;
export declare const CANONICAL_WEIGHTS: Record<CanonicalDimension, number>;
export declare const TOTAL_WEIGHT_SUM: number;
export declare const CANONICAL_DIMENSION_META: {
    key: CanonicalDimension;
    label: string;
    description: string;
    weight: number;
}[];
export type CanonicalDimensionMeta = typeof CANONICAL_DIMENSION_META[number];
declare const _default: {
    CANONICAL_DIMENSIONS: readonly ["schema_structured_data", "entity_heading_signals", "authority_eeat", "meta_tags_open_graph", "content_depth", "crawlability_bot_access", "renderability_page_speed", "citation_signal_quality", "indexability_link_graph", "security_trust_signals"];
    CANONICAL_WEIGHTS: Record<"schema_structured_data" | "entity_heading_signals" | "authority_eeat" | "meta_tags_open_graph" | "content_depth" | "crawlability_bot_access" | "renderability_page_speed" | "citation_signal_quality" | "indexability_link_graph" | "security_trust_signals", number>;
    TOTAL_WEIGHT_SUM: number;
    CANONICAL_DIMENSION_META: {
        key: CanonicalDimension;
        label: string;
        description: string;
        weight: number;
    }[];
};
export default _default;
//# sourceMappingURL=scoring.d.ts.map