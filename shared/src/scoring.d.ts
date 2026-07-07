export declare const CANONICAL_DIMENSIONS: readonly ["schema_structured_data", "entity_heading_signals", "authority_eeat", "meta_tags_open_graph", "content_depth", "crawlability_bot_access", "renderability_page_speed", "citation_signal_quality", "indexability_link_graph", "security_trust_signals"];
export type CanonicalDimension = (typeof CANONICAL_DIMENSIONS)[number];
export declare const CANONICAL_WEIGHTS: Record<CanonicalDimension, number>;
export declare const TOTAL_WEIGHT_SUM: number;
export declare const CANONICAL_DIMENSION_META: {
    key: "schema_structured_data" | "entity_heading_signals" | "authority_eeat" | "meta_tags_open_graph" | "content_depth" | "crawlability_bot_access" | "renderability_page_speed" | "citation_signal_quality" | "indexability_link_graph" | "security_trust_signals";
    label: string;
    description: string;
    weight: number;
}[];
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
declare const _default: {
    CANONICAL_DIMENSIONS: readonly ["schema_structured_data", "entity_heading_signals", "authority_eeat", "meta_tags_open_graph", "content_depth", "crawlability_bot_access", "renderability_page_speed", "citation_signal_quality", "indexability_link_graph", "security_trust_signals"];
    CANONICAL_WEIGHTS: Record<"schema_structured_data" | "entity_heading_signals" | "authority_eeat" | "meta_tags_open_graph" | "content_depth" | "crawlability_bot_access" | "renderability_page_speed" | "citation_signal_quality" | "indexability_link_graph" | "security_trust_signals", number>;
    TOTAL_WEIGHT_SUM: number;
    CANONICAL_DIMENSION_META: {
        key: "schema_structured_data" | "entity_heading_signals" | "authority_eeat" | "meta_tags_open_graph" | "content_depth" | "crawlability_bot_access" | "renderability_page_speed" | "citation_signal_quality" | "indexability_link_graph" | "security_trust_signals";
        label: string;
        description: string;
        weight: number;
    }[];
};
export default _default;
//# sourceMappingURL=scoring.d.ts.map