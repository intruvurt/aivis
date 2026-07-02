/**
 * AiVIS Cite Ledger LAMs Supervisor, Immutable Audit Trail
 *
 * Every supervisor event is written to `supervisor_audit_log` with:
 *   - SHA-256 integrity hash of the payload
 *   - Backward link to the previous entry (hash chain)
 *
 * Entries are NEVER updated or deleted, the chain is the proof.
 * Reads are provided for verification and investigation only.
 */

import { createHash, randomUUID } from 'crypto';
import { getPool } from '../../services/postgresql.js';
import type { AuditEntry, AuditEventType } from '@aivis/shared-types';

// ─────────────────────────────────────────────────────────────────────────────
// Bootstrap, called once at server startup (idempotent)
// ─────────────────────────────────────────────────────────────────────────────

export async function bootstrapAuditTrail(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS supervisor_audit_log (
      id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      scan_id          TEXT        NOT NULL,
      user_id          UUID        NOT NULL,
      event_type       TEXT        NOT NULL,
      payload          JSONB       NOT NULL DEFAULT '{}',
      integrity_hash   TEXT        NOT NULL,
      previous_entry_id UUID       REFERENCES supervisor_audit_log(id),
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_sal_scan_id   ON supervisor_audit_log(scan_id);
    CREATE INDEX IF NOT EXISTS idx_sal_user_id   ON supervisor_audit_log(user_id);
    CREATE INDEX IF NOT EXISTS idx_sal_event_type ON supervisor_audit_log(event_type);
    CREATE INDEX IF NOT EXISTS idx_sal_created_at ON supervisor_audit_log(created_at DESC);
  `);
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

function hashPayload(payload: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** Returns the id of the most recent entry for this scan (for chaining). */
async function getLastEntryId(scanId: string): Promise<string | null> {
  const pool = getPool();
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM supervisor_audit_log WHERE scan_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [scanId],
  );
  return rows[0]?.id ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Write, the only mutation allowed
// ─────────────────────────────────────────────────────────────────────────────

export async function writeAuditEntry(
  scanId: string,
  userId: string,
  eventType: AuditEventType,
  payload: Record<string, unknown>,
): Promise<AuditEntry> {
  const id = randomUUID();
  const integrityHash = hashPayload(payload);
  const previousEntryId = await getLastEntryId(scanId);

  const pool = getPool();
  const { rows } = await pool.query<{
    id: string;
    scan_id: string;
    user_id: string;
    event_type: string;
    payload: Record<string, unknown>;
    integrity_hash: string;
    previous_entry_id: string | null;
    created_at: Date;
  }>(
    `INSERT INTO supervisor_audit_log
       (id, scan_id, user_id, event_type, payload, integrity_hash, previous_entry_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [id, scanId, userId, eventType, JSON.stringify(payload), integrityHash, previousEntryId],
  );

  const row = rows[0];
  return {
    id: row.id,
    scanId: row.scan_id,
    userId: row.user_id,
    eventType: row.event_type as AuditEventType,
    payload: row.payload,
    integrityHash: row.integrity_hash,
    previousEntryId: row.previous_entry_id ?? undefined,
    createdAt: row.created_at.toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Read, for investigation / verification only
// ─────────────────────────────────────────────────────────────────────────────

export async function getAuditTrail(scanId: string): Promise<AuditEntry[]> {
  const pool = getPool();
  const { rows } = await pool.query<{
    id: string;
    scan_id: string;
    user_id: string;
    event_type: string;
    payload: Record<string, unknown>;
    integrity_hash: string;
    previous_entry_id: string | null;
    created_at: Date;
  }>(
    `SELECT * FROM supervisor_audit_log WHERE scan_id = $1 ORDER BY created_at ASC`,
    [scanId],
  );

  return rows.map((row) => ({
    id: row.id,
    scanId: row.scan_id,
    userId: row.user_id,
    eventType: row.event_type as AuditEventType,
    payload: row.payload,
    integrityHash: row.integrity_hash,
    previousEntryId: row.previous_entry_id ?? undefined,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function getUserAuditTrail(userId: string, limit = 100): Promise<AuditEntry[]> {
  const pool = getPool();
  const { rows } = await pool.query<{
    id: string;
    scan_id: string;
    user_id: string;
    event_type: string;
    payload: Record<string, unknown>;
    integrity_hash: string;
    previous_entry_id: string | null;
    created_at: Date;
  }>(
    `SELECT * FROM supervisor_audit_log WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, limit],
  );

  return rows.map((row) => ({
    id: row.id,
    scanId: row.scan_id,
    userId: row.user_id,
    eventType: row.event_type as AuditEventType,
    payload: row.payload,
    integrityHash: row.integrity_hash,
    previousEntryId: row.previous_entry_id ?? undefined,
    createdAt: row.created_at.toISOString(),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Verification, re-hash payload and compare stored hash (tamper detection)
// ─────────────────────────────────────────────────────────────────────────────

export function verifyAuditEntry(entry: AuditEntry): boolean {
  return hashPayload(entry.payload) === entry.integrityHash;
}

/** Verifies the full chain for a scan. Returns any broken links. */
export async function verifyAuditChain(scanId: string): Promise<{
  valid: boolean;
  brokenAt?: string;
  totalEntries: number;
}> {
  const entries = await getAuditTrail(scanId);
  for (let i = 0; i < entries.length; i++) {
    if (!verifyAuditEntry(entries[i])) {
      return { valid: false, brokenAt: entries[i].id, totalEntries: entries.length };
    }
    if (i > 0 && entries[i].previousEntryId !== entries[i - 1].id) {
      return { valid: false, brokenAt: entries[i].id, totalEntries: entries.length };
    }
  }
  return { valid: true, totalEntries: entries.length };
}

