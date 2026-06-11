/**
 * Evidence-Remediation Linking Service
 *
 * Tracks the linkage between extracted evidence items (from audit_evidence table)
 * and their corresponding fixes/remediations. Part of the BRAG (evidence-linked
 * DOM remediation) infrastructure.
 *
 * Responsibilities:
 * 1. Link evidence_ids to fixpack_status records
 * 2. Track remediation outcomes (pending, applied, verified, failed)
 * 3. Generate evidence receipts for PR bodies and commit messages
 * 4. Track post-fix re-extraction to verify remediation success
 */

import { getPool } from './postgresql.js';
import type { PoolClient } from 'pg';

export interface EvidenceReceipt {
  evidence_id: string;
  rule: string;
  selector: string | null;
  raw_evidence: string | null;
  confidence: number;
  extracted_at: string;
  brag_id: string | null;
}

export interface RemediationRecord {
  fixpack_id: string;
  evidence_ids: string[];
  evidence_selectors: Record<string, string>;
  remediation_outcome: 'pending' | 'applied' | 'verified' | 'failed';
  remediation_verified_at: string | null;
}

/**
 * Link evidence items to a fixpack_status record.
 * Updates fixpack_status.evidence_ids and evidence_selectors JSONB.
 *
 * @param fixpackId - UUID of the fixpack_status record
 * @param evidenceIdMap - Map of evidence_id to { selector, rule, confidence }
 */
export async function linkEvidenceToFixpack(
  fixpackId: string,
  evidenceIdMap: Record<string, { selector?: string | null; rule?: string; confidence?: number }>,
): Promise<void> {
  const pool = getPool();

  const evidenceIds = Object.keys(evidenceIdMap);
  const selectors: Record<string, string> = {};

  for (const [evId, metadata] of Object.entries(evidenceIdMap)) {
    if (metadata.selector) {
      selectors[evId] = metadata.selector;
    }
  }

  await pool.query(
    `UPDATE fixpack_status
     SET evidence_ids = $1::uuid[],
         evidence_selectors = $2::jsonb,
         updated_at = NOW()
     WHERE id = $3`,
    [evidenceIds, JSON.stringify(selectors), fixpackId],
  );
}

/**
 * Record evidence remediation outcome after a fix is applied.
 * Updates audit_evidence.remediation_id and remediation_status.
 *
 * @param auditRunId - The audit run UUID
 * @param fixpackId - The fixpack_status UUID
 * @param evidenceIds - Array of evidence UUIDs addressed by this fixpack
 * @param outcome - Outcome status (applied, verified, failed)
 */
export async function recordEvidenceRemediationOutcome(
  auditRunId: string,
  fixpackId: string,
  evidenceIds: string[],
  outcome: 'applied' | 'verified' | 'failed' = 'applied',
): Promise<void> {
  const pool = getPool();

  await pool.query(
    `UPDATE audit_evidence
     SET remediation_id = $1,
         remediation_status = $2,
         updated_at = NOW()
     WHERE audit_run_id = $3
       AND id = ANY($4::uuid[])`,
    [fixpackId, outcome === 'applied' ? 'fixed' : outcome === 'verified' ? 'fixed' : 'not_fixed', auditRunId, evidenceIds],
  );
}

/**
 * Generate evidence receipt for a fixpack.
 * Returns array of evidence details suitable for PR bodies and commit messages.
 *
 * @param fixpackId - UUID of the fixpack_status record
 * @returns Array of evidence receipts
 */
export async function getEvidenceReceipt(fixpackId: string): Promise<EvidenceReceipt[]> {
  const pool = getPool();

  const { rows: fixpackRows } = await pool.query(
    `SELECT evidence_ids FROM fixpack_status WHERE id = $1`,
    [fixpackId],
  );

  if (!fixpackRows[0]) return [];

  const evidenceIds: string[] = fixpackRows[0].evidence_ids || [];
  if (evidenceIds.length === 0) return [];

  // Fetch evidence details from audit_evidence
  // Note: audit_evidence may not have all the details we need (brag_id, raw_evidence),
  // so we'll fetch what we can and return what's available
  const { rows: evidenceRows } = await pool.query(
    `SELECT id, category, key, selector, status, confidence, created_at
     FROM audit_evidence
     WHERE id = ANY($1::uuid[])
     ORDER BY created_at DESC`,
    [evidenceIds],
  );

  return evidenceRows.map((row) => ({
    evidence_id: String(row.id),
    rule: row.category || row.key || 'unknown',
    selector: row.selector || null,
    raw_evidence: null, // Would require join to audit_evidence_data or similar
    confidence: Number(row.confidence || 1.0),
    extracted_at: String(row.created_at || new Date().toISOString()),
    brag_id: null, // Would require join to BRAG tracking table
  }));
}

/**
 * Mark evidence as verified after re-extraction post-fix.
 * Updates remediation_verified_at timestamp.
 *
 * @param fixpackId - UUID of the fixpack_status record
 * @param verificationDate - Date of post-fix verification
 */
export async function markRemediationVerified(
  fixpackId: string,
  verificationDate: Date = new Date(),
): Promise<void> {
  const pool = getPool();

  await pool.query(
    `UPDATE fixpack_status
     SET remediation_verified_at = $1,
         remediation_outcome = 'verified',
         updated_at = NOW()
     WHERE id = $2`,
    [verificationDate.toISOString(), fixpackId],
  );
}

/**
 * Get remediation record for a fixpack (all evidence, selectors, outcome).
 *
 * @param fixpackId - UUID of the fixpack_status record
 * @returns Remediation record or null if not found
 */
export async function getRemediationRecord(fixpackId: string): Promise<RemediationRecord | null> {
  const pool = getPool();

  const { rows } = await pool.query(
    `SELECT fixpack_id, evidence_ids, evidence_selectors, remediation_outcome, remediation_verified_at
     FROM fixpack_status
     WHERE id = $1`,
    [fixpackId],
  );

  if (!rows[0]) return null;

  const row = rows[0];
  return {
    fixpack_id: row.fixpack_id,
    evidence_ids: row.evidence_ids || [],
    evidence_selectors: row.evidence_selectors || {},
    remediation_outcome: row.remediation_outcome || 'pending',
    remediation_verified_at: row.remediation_verified_at,
  };
}

/**
 * Format evidence receipt for PR body markdown.
 * Converts evidence receipts into a markdown-formatted section.
 */
export function formatEvidenceReceiptForPR(receipts: EvidenceReceipt[]): string {
  if (receipts.length === 0) {
    return '## Evidence-Backed Remediation\n\nNo evidence items linked to this fix.\n';
  }

  const lines = ['## Evidence-Backed Remediation\n'];

  for (const receipt of receipts) {
    lines.push(`**Evidence Item:** \`${receipt.evidence_id}\``);
    lines.push(`**Rule:** ${receipt.rule}`);
    if (receipt.selector) {
      lines.push(`**Selector:** \`${receipt.selector}\``);
    }
    lines.push(`**Confidence:** ${(receipt.confidence * 100).toFixed(0)}%`);
    lines.push(`**Extracted:** ${new Date(receipt.extracted_at).toISOString()}`);
    if (receipt.brag_id) {
      lines.push(`**BRAG ID:** \`${receipt.brag_id}\``);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Format evidence receipt for commit message.
 * Returns a concise list of evidence IDs for use in `Fixes evidence EV-{id1}, EV-{id2}` pattern.
 */
export function formatEvidenceReceiptForCommit(evidenceIds: string[]): string {
  if (evidenceIds.length === 0) return '';
  return `Fixes evidence ${evidenceIds.join(', ')}`;
}
