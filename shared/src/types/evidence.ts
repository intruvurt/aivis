/**
 * Evidence types for AI visibility analysis
 */

/** Provenance information for an evidence item */
export interface EvidenceProvenance {
    extractor: 'crawler' | 'schema_parser' | 'llm' | 'embedding_model' | 'manual';
    model?: string;
    version?: string;
    timestamp: string;
}

/** Raw evidence produced by extraction layers (crawler, parsers, etc.) */
export interface RawEvidence {
    id: string;
    audit_id: string;
    type: EvidenceType;
    source: string;
    content: string;
    metadata?: Record<string, unknown>;
    provenance: EvidenceProvenance;
    extracted_at: string;
}

/** Evidence enriched with scoring results. Scoring should happen downstream of extraction. */
export interface ScoredEvidence extends RawEvidence {
    /** Confidence in the extracted value (0..1) from a scoring model */
    confidence?: number;
    /** Impact score used by aggregators to weight this evidence (0..100) */
    impact_score?: number;
    /** A coarse category for scoring pipelines; reuse EvidenceType for now */
    category?: EvidenceType;
}

/**
 * Backwards-compatible alias for the legacy `Evidence` shape.
 * Keeps `relevance_score` optional so existing consumers continue to compile.
 * Prefer `RawEvidence` and `ScoredEvidence` in new code.
 */
export interface Evidence extends RawEvidence {
    relevance_score?: number;
}

export type EvidenceType =
    | 'schema_markup'
    | 'meta_tags'
    | 'heading_structure'
    | 'faq_content'
    | 'structured_data'
    | 'citation'
    | 'entity'
    | 'social_media'
    | 'directory_listing'
    | 'inference'
    | 'technical_trust'
    | 'query_intent'
    | 'site_performance'
    | 'indexation'
    | 'semantic_consistency'
    | 'external_references'
    | 'internal_links'
    | 'content_quality'
    | 'schema_validation'
    | 'content_extraction'
    | 'json_ld'
    | 'js_rendering'
    | 'canonicalization'
    | 'robots_txt'
    | 'sitemap'
    | 'og_tags'
    | 'image_alt'
    | 'heading_hierarchy'
    | 'fact_density'
    | 'citation_readiness'
    | 'entity_resolution'
    | 'entity_pollution'
    | 'brand_consistency'
    | 'secret_leakage'
    | 'ai_parsability'
    | 'trust_vectors'
    | 'unique_content';

export interface EvidenceExtraction {
    url: string;
    evidences: RawEvidence[];
    extraction_time_ms: number;
}

export interface CitationEvidence {
    text: string;
    source_url: string;
    context: string;
    confidence: number;
}

export interface EntityEvidence {
    name: string;
    type: string;
    mentions: number;
    contexts: string[];
}
