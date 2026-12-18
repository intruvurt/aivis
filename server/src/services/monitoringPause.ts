/**
 * Account-wide "Pause all monitoring" switch.
 *
 * While a user is paused, no background job re-scores their sites or spends AI
 * credits for them: scheduled rescans, competitor autopilot (including
 * auto-discovery and seed bootstrap), scheduled citation ranking jobs, brand
 * integrity monitoring, and project auto-scans all skip that user.
 *
 * Pausing does not touch any per-monitor setting or delete any data, so
 * resuming brings back exactly what was on before.
 */
import { getPool } from "./postgresql.js";

let schemaReady: Promise<void> | null = null;

export function ensureMonitoringPauseSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = getPool()
      .query(
        `CREATE TABLE IF NOT EXISTS user_monitoring_pauses (
           user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
           paused_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`,
      )
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

/**
 * SQL fragment that is true when the user in `userIdExpr` is NOT paused.
 * Call ensureMonitoringPauseSchema() before running a query that uses it.
 */
export function notPausedSql(userIdExpr: string): string {
  return `NOT EXISTS (SELECT 1 FROM user_monitoring_pauses ump WHERE ump.user_id = ${userIdExpr})`;
}

export async function getMonitoringPause(
  userId: string,
): Promise<{ paused: boolean; pausedAt: string | null }> {
  await ensureMonitoringPauseSchema();
  const { rows } = await getPool().query(
    `SELECT paused_at FROM user_monitoring_pauses WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  const pausedAt = rows[0]?.paused_at
    ? new Date(rows[0].paused_at).toISOString()
    : null;
  return { paused: Boolean(pausedAt), pausedAt };
}

export async function isMonitoringPaused(userId: string): Promise<boolean> {
  try {
    return (await getMonitoringPause(userId)).paused;
  } catch {
    // A read error must not crash a background loop; the SQL gates still apply.
    return false;
  }
}

export async function setMonitoringPaused(
  userId: string,
  paused: boolean,
): Promise<{ paused: boolean; pausedAt: string | null }> {
  await ensureMonitoringPauseSchema();
  const pool = getPool();
  if (paused) {
    await pool.query(
      `INSERT INTO user_monitoring_pauses (user_id, paused_at)
       VALUES ($1, NOW())
       ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    // Stop in-process citation timers now so nothing fires before the next tick.
    try {
      const { listScheduledJobs, stopJobTimer } = await import(
        "./citationScheduler.js"
      );
      const jobs = await listScheduledJobs(userId);
      for (const job of jobs) stopJobTimer(job.id);
    } catch {
      /* executeJob re-checks the pause, so this is only a fast path */
    }
  } else {
    await pool.query(`DELETE FROM user_monitoring_pauses WHERE user_id = $1`, [
      userId,
    ]);
    try {
      const { listScheduledJobs, startJobTimer } = await import(
        "./citationScheduler.js"
      );
      const jobs = await listScheduledJobs(userId);
      for (const job of jobs) if (job.is_active) startJobTimer(job);
    } catch {
      /* timers come back on the next API restart at the latest */
    }
  }
  return getMonitoringPause(userId);
}

/** Counts of the monitors that are switched on for this user. */
export async function getActiveMonitorCounts(
  userId: string,
): Promise<Record<string, number>> {
  const pool = getPool();
  const count = async (sql: string): Promise<number> => {
    try {
      const { rows } = await pool.query(sql, [userId]);
      return Number(rows[0]?.n || 0);
    } catch {
      return 0;
    }
  };
  const [scheduledRescans, competitors, citationJobs, brandIntegrity, projectAutoScans] =
    await Promise.all([
      count(`SELECT COUNT(*) AS n FROM scheduled_rescans WHERE user_id = $1 AND enabled = TRUE`),
      count(`SELECT COUNT(*) AS n FROM competitor_tracking WHERE user_id = $1 AND monitoring_enabled = TRUE`),
      count(`SELECT COUNT(*) AS n FROM citation_scheduled_jobs WHERE user_id = $1 AND is_active = TRUE`),
      count(`SELECT COUNT(*) AS n FROM brand_integrity_configs WHERE user_id = $1 AND monitoring_enabled = TRUE`),
      count(
        `SELECT COUNT(*) AS n FROM v1_projects p
           JOIN organizations o ON o.id = p.org_id
          WHERE o.owner_user_id = $1 AND COALESCE(p.auto_scan_enabled, FALSE) = TRUE`,
      ),
    ]);
  return { scheduledRescans, competitors, citationJobs, brandIntegrity, projectAutoScans };
}
