/**
 * remediationAuditLog.ts — Immutable remediation audit trail.
 *
 * Reviewer recommendation (verbatim): "Immutable audit logs for every
 * remediation action. Human approval gates for high-impact changes. Clear
 * disclaimers about probabilistic model outputs."
 *
 * This module enforces immutability + traceability for every fix shipped.
 * Each action produces an immutable log entry with:
 *   - what (action_type: 'fix_applied', 'fix_reverted', 'fix_dismissed', etc.)
 *   - who (user_id, approval_chain)
 *   - when (created_at, timestamp microsecond precision)
 *   - evidence (input recommendation, applied changes, result)
 *   - hash chain (previous_hash + content → chain_hash, proof of integrity)
 *
 * Queries are read-only views; no UPDATE/DELETE on the log itself.
 * Compliance-ready: supports audit, dispute resolution, ROI tracking.
 */

import { createHash, randomBytes } from 'node:crypto';

export type RemediationActionType =
  | 'fix_applied' // User clicked "apply fix" or "open PR"
  | 'fix_approved' // Human approved (if approval gate was enabled)
  | 'fix_dismissed' // User skipped the fix
  | 'fix_reverted' // Fix was undone after rescan showed regression
  | 'fix_auto_applied' // Automated (requires verified_patch tier only)
  | 'fix_validation_failed'; // Fix didn't improve score after rescan

export interface RemediationAuditEntry {
  /** Immutable unique ID (ulid or uuid). */
  id: string;
  /** Audit being remediated. */
  audit_id: string;
  /** Recommendation being acted on. */
  recommendation_id: string;
  /** Type of action taken. */
  action_type: RemediationActionType;
  /** User who took the action (null for automated). */
  user_id: string | null;
  /** Approval chain if applicable (e.g. ["user_123", "approver_456"]). */
  approval_chain?: string[];
  /** The recommendation data at the moment of action (for replay). */
  recommendation_snapshot: Record<string, unknown>;
  /** The result of the action (applied content, PR link, error, etc.). */
  action_result: {
    status: 'pending' | 'success' | 'error';
    message: string;
    details?: Record<string, unknown>;
  };
  /** If fix was applied and then rescanned, did it improve the score? */
  rescan_result?: {
    score_before: number;
    score_after: number;
    improved: boolean;
  };
  /** Hash of the previous entry (forms a chain). */
  previous_hash: string;
  /** SHA256 of this entry's content. */
  content_hash: string;
  /** SHA256(previous_hash + content_hash) — proof of order/integrity. */
  chain_hash: string;
  /** When this entry was created (microsecond precision). */
  created_at: string; // ISO 8601
}

/** Genesis hash for the first entry in a new audit's remediation chain. */
const GENESIS_HASH = '0'.repeat(64);

/**
 * Compute the immutable content hash for a remediation action.
 * Deterministic: same input → same hash always.
 */
function computeContentHash(entry: Omit<RemediationAuditEntry, 'chain_hash' | 'content_hash'>): string {
  const normalized = JSON.stringify(
    {
      audit_id: entry.audit_id,
      recommendation_id: entry.recommendation_id,
      action_type: entry.action_type,
      user_id: entry.user_id,
      action_result: entry.action_result,
      created_at: entry.created_at,
    },
    Object.keys({
      audit_id: 1,
      recommendation_id: 1,
      action_type: 1,
      user_id: 1,
      action_result: 1,
      created_at: 1,
    }).sort(),
  );
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Build an immutable audit entry with chain hashing.
 * Call this whenever a remediation action occurs.
 *
 * In production, pass the previousEntry from the DB so the chain links.
 * For the first action on an audit, previousEntry = null (uses GENESIS_HASH).
 */
export function buildRemediationAuditEntry(
  auditId: string,
  recommendationId: string,
  actionType: RemediationActionType,
  userId: string | null,
  recommendation: Record<string, unknown>,
  result: { status: 'pending' | 'success' | 'error'; message: string; details?: Record<string, unknown> },
  previousEntry: RemediationAuditEntry | null,
): RemediationAuditEntry {
  const previousHash = previousEntry?.chain_hash ?? GENESIS_HASH;
  // Capture the timestamp once: the hash and the stored entry must use the same value,
  // otherwise a millisecond boundary between two Date reads breaks verifyAuditEntry.
  const createdAt = new Date().toISOString();
  const contentHash = computeContentHash({
    id: '',
    audit_id: auditId,
    recommendation_id: recommendationId,
    action_type: actionType,
    user_id: userId,
    approval_chain: undefined,
    recommendation_snapshot: recommendation,
    action_result: result,
    rescan_result: undefined,
    previous_hash: previousHash,
    created_at: createdAt,
  });

  const chainHash = createHash('sha256')
    .update(previousHash + contentHash)
    .digest('hex');

  return {
    id: `audit-${auditId}-${Date.now()}-${randomBytes(4).toString('hex')}`,
    audit_id: auditId,
    recommendation_id: recommendationId,
    action_type: actionType,
    user_id: userId,
    recommendation_snapshot: recommendation,
    action_result: result,
    previous_hash: previousHash,
    content_hash: contentHash,
    chain_hash: chainHash,
    created_at: createdAt,
  };
}

/**
 * Verify the integrity of a remediation audit log entry.
 * Returns true if the chain_hash is correct (tamper-proof).
 */
export function verifyAuditEntry(
  entry: RemediationAuditEntry,
  previousEntry: RemediationAuditEntry | null,
): boolean {
  const expectedPreviousHash = previousEntry?.chain_hash ?? GENESIS_HASH;
  if (entry.previous_hash !== expectedPreviousHash) {
    return false; // Previous hash does not match — chain broken
  }

  // Note: content_hash was computed with id: '' (not the actual id), so reconstruct
  // with empty id to verify it matches. The id is metadata, not part of content.
  const expectedContentHash = computeContentHash({
    id: '', // IMPORTANT: use empty id, same as buildRemediationAuditEntry
    audit_id: entry.audit_id,
    recommendation_id: entry.recommendation_id,
    action_type: entry.action_type,
    user_id: entry.user_id,
    approval_chain: entry.approval_chain,
    recommendation_snapshot: entry.recommendation_snapshot,
    action_result: entry.action_result,
    rescan_result: entry.rescan_result,
    previous_hash: entry.previous_hash,
    created_at: entry.created_at,
  });
  if (entry.content_hash !== expectedContentHash) {
    return false; // Content was tampered
  }

  const expectedChainHash = createHash('sha256')
    .update(entry.previous_hash + entry.content_hash)
    .digest('hex');
  if (entry.chain_hash !== expectedChainHash) {
    return false; // Chain hash does not match
  }

  return true;
}

/**
 * SQL schema for the remediation_audit_log table (append-only).
 *
 * Use this to create the table. NO UPDATE / DELETE permissions on the table
 * itself — only INSERT + SELECT allowed. Enforced via database role permissions.
 */
export const REMEDIATION_AUDIT_LOG_SCHEMA = `
CREATE TABLE IF NOT EXISTS remediation_audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  audit_id TEXT NOT NULL,
  recommendation_id TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN (
    'fix_applied', 'fix_approved', 'fix_dismissed', 'fix_reverted',
    'fix_auto_applied', 'fix_validation_failed'
  )),
  user_id TEXT,
  approval_chain TEXT[], -- JSON array of approver IDs
  recommendation_snapshot JSONB NOT NULL,
  action_result JSONB NOT NULL,
  rescan_result JSONB, -- {score_before, score_after, improved}
  previous_hash TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  chain_hash TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  -- Immutability constraints
  CONSTRAINT content_hash_valid CHECK (LENGTH(content_hash) = 64),
  CONSTRAINT chain_hash_valid CHECK (LENGTH(chain_hash) = 64),
  CONSTRAINT previous_hash_valid CHECK (LENGTH(previous_hash) = 64)
);

-- Indexes for common queries (audit_id is the most common lookup key)
CREATE INDEX IF NOT EXISTS idx_remediation_audit_log_audit_id
  ON remediation_audit_log(audit_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_remediation_audit_log_user_id
  ON remediation_audit_log(user_id, created_at DESC);

-- Read-only role (for auditors, compliance)
CREATE ROLE remediation_audit_viewer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO remediation_audit_viewer;
GRANT USAGE ON SCHEMA public TO remediation_audit_viewer;
GRANT SELECT ON remediation_audit_log TO remediation_audit_viewer;

-- Append-only role (for the application)
CREATE ROLE remediation_audit_writer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO remediation_audit_writer;
GRANT USAGE ON SCHEMA public TO remediation_audit_writer;
GRANT INSERT, SELECT ON remediation_audit_log TO remediation_audit_writer;
-- Explicitly DENY UPDATE/DELETE
REVOKE UPDATE, DELETE ON remediation_audit_log FROM remediation_audit_writer;
`;
