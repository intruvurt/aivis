/**
 * AiVIS Cite Ledger LAMs Supervisor, User Workflow Monitor
 *
 * Tracks REAL user workflow events (not synthetic test flows):
 *   - Stage-by-stage timing across the analysis pipeline
 *   - Stalled or abandoned workflows
 *   - Error patterns across workflow stages
 *   - Per-user workflow health
 *
 * Events flow in from Express middleware (injected at each pipeline stage),
 * then are persisted and aggregated here.
 *
 * This is NOT a session replay tool, it tracks pipeline health signals
 * tied to scan_id + user_id, not browser clicks.
 */

import { randomUUID } from 'crypto';
import { getPool } from '../../services/postgresql.js';
import type { UserWorkflowEvent, WorkflowStage } from '@aivis/shared-types';

// ─────────────────────────────────────────────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────────────────────────────────────────────

export async function bootstrapUserWorkflowMonitor(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS supervisor_workflow_events (
      id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id               UUID        NOT NULL,
      scan_id               TEXT,
      stage                 TEXT        NOT NULL,
      duration_ms           INT         NOT NULL DEFAULT 0,
      metadata              JSONB       NOT NULL DEFAULT '{}',
      completed_successfully BOOLEAN   NOT NULL DEFAULT TRUE,
      error_code            TEXT,
      recorded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_swe_user_id    ON supervisor_workflow_events(user_id);
    CREATE INDEX IF NOT EXISTS idx_swe_scan_id    ON supervisor_workflow_events(scan_id);
    CREATE INDEX IF NOT EXISTS idx_swe_stage      ON supervisor_workflow_events(stage);
    CREATE INDEX IF NOT EXISTS idx_swe_recorded   ON supervisor_workflow_events(recorded_at DESC);
  `);
}

// ─────────────────────────────────────────────────────────────────────────────
// Record a workflow event
// ─────────────────────────────────────────────────────────────────────────────

export async function recordWorkflowEvent(opts: {
  userId: string;
  scanId?: string;
  stage: WorkflowStage;
  durationMs: number;
  metadata?: Record<string, unknown>;
  completedSuccessfully?: boolean;
  errorCode?: string;
}): Promise<UserWorkflowEvent> {
  const id = randomUUID();
  const {
    userId,
    scanId,
    stage,
    durationMs,
    metadata = {},
    completedSuccessfully = true,
    errorCode,
  } = opts;

  const pool = getPool();
  const { rows } = await pool.query<{
    id: string;
    user_id: string;
    scan_id: string | null;
    stage: string;
    duration_ms: number;
    metadata: Record<string, unknown>;
    completed_successfully: boolean;
    error_code: string | null;
    recorded_at: Date;
  }>(
    `INSERT INTO supervisor_workflow_events
       (id, user_id, scan_id, stage, duration_ms, metadata, completed_successfully, error_code)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [id, userId, scanId ?? null, stage, durationMs, JSON.stringify(metadata), completedSuccessfully, errorCode ?? null],
  );

  const row = rows[0];
  return {
    id: row.id,
    userId: row.user_id,
    scanId: row.scan_id ?? undefined,
    stage: row.stage as WorkflowStage,
    durationMs: row.duration_ms,
    metadata: row.metadata,
    completedSuccessfully: row.completed_successfully,
    errorCode: row.error_code ?? undefined,
    recordedAt: row.recorded_at.toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Query helpers
// ─────────────────────────────────────────────────────────────────────────────

export async function getWorkflowEvents(scanId: string): Promise<UserWorkflowEvent[]> {
  const pool = getPool();
  const { rows } = await pool.query<{
    id: string;
    user_id: string;
    scan_id: string | null;
    stage: string;
    duration_ms: number;
    metadata: Record<string, unknown>;
    completed_successfully: boolean;
    error_code: string | null;
    recorded_at: Date;
  }>(
    `SELECT * FROM supervisor_workflow_events WHERE scan_id = $1 ORDER BY recorded_at ASC`,
    [scanId],
  );

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    scanId: r.scan_id ?? undefined,
    stage: r.stage as WorkflowStage,
    durationMs: r.duration_ms,
    metadata: r.metadata,
    completedSuccessfully: r.completed_successfully,
    errorCode: r.error_code ?? undefined,
    recordedAt: r.recorded_at.toISOString(),
  }));
}

export async function getUserWorkflowHealth(
  userId: string,
  sinceHours = 24,
): Promise<{
  totalWorkflows: number;
  completedWorkflows: number;
  failedWorkflows: number;
  averageDurationMs: number;
  stalledStages: string[];
  errorCodes: Record<string, number>;
}> {
  const pool = getPool();
  const since = new Date(Date.now() - sinceHours * 3_600_000).toISOString();

  const { rows } = await pool.query<{
    stage: string;
    completed_successfully: boolean;
    duration_ms: number;
    error_code: string | null;
  }>(
    `SELECT stage, completed_successfully, duration_ms, error_code
     FROM supervisor_workflow_events
     WHERE user_id = $1 AND recorded_at > $2`,
    [userId, since],
  );

  if (rows.length === 0) {
    return { totalWorkflows: 0, completedWorkflows: 0, failedWorkflows: 0, averageDurationMs: 0, stalledStages: [], errorCodes: {} };
  }

  const completed = rows.filter((r) => r.completed_successfully).length;
  const failed = rows.length - completed;
  const avgDuration = rows.reduce((acc, r) => acc + r.duration_ms, 0) / rows.length;

  // Stages with >50% failure rate in the window
  const stageCounts: Record<string, { total: number; failed: number }> = {};
  const errorCodes: Record<string, number> = {};

  for (const row of rows) {
    if (!stageCounts[row.stage]) stageCounts[row.stage] = { total: 0, failed: 0 };
    stageCounts[row.stage].total++;
    if (!row.completed_successfully) stageCounts[row.stage].failed++;
    if (row.error_code) errorCodes[row.error_code] = (errorCodes[row.error_code] ?? 0) + 1;
  }

  const stalledStages = Object.entries(stageCounts)
    .filter(([, s]) => s.total > 0 && s.failed / s.total > 0.5)
    .map(([stage]) => stage);

  return {
    totalWorkflows: rows.length,
    completedWorkflows: completed,
    failedWorkflows: failed,
    averageDurationMs: Math.round(avgDuration),
    stalledStages,
    errorCodes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage Timer, convenience for pipeline instrumentation
// Creates a start timestamp and returns a closer that records the event.
// ─────────────────────────────────────────────────────────────────────────────

export function startStageTimer(
  userId: string,
  scanId: string,
  stage: WorkflowStage,
): () => Promise<UserWorkflowEvent> {
  const startedAt = Date.now();

  return async (errorCode?: string) => {
    const durationMs = Date.now() - startedAt;
    return recordWorkflowEvent({
      userId,
      scanId,
      stage,
      durationMs,
      completedSuccessfully: !errorCode,
      errorCode,
    });
  };
}

