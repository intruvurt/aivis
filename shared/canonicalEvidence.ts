/**
 * Canonical Evidence-Backed Audit Result Contract
 *
 * Defines the authoritative types for evidence records, score provenance,
 * and public report gates. Every externally visible factual claim in an
 * audit must trace to a CanonicalEvidenceRecord in this contract.
 *
 * This module is the single source of truth for:
 * - What was configured vs what actually executed
 * - Provider transport (direct vs OpenRouter fallback)
 * - Evidence status (success, failed, not_checked, timeout)
 * - Score provenance (raw vs capped)
 * - Public report claim eligibility
 */

// ── Evidence Status ───────────────────────────────────────────────────────────

export type CanonicalEvidenceStatus =
    | 'success'
    | 'failed'
    | 'not_checked'
    | 'timeout';

// ── Provider Transport ────────────────────────────────────────────────────────

export type CanonicalProviderTransport =
    | 'direct'
    | 'openrouter'
    | 'web_search'
    | 'python_service'
    | 'scrape';

// ── Claim Support ─────────────────────────────────────────────────────────────

export type CanonicalClaimSupport =
    | 'supported'
    | 'partially_supported'
    | 'unsupported'
    | 'cannot_verify';

// ── Evidence Record ───────────────────────────────────────────────────────────

export interface CanonicalEvidenceRecord {
    /** Stable, immutable identifier (deterministic hash of identifying fields) */
    evidence_id: string;

    /** Transport used for this evidence */
    provider: CanonicalProviderTransport;

    /** Human-readable provider name (e.g., 'openai', 'anthropic', 'perplexity') */
    provider_name?: string;

    /** Actual model ID that executed (may differ from configured) */
    model_id?: string;

    /** Query that was executed (for AI probes) */
    query?: string;

    /** SHA-256 hash of the raw response (not the response itself) */
    raw_response_hash?: string;

    /** Execution status */
    status: CanonicalEvidenceStatus;

    /** ISO timestamp of execution */
    timestamp: string;

    /** Reason for failure (if status is failed/timeout) */
    failure_reason?: string;

    /** Whether the target entity was mentioned in the response */
    mentioned?: boolean;

    /** Whether the target entity was cited (with URL) */
    cited?: boolean;

    /** URL cited (if cited === true) */
    cited_url?: string;

    /** Passage cited (if available) */
    cited_passage?: string;

    /** Whether the evidence supports the website's claims */
    claim_support?: CanonicalClaimSupport;

    /** Confidence score (0-1) */
    confidence?: number;
}

// ── Provider Coverage ─────────────────────────────────────────────────────────

export interface CanonicalProviderCoverage {
    /** Providers/models configured for this audit */
    configured: string[];

    /** Providers/models that actually executed */
    executed: string[];

    /** Providers/models that returned success */
    successful: string[];

    /** Providers/models that failed */
    failed: string[];

    /** Providers/models that were not checked (e.g., tier-gated) */
    not_checked: string[];
}

// ── Score Provenance ──────────────────────────────────────────────────────────

export type CanonicalCapReason = 'hard_blocker' | 'none' | null;

export interface CanonicalScoreProvenance {
    /** Score before any caps or transformations */
    raw_score: number | null;

    /** Final score after caps */
    final_score: number | null;

    /** Whether a cap was applied */
    capped: boolean;

    /** Reason for the cap */
    cap_reason: CanonicalCapReason;

    /** Number of hard blockers detected */
    blocker_count: number;

    /** Provider execution coverage */
    provider_coverage: CanonicalProviderCoverage;
}

// ── Public Report Gate ────────────────────────────────────────────────────────

export interface CanonicalPublicReportGate {
    /** The claim being gated */
    claim: string;

    /** Whether the claim is eligible to be emitted */
    eligible: boolean;

    /** Minimum number of evidence records required */
    minimum_evidence_count: number;

    /** Evidence IDs that support this claim */
    supporting_evidence_ids: string[];

    /** Conditions that must be met (e.g., 'mentioned === true', 'cited === true') */
    required_conditions: string[];
}

// ── Canonical Audit Result ────────────────────────────────────────────────────

export interface CanonicalAuditResult {
    /** Audit identifier */
    audit_id: string;

    /** Target URL */
    target_url: string;

    /** Canonical URL (after redirects) */
    canonical_url?: string;

    /** Page title */
    page_title?: string;

    /** H1 text */
    h1?: string;

    /** Entity identity */
    entity?: {
        name: string;
        aliases: string[];
        category?: string;
        offerings?: string[];
        audience?: string;
    };

    /** Website claims */
    website_claims?: string[];

    /** AI perception (how AI systems interpreted the entity) */
    ai_perception?: {
        entity_interpretation?: string;
        category_interpretation?: string;
        offering_interpretation?: string;
        audience_interpretation?: string;
        alignment_with_website?: 'aligned' | 'misaligned' | 'partial' | 'unknown';
    };

    /** Query intelligence */
    queries?: Array<{
        query: string;
        intent: string;
        opportunity_class?: string;
        status: CanonicalEvidenceStatus;
        evidence_ids: string[];
    }>;

    /** Citation evidence */
    citation_evidence: CanonicalEvidenceRecord[];

    /** Score provenance */
    score_provenance: CanonicalScoreProvenance;

    /** Public report gates */
    public_report_gates: CanonicalPublicReportGate[];

    /** Executive summary source data */
    executive_summary_source?: {
        entity_profile?: string;
        website_positioning?: string;
        ai_perception?: string;
        citation_coverage?: string;
        score_explanation?: string;
        priority_findings?: string[];
    };

    /** ISO timestamp of result assembly */
    assembled_at: string;
}

// ── Helper Functions ──────────────────────────────────────────────────────────

/**
 * Generate a deterministic evidence ID from the record's identifying fields.
 * Uses a stable hash of: provider + model_id + query + timestamp + status
 */
export function generateCanonicalEvidenceId(input: {
    provider: CanonicalProviderTransport;
    provider_name?: string;
    model_id?: string;
    query?: string;
    timestamp: string;
    status: CanonicalEvidenceStatus;
}): string {
    const parts = [
        input.provider,
        input.provider_name || '',
        input.model_id || '',
        input.query || '',
        input.timestamp,
        input.status,
    ];
    // Simple deterministic hash (not cryptographic, but stable)
    let hash = 0;
    const str = parts.join('|');
    for (let i = 0; i < str.length; i++) {
        const chr = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + chr;
        hash |= 0;
    }
    return `ev_${Math.abs(hash).toString(36)}`;
}

/**
 * Check if a public report gate is satisfied.
 */
export function isCanonicalGateSatisfied(gate: CanonicalPublicReportGate): boolean {
    if (!gate.eligible) return false;
    if (gate.supporting_evidence_ids.length < gate.minimum_evidence_count) return false;
    return true;
}
