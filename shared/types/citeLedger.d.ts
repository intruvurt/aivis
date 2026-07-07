/**
 * CITE LEDGER - Constitutional Truth Layer
 *
 * Every insight, score, and fix in AIVIS must ultimately resolve back to
 * immutable cite entries. This is not a feature,it's the foundational
 * evidence graph that makes the entire platform auditable, provable, and trustworthy.
 */
/**
 * SOURCE TYPES - Where evidence originates
 */
export type CiteSourceType = "html_crawl" | "json_ld_schema" | "og_tags" | "serp_result" | "backlink" | "registry_match" | "ai_extraction" | "server_metadata" | "entity_reference" | "audit_comparison";
/**
 * CITE ENTRY - Atomic unit of verifiable evidence
 *
 * Non-negotiable properties:
 * - Source type must be explicit
 * - Raw evidence must be preserved unchanged
 * - Interpretation must be separate from raw data
 * - Confidence must be quantified
 * - Hash enables tamper detection and deduplication
 */
export interface CiteEntry {
    id: string;
    url: string;
    audit_id?: string;
    source_type: CiteSourceType;
    source_metadata?: {
        crawl_timestamp?: number;
        http_status?: number;
        header_signature?: string;
        selector?: string;
        model_name?: string;
        [key: string]: unknown;
    };
    raw_evidence: string;
    raw_evidence_hash: string;
    extracted_signal: string;
    entity_refs: EntityReference[];
    confidence_score: number;
    confidence_basis?: string;
    interpretation: string;
    related_findings?: string[];
    related_fixes?: string[];
    created_at: number;
    updated_at: number;
    expires_at?: number;
    ledger_hash: string;
    previous_hash?: string;
    tags?: string[];
    [key: string]: unknown;
}
/**
 * ENTITY REFERENCE - Link between cite entry and entities
 */
export interface EntityReference {
    entity_id?: string;
    entity_name: string;
    entity_type: "organization" | "person" | "product" | "service" | "brand";
    confidence: number;
    context?: string;
}
/**
 * REGISTRY ENTRY - Pattern library derived from cite entries
 *
 * NOT raw data storage,learned patterns from cite ledger.
 * Each registry entry is backed by cite IDs for full traceability.
 */
export interface RegistryEntry {
    fingerprint: string;
    detected_pattern: string;
    related_cite_ids: string[];
    cite_count: number;
    first_seen: number;
    last_seen: number;
    recency_decay: number;
    fix_history: FixAction[];
    success_rate: number;
    avg_confidence: number;
    urls: string[];
    entity_refs?: EntityReference[];
    [key: string]: unknown;
}
/**
 * FIX ACTION - Remediation backed by cite evidence
 *
 * Every fix recommendation must cite why it's needed.
 * Every fix result must cite what changed.
 */
export interface FixAction {
    id: string;
    registry_fingerprint: string;
    cite_ids: string[];
    category: string;
    finding_type: string;
    description: string;
    action_type: "add" | "update" | "remove" | "reorder";
    target_selector?: string;
    before_value?: string;
    after_value?: string;
    implementation_code?: string;
    expected_effect: string;
    confidence_in_effect: number;
    status: "proposed" | "implemented" | "verified" | "reverted";
    timestamp: number;
    result_cite_ids?: string[];
    [key: string]: unknown;
}
/**
 * VISIBILITY SCORE - Derived from cite ledger
 *
 * NOT a black box. Every point is traceable to cite entries.
 */
export interface ScoreWithEvidence {
    total_score: number;
    score_timestamp: number;
    categories: {
        name: string;
        weight: number;
        raw_score: number;
        evidence_cite_ids: string[];
        supporting_cites: number;
    }[];
    created_from_cite_ids: string[];
    score_methodology: string;
    confidence_in_score: number;
    reasoning: {
        strong_areas: string[];
        weak_areas: string[];
        next_highest_impact_fixes: string[];
    };
}
/**
 * AUDIT RESULT - Links all layers
 *
 * Immutable record of what was found, when, and why.
 */
export interface AuditWithCiteLedger {
    audit_id: string;
    url: string;
    user_id: string;
    workspace_id?: string;
    created_at: number;
    completed_at?: number;
    cite_entry_ids: string[];
    cite_count: number;
    visibility_score: ScoreWithEvidence;
    findings: {
        id: string;
        category: string;
        severity: "critical" | "high" | "medium" | "low";
        description: string;
        cite_ids: string[];
        related_fixes: FixAction[];
    }[];
    audit_hash: string;
    is_reproducible: boolean;
    [key: string]: unknown;
}
/**
 * CITE LEDGER API RESPONSES
 * These prove the truth layer is working
 */
export interface CiteExpansionResponse {
    cite: CiteEntry;
    context: {
        related_cites: CiteEntry[];
        registry_patterns: RegistryEntry[];
        associated_fixes: FixAction[];
    };
    chain_provenance: {
        why_this_cite_matters: string;
        how_score_depends_on_it: string;
        recommendation_impact: string;
    };
}
/**
 * CITE LEDGER STATS - Platform health
 */
export interface CiteLedgerStats {
    total_entries: number;
    entries_last_24h: number;
    unique_urls: number;
    average_entries_per_audit: number;
    source_type_distribution: Record<CiteSourceType, number>;
    average_confidence: number;
    registry_patterns_learned: number;
    most_common_patterns: Array<{
        pattern: string;
        count: number;
        success_rate: number;
    }>;
}
//# sourceMappingURL=citeLedger.d.ts.map