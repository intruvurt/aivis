/**
 * AiVIS Cite Ledger LAMs Supervisor, Consistency Monitor
 *
 * Tracks score drift across scans for the same entity / user.
 * A sudden jump or collapse in visibility, authority, or entity clarity scores
 * is a strong signal that LLM output has diverged from crawled reality.
 *
 * Design:
 *   - Reads the two most recent score snapshots for (userId, entityUrl)
 *   - Computes per-field delta and overall magnitude
 *   - Flags drift above threshold for review
 *   - Persists snapshots so historical drift can be queried
 */

import { getPool } from '../../services/postgresql.js';
import type { ScoreSnapshot, ConsistencyReport } from '@aivis/shared-types';

// ─────────────────────────────────────────────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────────────────────────────────────────────

export async function bootstrapConsistencyMonitor(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS supervisor_score_snapshots (
      id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      scan_id             TEXT        NOT NULL UNIQUE,
      user_id             UUID        NOT NULL,
      entity_url          TEXT        NOT NULL,
      visibility_score    FLOAT       NOT NULL DEFAULT 0,
      authority_score     FLOAT       NOT NULL DEFAULT 0,
      entity_clarity_score FLOAT      NOT NULL DEFAULT 0,
      captured_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_sss_user_entity
      ON supervisor_score_snapshots(user_id, entity_url, captured_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sss_scan_id
      ON supervisor_score_snapshots(scan_id);
  `);
}

// ─────────────────────────────────────────────────────────────────────────────
// Persist a score snapshot
// ─────────────────────────────────────────────────────────────────────────────

export async function persistScoreSnapshot(snapshot: ScoreSnapshot): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO supervisor_score_snapshots
       (scan_id, user_id, entity_url, visibility_score, authority_score, entity_clarity_score)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (scan_id) DO UPDATE SET
       visibility_score     = EXCLUDED.visibility_score,
       authority_score      = EXCLUDED.authority_score,
       entity_clarity_score = EXCLUDED.entity_clarity_score,
       captured_at          = NOW()`,
    [
      snapshot.scanId,
      snapshot.userId,
      snapshot.entityUrl,
      snapshot.visibilityScore,
      snapshot.authorityScore,
      snapshot.entityClarityScore,
    ],
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Retrieve the most recent baseline (previous scan for same user + entity)
// ─────────────────────────────────────────────────────────────────────────────

export async function getBaselineSnapshot(
  userId: string,
  entityUrl: string,
  excludeScanId: string,
): Promise<ScoreSnapshot | null> {
  const pool = getPool();
  const { rows } = await pool.query<{
    scan_id: string;
    user_id: string;
    entity_url: string;
    visibility_score: number;
    authority_score: number;
    entity_clarity_score: number;
    captured_at: Date;
  }>(
    `SELECT * FROM supervisor_score_snapshots
     WHERE user_id = $1 AND entity_url = $2 AND scan_id <> $3
     ORDER BY captured_at DESC
     LIMIT 1`,
    [userId, entityUrl, excludeScanId],
  );

  const row = rows[0];
  if (!row) return null;

  return {
    scanId: row.scan_id,
    userId: row.user_id,
    entityUrl: row.entity_url,
    visibilityScore: row.visibility_score,
    authorityScore: row.authority_score,
    entityClarityScore: row.entity_clarity_score,
    capturedAt: row.captured_at.toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Drift computation
// ─────────────────────────────────────────────────────────────────────────────

interface ScoreFields {
  visibilityScore: number;
  authorityScore: number;
  entityClarityScore: number;
}

function computeFieldDrift(baseline: ScoreFields, current: ScoreFields): {
  driftMagnitude: number;
  anomalousFields: string[];
  perFieldDelta: Record<string, number>;
} {
  const fields: Array<[keyof ScoreFields, string]> = [
    ['visibilityScore', 'visibility_score'],
    ['authorityScore', 'authority_score'],
    ['entityClarityScore', 'entity_clarity_score'],
  ];

  const perFieldDelta: Record<string, number> = {};
  const anomalousFields: string[] = [];
  let maxDrift = 0;

  for (const [key, label] of fields) {
    const baseVal = baseline[key] ?? 0;
    const curVal = current[key] ?? 0;
    // Normalize to 0-100 scale if scores are 0-1
    const scale = baseVal <= 1 && curVal <= 1 ? 100 : 1;
    const delta = Math.abs(curVal * scale - baseVal * scale) / 100;
    perFieldDelta[label] = Math.round(delta * 100) / 100;
    if (delta > maxDrift) maxDrift = delta;
    if (delta >= 0.15) anomalousFields.push(label); // field moved by ≥15 points
  }

  return {
    driftMagnitude: Math.round(maxDrift * 100) / 100,
    anomalousFields,
    perFieldDelta,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Main, run consistency check for a scan
// ─────────────────────────────────────────────────────────────────────────────

export async function runConsistencyCheck(
  current: ScoreSnapshot,
  driftThreshold: number,
): Promise<ConsistencyReport> {
  const baseline = await getBaselineSnapshot(
    current.userId,
    current.entityUrl,
    current.scanId,
  );

  if (!baseline) {
    // First scan for this entity, no baseline to compare
    return {
      scanId: current.scanId,
      entityUrl: current.entityUrl,
      baselineSnapshot: null,
      currentSnapshot: current,
      driftDetected: false,
      driftMagnitude: 0,
      anomalousFields: [],
      requiresReview: false,
    };
  }

  const { driftMagnitude, anomalousFields } = computeFieldDrift(baseline, current);
  const driftDetected = driftMagnitude >= driftThreshold;

  return {
    scanId: current.scanId,
    entityUrl: current.entityUrl,
    baselineSnapshot: baseline,
    currentSnapshot: current,
    driftDetected,
    driftMagnitude,
    anomalousFields,
    requiresReview: driftMagnitude >= driftThreshold * 1.5, // hard review above 1.5× threshold
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// History, retrieve all snapshots for an entity
// ─────────────────────────────────────────────────────────────────────────────

export async function getEntityScoreHistory(
  userId: string,
  entityUrl: string,
  limit = 30,
): Promise<ScoreSnapshot[]> {
  const pool = getPool();
  const { rows } = await pool.query<{
    scan_id: string;
    user_id: string;
    entity_url: string;
    visibility_score: number;
    authority_score: number;
    entity_clarity_score: number;
    captured_at: Date;
  }>(
    `SELECT * FROM supervisor_score_snapshots
     WHERE user_id = $1 AND entity_url = $2
     ORDER BY captured_at DESC
     LIMIT $3`,
    [userId, entityUrl, limit],
  );

  return rows.map((r) => ({
    scanId: r.scan_id,
    userId: r.user_id,
    entityUrl: r.entity_url,
    visibilityScore: r.visibility_score,
    authorityScore: r.authority_score,
    entityClarityScore: r.entity_clarity_score,
    capturedAt: r.captured_at.toISOString(),
  }));
}

