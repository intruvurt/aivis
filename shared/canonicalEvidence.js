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
// ── Helper Functions ──────────────────────────────────────────────────────────
/**
 * Generate a deterministic evidence ID from the record's identifying fields.
 * Uses a stable hash of: provider + model_id + query + timestamp + status
 */
export function generateCanonicalEvidenceId(input) {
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
export function isCanonicalGateSatisfied(gate) {
    if (!gate.eligible)
        return false;
    if (gate.supporting_evidence_ids.length < gate.minimum_evidence_count)
        return false;
    return true;
}
