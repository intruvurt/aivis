/**
 * Law 8: Remediation Requires Accountability
 *
 * Never allow:
 *   AI suggested fix → Auto applied → Unknown outcome
 *
 * Every remediation generates:
 *   { before, after, reason, evidence, confidence, approved_by }
 *
 * Appended to audit_events permanently.
 * Immutable, chain-hashed, forensic-grade audit trail.
 */

import { createHash, randomBytes } from 'node:crypto';

export type AuditEventType =
  | 'remediation_suggested' // AI recommended a fix
  | 'remediation_approved' // Human approved the fix
  | 'remediation_applied' // Fix was applied (one-click or automated)
  | 'remediation_dismissed' // User skipped the fix
  | 'remediation_reverted' // Fix was undone after rescan showed regression
  | 'score_adjusted' // Score was manually adjusted (for disputes)
  | 'evidence_corrected' // Evidence was corrected by user
  | 'entity_merged' // Two entity IDs were merged
  | 'entity_collision_detected' // Alias collision with another entity
  | 'audit_rerun' // Audit was re-run to verify reproducibility
  | 'system_event'; // Internal system event

export interface AuditEvent {
  /** Immutable unique ID (ulid or uuid). */
  id: string;
  /** Audit being tracked. */
  audit_id: string;
  /** Type of event. */
  event_type: AuditEventType;
  /** Previous value (for fixes: the old state of the target). */
  previous_value?: Record<string, unknown>;
  /** New value (for fixes: the applied state). */
  new_value?: Record<string, unknown>;
  /** Why this event occurred. */
  reason?: string;
  /** Evidence supporting this decision (links to evidence bundle). */
  evidence_keys?: string[];
  /** Confidence level (0.0–1.0) for automated events. */
  confidence?: number;
  /** User who performed/approved the action (null for system events). */
  actor_id: string | null;
  /** For approval events: who approved. For applied events: who executed. */
  actor_role?: 'user' | 'admin' | 'system' | 'automation';
  /** Hash of the previous event (forms a chain). */
  previous_hash: string;
  /** SHA256 of this event's content (deterministic). */
  content_hash: string;
  /** SHA256(previous_hash + content_hash) — proof of order/integrity. */
  chain_hash: string;
  /** When this event occurred. */
  created_at: string; // ISO 8601
  /** Metadata (extra details, nested structures). */
  metadata?: Record<string, unknown>;
}

const GENESIS_HASH = '0'.repeat(64);

/**
 * Compute the immutable content hash for an audit event.
 * Deterministic: same input → same hash always.
 */
function computeEventContentHash(event: Omit<AuditEvent, 'chain_hash' | 'content_hash'>): string {
  const normalized = JSON.stringify(
    {
      audit_id: event.audit_id,
      event_type: event.event_type,
      previous_value: event.previous_value,
      new_value: event.new_value,
      reason: event.reason,
      evidence_keys: event.evidence_keys?.sort(),
      confidence: event.confidence,
      actor_id: event.actor_id,
      actor_role: event.actor_role,
      created_at: event.created_at,
    },
    Object.keys({
      audit_id: 1,
      event_type: 1,
      previous_value: 1,
      new_value: 1,
      reason: 1,
      evidence_keys: 1,
      confidence: 1,
      actor_id: 1,
      actor_role: 1,
      created_at: 1,
    }).sort(),
  );
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Build an immutable audit event with chain hashing.
 * Call this whenever something changes in an audit (remediation, rescan, evidence correction).
 */
export function buildAuditEvent(
  auditId: string,
  eventType: AuditEventType,
  actorId: string | null,
  opts: {
    previousValue?: Record<string, unknown>;
    newValue?: Record<string, unknown>;
    reason?: string;
    evidenceKeys?: string[];
    confidence?: number;
    actorRole?: 'user' | 'admin' | 'system' | 'automation';
    metadata?: Record<string, unknown>;
    previousEvent?: AuditEvent;
  },
): AuditEvent {
  const previousHash = opts.previousEvent?.chain_hash ?? GENESIS_HASH;
  const createdAt = new Date().toISOString();

  const contentHash = computeEventContentHash({
    id: '',
    audit_id: auditId,
    event_type: eventType,
    previous_value: opts.previousValue,
    new_value: opts.newValue,
    reason: opts.reason,
    evidence_keys: opts.evidenceKeys,
    confidence: opts.confidence,
    actor_id: actorId,
    actor_role: opts.actorRole,
    previous_hash: previousHash,
    created_at: createdAt,
  });

  const chainHash = createHash('sha256')
    .update(previousHash + contentHash)
    .digest('hex');

  return {
    id: `ev-${auditId}-${Date.now()}-${randomBytes(4).toString('hex')}`,
    audit_id: auditId,
    event_type: eventType,
    previous_value: opts.previousValue,
    new_value: opts.newValue,
    reason: opts.reason,
    evidence_keys: opts.evidenceKeys,
    confidence: opts.confidence,
    actor_id: actorId,
    actor_role: opts.actorRole,
    previous_hash: previousHash,
    content_hash: contentHash,
    chain_hash: chainHash,
    created_at: createdAt,
    metadata: opts.metadata,
  };
}

/**
 * Verify the integrity of an audit event.
 * Returns true if the chain_hash is correct (tamper-proof).
 */
export function verifyAuditEvent(event: AuditEvent, previousEvent: AuditEvent | null): boolean {
  const expectedPreviousHash = previousEvent?.chain_hash ?? GENESIS_HASH;
  if (event.previous_hash !== expectedPreviousHash) {
    return false; // Previous hash mismatch — chain broken
  }

  const expectedContentHash = computeEventContentHash({
    id: '',
    audit_id: event.audit_id,
    event_type: event.event_type,
    previous_value: event.previous_value,
    new_value: event.new_value,
    reason: event.reason,
    evidence_keys: event.evidence_keys,
    confidence: event.confidence,
    actor_id: event.actor_id,
    actor_role: event.actor_role,
    previous_hash: event.previous_hash,
    created_at: event.created_at,
  });

  if (event.content_hash !== expectedContentHash) {
    return false; // Content was tampered
  }

  const expectedChainHash = createHash('sha256')
    .update(event.previous_hash + event.content_hash)
    .digest('hex');

  if (event.chain_hash !== expectedChainHash) {
    return false; // Chain hash does not match
  }

  return true;
}

/**
 * SQL schema for audit_events (append-only, immutable, chain-hashed).
 */
export const AUDIT_EVENTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  audit_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'remediation_suggested', 'remediation_approved', 'remediation_applied',
    'remediation_dismissed', 'remediation_reverted', 'score_adjusted',
    'evidence_corrected', 'entity_merged', 'entity_collision_detected',
    'audit_rerun', 'system_event'
  )),
  previous_value JSONB,
  new_value JSONB,
  reason TEXT,
  evidence_keys TEXT[],
  confidence NUMERIC CHECK (confidence >= 0 AND confidence <= 1),
  actor_id TEXT,
  actor_role TEXT CHECK (actor_role IN ('user', 'admin', 'system', 'automation')),
  previous_hash TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  chain_hash TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  metadata JSONB,

  -- Immutability constraints
  CONSTRAINT content_hash_valid CHECK (LENGTH(content_hash) = 64),
  CONSTRAINT chain_hash_valid CHECK (LENGTH(chain_hash) = 64),
  CONSTRAINT previous_hash_valid CHECK (LENGTH(previous_hash) = 64)
);

-- Append-only: no UPDATE/DELETE
CREATE INDEX IF NOT EXISTS idx_audit_events_audit_id
  ON audit_events(audit_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_event_type
  ON audit_events(event_type);

CREATE INDEX IF NOT EXISTS idx_audit_events_actor_id
  ON audit_events(actor_id);

-- Read-only role (auditors, compliance, users)
CREATE ROLE audit_events_viewer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO audit_events_viewer;
GRANT USAGE ON SCHEMA public TO audit_events_viewer;
GRANT SELECT ON audit_events TO audit_events_viewer;

-- Append-only role (application)
CREATE ROLE audit_events_writer NOLOGIN;
GRANT CONNECT ON DATABASE aivis TO audit_events_writer;
GRANT USAGE ON SCHEMA public TO audit_events_writer;
GRANT INSERT, SELECT ON audit_events TO audit_events_writer;
REVOKE UPDATE, DELETE ON audit_events FROM audit_events_writer;
`;
