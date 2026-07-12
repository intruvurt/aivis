/**
 * Evidence types for AI visibility analysis
 *
 * Architecture:
 *   Crawler → Raw Evidence → Normalization → Evidence Classification
 *   → Confidence Model → Scoring Engine → CITE LEDGER → AI Surface Attribution
 *
 * Evidence is immutable after extraction. Scoring, BRAG weighting, and citation
 * probability operate as separate deterministic systems downstream.
 */

// ---------------------------------------------------------------------------
// Provenance — answers "why does AiVIS Cite Ledger believe this?"
// ---------------------------------------------------------------------------

export interface EvidenceProvenance {
    extractor: 'crawler' | 'schema_parser' | 'llm' | 'embedding_model' | 'manual';
    model?: string;
    version?: string;
    timestamp: string;
}

// ---------------------------------------------------------------------------
// Classification primitives
// ---------------------------------------------------------------------------

/**
 * Which high-level signal domain the evidence belongs to.
 * Replaces ad-hoc domain inference from type names.
 */
export type EvidenceDomain =
    | 'technical'    // crawlability, rendering, schema syntax
    | 'semantic'     // content quality, headings, FAQ structure
    | 'entity'       // KG alignment, brand identity, disambiguation
    | 'authority'    // E-E-A-T, author expertise, citations, recency
    | 'citation'     // direct AI citation signals, answer fragments
    | 'security';    // trust vectors, secret leakage, TLS

/**
 * Explicit polarity so the scoring engine never has to infer it from a name.
 * `negative` signals (e.g. `secret_leakage`) cap or reduce scores.
 * `neutral` signals are informational only.
 */
export type EvidencePolarity = 'positive' | 'negative' | 'neutral';

// ---------------------------------------------------------------------------
// Query / location context — enables geo/intent-scoped visibility scoring
// ---------------------------------------------------------------------------

export interface EvidenceContext {
    /** Page or resource URL this evidence was extracted from */
    url?: string;
    /** Query that triggered the evidence extraction */
    query?: string;
    /** Geographic scope, e.g. "Atlanta, GA" or "USA" */
    geographic_scope?: string;
    /** Target audience descriptor */
    audience?: string;
    /** Search intent classification */
    intent?: 'informational' | 'commercial' | 'transactional' | 'navigational';
}

// ---------------------------------------------------------------------------
// Evidence type taxonomy
// ---------------------------------------------------------------------------

export type EvidenceType =
    // ── Technical / crawl signals ────────────────────────────────────────────
    | 'schema_markup'         // generic schema presence
    | 'structured_data'       // machine-readable data blocks
    | 'json_ld'               // JSON-LD specifically
    | 'schema_validation'     // schema correctness check
    | 'content_extraction'    // raw DOM content readability
    | 'js_rendering'          // JavaScript rendering result
    | 'canonicalization'      // canonical URL signals
    | 'robots_txt'            // robots.txt directives
    | 'sitemap'               // sitemap presence / coverage
    | 'indexation'            // index status signals
    | 'site_performance'      // Core Web Vitals / load speed
    | 'ai_parsability'        // AI crawler parse success
    // ── Semantic / content signals ───────────────────────────────────────────
    | 'meta_tags'             // title, description, keywords
    | 'og_tags'               // Open Graph tags
    | 'heading_structure'     // H1-H6 hierarchy
    | 'heading_hierarchy'     // detailed heading tree
    | 'image_alt'             // alt text coverage
    | 'faq_content'           // FAQ prose content quality
    | 'faq_schema'            // FAQ schema markup (machine readability)
    | 'content_quality'       // overall content depth
    | 'unique_content'        // originality / duplication check
    | 'fact_density'          // facts-per-paragraph score
    | 'semantic_consistency'  // topic coherence
    | 'internal_links'        // internal link graph
    | 'external_references'   // outbound citations
    | 'query_intent'          // query-to-content intent match
    // ── Entity signals ───────────────────────────────────────────────────────
    | 'entity'                // generic entity mention
    | 'entity_resolution'     // KG / Wikidata entity resolution
    | 'entity_pollution'      // ambiguous / competing entity signals
    | 'brand_consistency'     // brand name / entity coherence
    | 'knowledge_graph_alignment' // KG ID match
    | 'brand_entity_match'    // brand ↔ entity registry match
    // ── Authority / E-E-A-T signals ──────────────────────────────────────────
    | 'author_expertise'      // author credentials / byline
    | 'first_party_data'      // proprietary data source
    | 'original_research'     // primary research reference
    | 'statistical_reference' // numeric / statistical claim
    | 'publication_recency'   // publication / update date
    | 'content_freshness'     // last-modified vs. query freshness
    | 'technical_trust'       // TLS, HTTPS, security headers
    | 'trust_vectors'         // aggregated trust signals
    // ── Citation / AI surface signals ────────────────────────────────────────
    | 'citation'              // generic citation
    | 'citation_readiness'    // pre-citation audit score
    | 'llm_training_signal'   // known training-corpus inclusion signal
    | 'answer_fragment'       // extractable direct-answer block
    | 'comparison_table'      // structured comparison content
    | 'definition_block'      // formal definition
    | 'developer_documentation' // API / SDK docs
    | 'api_reference'         // REST / GraphQL reference
    // ── Security signals ─────────────────────────────────────────────────────
    | 'secret_leakage'        // exposed credentials or keys
    // ── Legacy / misc ────────────────────────────────────────────────────────
    | 'social_media'
    | 'directory_listing'
    | 'inference';

// ---------------------------------------------------------------------------
// Core evidence shapes
// ---------------------------------------------------------------------------

/** Raw evidence produced by extraction layers. Scoring MUST happen downstream. */
export interface RawEvidence {
    id: string;
    audit_id: string;
    type: EvidenceType;
    /** High-level domain bucket — never infer from type name */
    domain: EvidenceDomain;
    /** Explicit polarity — never infer from type name */
    polarity: EvidencePolarity;
    /** Optional query / geo / intent context for this evidence item */
    context?: EvidenceContext;
    source: string;
    content: string;
    metadata?: Record<string, unknown>;
    provenance: EvidenceProvenance;
    extracted_at: string;
}

/** Evidence enriched with scoring results. Scoring is additive, not embedded in extraction. */
export interface ScoredEvidence extends RawEvidence {
    /** Confidence in the extracted value (0..1) from a scoring model */
    confidence?: number;
    /** Impact score used by aggregators to weight this evidence (0..100) */
    impact_score?: number;
    /** Coarse scoring category */
    category?: EvidenceType;
}

/**
 * Backwards-compatible alias. Keeps `relevance_score` optional so existing consumers compile.
 * Prefer `RawEvidence` / `ScoredEvidence` in new code.
 */
export interface Evidence extends RawEvidence {
    relevance_score?: number;
}

export interface EvidenceExtraction {
    url: string;
    evidences: RawEvidence[];
    extraction_time_ms: number;
}

// ---------------------------------------------------------------------------
// Citation evidence — structured for AI surface attribution
// ---------------------------------------------------------------------------

/** Structured citation evidence. Answers: which AI systems cite which URLs, and why? */
export interface CitationEvidence {
    /** The exact text that was quoted or paraphrased by an AI system */
    quoted_text: string;
    source_url: string;
    /** Surrounding passage that gives the quote meaning */
    surrounding_context: string;
    /** Why the AI surface would use this content */
    citation_type: 'fact' | 'definition' | 'comparison' | 'statistics' | 'expertise';
    confidence: number;
    /** Which AI surface produced or would likely produce this citation */
    ai_surface?: 'chatgpt' | 'claude' | 'perplexity' | 'google_ai_mode';
    // Legacy aliases — kept for backwards compat with existing DB rows
    /** @deprecated Use `quoted_text` */
    text?: string;
    /** @deprecated Use `surrounding_context` */
    context?: string;
}

// ---------------------------------------------------------------------------
// Entity evidence — structured for Knowledge Graph disambiguation
// ---------------------------------------------------------------------------

/** Entity evidence with identity anchoring to prevent "Apple" ambiguity. */
export interface EntityEvidence {
    name: string;
    /** Disambiguated entity type, e.g. "Organization", "Person", "Product" */
    entity_type: string;
    /** Stable external identifier (Wikidata QID, KG mid, internal entity registry ID) */
    canonical_id?: string;
    mentions: number;
    contexts: string[];
    /** Extraction confidence (0..1) */
    confidence: number;
    // Legacy alias
    /** @deprecated Use `entity_type` */
    type?: string;
}
