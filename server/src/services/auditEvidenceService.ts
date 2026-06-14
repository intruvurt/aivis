/**
 * Audit Evidence Service — BRAG Evidence Chain (Phase 2)
 *
 * Provides evidence proof retrieval and post-fix verification for the
 * evidence-linked DOM remediation pipeline.
 *
 * Key functions:
 *   getEvidenceProof()                  — retrieve full evidence record by ID
 *   verifyEvidenceRemediationOutcome()  — compare pre/post-fix evidence state
 */

import { getPool } from './postgresql.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EvidenceProof {
  evidence_id: string;
  rule: string | null;
  selector: string | null;
  raw_evidence: string | null;
  confidence: number;
  extracted_at: string;
  brag_id: string | null;
  remediation_id: string | null;
  remediation_status: string | null;
}

export interface RemediationVerificationResult {
  evidence_id: string;
  pre_fix_value: string | null;
  post_fix_value: string;
  outcome: 'fixed' | 'not_fixed' | 'inconclusive';
  verified_at: string;
}

// ─── Evidence proof retrieval ─────────────────────────────────────────────────

/**
 * Retrieve full evidence proof for a given evidence_id.
 * Returns the raw evidence, rule, selector, confidence, extraction timestamp,
 * and BRAG chain ID so callers can verify the evidence chain end-to-end.
 */
export async function getEvidenceProof(
  evidenceId: string,
): Promise<EvidenceProof | null> {
  const pool = getPool();

  // Try audit_evidence first (primary evidence store)
  try {
    const { rows } = await pool.query<{
      id: string;
      key: string | null;
      selector: string | null;
      value_json: unknown;
      confidence: number | null;
      created_at: Date | string;
      remediation_id: string | null;
      remediation_status: string | null;
      evidence_id: string | null;
    }>(
      `SELECT id, key, selector, value_json, confidence, created_at,
              remediation_id, remediation_status, evidence_id
         FROM audit_evidence
        WHERE id::text = $1 OR evidence_id = $1
        LIMIT 1`,
      [evidenceId],
    );

    if (rows[0]) {
      const row = rows[0];
      const rawEvidence = row.value_json != null
        ? (typeof row.value_json === 'string' ? row.value_json : JSON.stringify(row.value_json))
        : null;
      return {
        evidence_id: row.evidence_id || String(row.id),
        rule: row.key || null,
        selector: row.selector || null,
        raw_evidence: rawEvidence,
        confidence: Number(row.confidence ?? 0),
        extracted_at: row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at || ''),
        brag_id: row.evidence_id ? `brag:${row.evidence_id}` : null,
        remediation_id: row.remediation_id || null,
        remediation_status: row.remediation_status || null,
      };
    }
  } catch (err) {
    console.warn(
      `[audit-evidence] getEvidenceProof audit_evidence lookup failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Fall back to citation_ledger (canonical immutable evidence store)
  try {
    const { rows } = await pool.query<{
      id: string;
      raw_evidence: string;
      evidence_hash: string | null;
      confidence: number | null;
      created_at: Date | string;
      extracted_signal: unknown;
    }>(
      `SELECT id, raw_evidence, evidence_hash, confidence, created_at, extracted_signal
         FROM citation_ledger
        WHERE id::text = $1 OR evidence_hash = $1
        LIMIT 1`,
      [evidenceId],
    );

    if (rows[0]) {
      const row = rows[0];
      let rule: string | null = null;
      let selector: string | null = null;
      try {
        const signal = typeof row.extracted_signal === 'string'
          ? JSON.parse(row.extracted_signal)
          : row.extracted_signal;
        if (signal && typeof signal === 'object') {
          rule = String((signal as Record<string, unknown>).rule || '') || null;
          selector = String((signal as Record<string, unknown>).selector || '') || null;
        }
      } catch { /* ignore parse errors */ }

      return {
        evidence_id: row.evidence_hash || String(row.id),
        rule,
        selector,
        raw_evidence: row.raw_evidence,
        confidence: Number(row.confidence ?? 0),
        extracted_at: row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at || ''),
        brag_id: `citation_ledger:${row.id}`,
        remediation_id: null,
        remediation_status: null,
      };
    }
  } catch (err) {
    console.warn(
      `[audit-evidence] getEvidenceProof citation_ledger lookup failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return null;
}

// ─── Post-fix verification ────────────────────────────────────────────────────

/**
 * Verify remediation outcome for a given evidence_id.
 * Compares the post-fix value against the pre-fix raw evidence to determine
 * whether the fix was applied successfully.
 *
 * Updates audit_evidence.remediation_status and post_fix_check_date.
 */
export async function verifyEvidenceRemediationOutcome(
  evidenceId: string,
  postFixValue: string,
): Promise<RemediationVerificationResult> {
  const pool = getPool();
  const verifiedAt = new Date().toISOString();

  // Retrieve pre-fix evidence
  const proof = await getEvidenceProof(evidenceId);
  const preFixValue = proof?.raw_evidence ?? null;

  // Determine outcome: if post-fix value differs from pre-fix, the fix was applied
  let outcome: 'fixed' | 'not_fixed' | 'inconclusive';
  if (!preFixValue) {
    outcome = 'inconclusive';
  } else if (postFixValue.trim() !== preFixValue.trim()) {
    outcome = 'fixed';
  } else {
    outcome = 'not_fixed';
  }

  const remediationStatus = outcome === 'fixed' ? 'fixed' : outcome === 'not_fixed' ? 'not_fixed' : 'awaiting_fix';

  // Persist the verification result back to audit_evidence
  try {
    await pool.query(
      `UPDATE audit_evidence
          SET remediation_status = $1,
              post_fix_check_date = $2
        WHERE id::text = $3 OR evidence_id = $3`,
      [remediationStatus, verifiedAt, evidenceId],
    );
  } catch (err) {
    console.warn(
      `[audit-evidence] verifyEvidenceRemediationOutcome update failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return {
    evidence_id: evidenceId,
    pre_fix_value: preFixValue,
    post_fix_value: postFixValue,
    outcome,
    verified_at: verifiedAt,
  };
}

// ─── Evidence-remediation link recording ─────────────────────────────────────

/**
 * Record a link between an evidence item and a fixpack remediation.
 * Called from the cite ledger pipeline after a fixpack is applied.
 */
export async function recordEvidenceRemediationLink(
  evidenceId: string,
  remediationId: string,
): Promise<void> {
  const pool = getPool();
  try {
    await pool.query(
      `UPDATE audit_evidence
          SET remediation_id = $1::uuid,
              remediation_status = 'awaiting_fix'
        WHERE (id::text = $2 OR evidence_id = $2)
          AND remediation_id IS NULL`,
      [remediationId, evidenceId],
    );
  } catch (err) {
    console.warn(
      `[audit-evidence] recordEvidenceRemediationLink failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
