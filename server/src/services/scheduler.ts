/**
 * Scheduler + Event Engine
 *
 * Cron-based audit scheduling for active projects with auto-scan enabled.
 * Webhook event handlers for GitHub PR merged → re-audit, deploy hooks → re-scan.
 *
 * The 6-hour sweep only processes projects that:
 *  1. Belong to an Alignment+ tier owner
 *  2. Have auto_scan_enabled = TRUE on the project row
 * This prevents surprise rescans for users who never opted in.
 *
 * A Postgres advisory lock ensures only one Railway container runs the cron sweep,
 * preventing duplicate audit enqueues when multiple automation-worker replicas are active.
 */
import cron from "node-cron";
import type { ScheduledTask } from "node-cron";
import { randomInt } from "crypto";
import type { Client } from "pg";
import { createDatabaseClient, getPool } from "../services/postgresql.js";
import { enqueueAuditJob } from "../infra/queues/auditQueue.js";
import { emitBackboneEvent } from "./eventBackbone.js";
import { SCHEDULER_CONFIG, SYSTEM_CONFIG } from "../config/runtime.system.config.js";

// PostgreSQL session advisory locks are scoped to one connection. The scheduler
// keeps this client pinned for the entire leadership lifetime; the shared pool is
// used only for ordinary audit data queries.
const SCHEDULER_LOCK_NAMESPACE = 0x41495649; // 1095325257
const SCHEDULER_LOCK_KEY = 1;
const LOCK_ACQUIRE_SQL = "SELECT pg_try_advisory_lock($1, $2) AS acquired";
const LOCK_RELEASE_SQL = "SELECT pg_advisory_unlock($1, $2) AS released";
const SCHEDULER_SHUTDOWN_TIMEOUT_MS = 5_000;

type SchedulerState = "idle" | "starting" | "leader" | "standby" | "stopping";

let schedulerState: SchedulerState = "idle";
let schedulerClient: Client | null = null;
let schedulerTasks: ScheduledTask[] = [];
let pendingJitterTimers = new Set<NodeJS.Timeout>();
let activeCallbacks = new Set<Promise<void>>();
let startPromise: Promise<void> | null = null;
let stopPromise: Promise<void> | null = null;

function isSchedulerLeader(): boolean {
  return schedulerState === "leader" && schedulerClient !== null;
}

function haltScheduledWork(): void {
  for (const timer of pendingJitterTimers) {
    clearTimeout(timer);
  }
  pendingJitterTimers.clear();

  const tasks = schedulerTasks;
  schedulerTasks = [];
  for (const task of tasks) {
    // node-cron's non-fork tasks stop synchronously, but keep the call defensive
    // for the public API's Promise-returning contract.
    void task.stop().catch(() => undefined);
    void task.destroy().catch(() => undefined);
  }
}

async function drainActiveCallbacks(): Promise<void> {
  if (activeCallbacks.size === 0) return;
  const callbacks = Array.from(activeCallbacks);
  await Promise.race([
    Promise.allSettled(callbacks),
    new Promise<void>((resolve) =>
      setTimeout(() => {
        clearTimeout(timer);
        resolve();
      }, SCHEDULER_SHUTDOWN_TIMEOUT_MS),
    ),
  ]);
  for (const callback of callbacks) {
    activeCallbacks.delete(callback);
  }
}

function trackCallback(callback: Promise<void>): void {
  const tracked = callback
    .catch((err: unknown) => {
      console.error("[Scheduler] Background callback failed:", err);
    })
    .finally(() => {
      activeCallbacks.delete(tracked);
    });
  activeCallbacks.add(tracked);
}

async function releaseClient(client: Client, unlock: boolean): Promise<void> {
  if (unlock) {
    try {
      await client.query(LOCK_RELEASE_SQL, [
        SCHEDULER_LOCK_NAMESPACE,
        SCHEDULER_LOCK_KEY,
      ]);
    } catch (err) {
      // A disconnected session has already released the advisory lock. Do not
      // mask the original shutdown reason with a redundant unlock failure.
      console.warn("[Scheduler] Advisory unlock failed:", (err as Error)?.message || err);
    }
  }

  try {
    await client.end();
  } catch (err) {
    console.warn("[Scheduler] Dedicated connection shutdown failed:", (err as Error)?.message || err);
  }
}

async function loseLeadership(reason: string, client: Client): Promise<void> {
  if (schedulerState !== "leader" && schedulerState !== "starting") return;
  const wasLeader = schedulerState === "leader";
  console.error(`[Scheduler] Leadership lost: ${reason}`);
  schedulerState = "stopping";
  haltScheduledWork();
  if (schedulerClient === client) schedulerClient = null;
  await releaseClient(client, wasLeader);
  await drainActiveCallbacks();
  schedulerState = "idle";
}

function attachSessionGuards(client: Client): void {
  client.on("error", (err: Error) => {
    if (schedulerClient === client) {
      void loseLeadership(`PostgreSQL connection error: ${err.message}`, client);
    }
  });
  client.on("end", () => {
    if (schedulerClient === client && schedulerState !== "stopping") {
      void loseLeadership("PostgreSQL session ended unexpectedly", client);
    }
  });
}

/**
 * Enqueue audits for projects that opted in AND whose owner meets the tier gate.
 */
async function enqueueAllProjectsForAudit(): Promise<void> {
  if (!SYSTEM_CONFIG.bix.enabled) return;
  const pool = getPool();

  // Only process projects where:
  //   - auto_scan_enabled is explicitly true
  //   - the project owner is on alignment/signal/scorefix tier (not observer)
  //   - the project hasn't been audited in the last 6 hours
  const { rows: projects } = await pool.query(`
    SELECT p.id, p.domain, p.org_id
    FROM v1_projects p
    JOIN organizations o ON o.id = p.org_id
    JOIN users u ON u.id = o.owner_user_id
    WHERE COALESCE(p.auto_scan_enabled, FALSE) = TRUE
      AND COALESCE(u.tier, 'observer') IN ('alignment', 'signal', 'scorefix')
      AND NOT EXISTS (
        SELECT 1 FROM v1_audits a
        WHERE a.project_id = p.id
          AND a.created_at > NOW() - INTERVAL '6 hours'
      )
    ORDER BY p.created_at ASC
    LIMIT 50
  `);

  if (projects.length === 0) return;

  const cappedProjects = projects.slice(0, Math.max(1, SYSTEM_CONFIG.bix.maxConcurrentScans));

  emitBackboneEvent("bix.tick.started", {
    source: "scheduler",
    candidateCount: projects.length,
    cappedCount: cappedProjects.length,
  });

  console.log(`[Scheduler] Enqueuing audits for ${cappedProjects.length}/${projects.length} projects`);

  for (const project of cappedProjects) {
    try {
      // Find a user in this org to run the audit as
      const { rows: members } = await pool.query(
        `SELECT u.id FROM users u
         JOIN organizations o ON o.owner_user_id = u.id
         WHERE o.id = $1
         LIMIT 1`,
        [project.org_id],
      );

      if (!members.length) continue;

      await enqueueAuditJob({
        url: project.domain.startsWith("http")
          ? project.domain
          : `https://${project.domain}`,
        userId: members[0].id,
        priority: "normal",
      });

      emitBackboneEvent("bix.scan.enqueued", {
        source: "scheduler",
        userId: members[0].id,
        domain: project.domain,
        orgId: project.org_id,
      });
    } catch (err: any) {
      console.warn(
        `[Scheduler] Failed to enqueue audit for project ${project.id}: ${err.message}`,
      );
      emitBackboneEvent("bix.error", {
        source: "scheduler",
        domain: project.domain,
        error: String(err?.message || err),
      });
    }
  }
}

/**
 * Handle GitHub PR merged event - triggers re-audit for the project.
 */
export async function handlePRMerged(payload: {
  projectId: string;
  prUrl: string;
  mergedBy?: string;
}): Promise<void> {
  const pool = getPool();

  // Update PR status
  await pool.query(
    `UPDATE v1_pull_requests SET status = 'merged', updated_at = NOW()
     WHERE pr_url = $1`,
    [payload.prUrl],
  );

  // Find the project and trigger re-audit
  const { rows } = await pool.query(
    `SELECT p.id, p.domain, p.org_id FROM v1_projects p WHERE p.id = $1`,
    [payload.projectId],
  );
  if (!rows.length) return;

  const project = rows[0];

  // Find org owner
  const { rows: members } = await pool.query(
    `SELECT u.id FROM users u
     JOIN organizations o ON o.owner_user_id = u.id
     WHERE o.id = $1
     LIMIT 1`,
    [project.org_id],
  );
  if (!members.length) return;

  console.log(
    `[Scheduler] PR merged for project ${project.id} - triggering re-audit`,
  );

  await enqueueAuditJob({
    url: project.domain.startsWith("http")
      ? project.domain
      : `https://${project.domain}`,
    userId: members[0].id,
    priority: "high",
  });
}

/**
 * Handle deploy hook - triggered by Railway/Vercel deploy webhooks.
 */
export async function handleDeployHook(payload: {
  domain: string;
  source: string;
}): Promise<void> {
  const pool = getPool();

  // Find matching project by domain
  const { rows: projects } = await pool.query(
    `SELECT p.id, p.domain, p.org_id FROM v1_projects p
     WHERE p.domain = $1 OR p.domain = $2`,
    [payload.domain, payload.domain.replace(/^https?:\/\//, "")],
  );
  if (!projects.length) return;

  for (const project of projects) {
    const { rows: members } = await pool.query(
      `SELECT u.id FROM users u
       JOIN organizations o ON o.owner_user_id = u.id
       WHERE o.id = $1
       LIMIT 1`,
      [project.org_id],
    );
    if (!members.length) continue;

    console.log(
      `[Scheduler] Deploy hook (${payload.source}) for ${project.domain} - triggering re-scan`,
    );

    await enqueueAuditJob({
      url: project.domain.startsWith("http")
        ? project.domain
        : `https://${project.domain}`,
      userId: members[0].id,
      priority: "high",
    });
  }
}

/**
 * Start the scheduler - all cron jobs.
 * Respects DISABLE_BACKGROUND_JOBS env var like all other loops.
 * Uses a Postgres advisory lock so only one Railway container runs the cron sweep,
 * preventing duplicate audit enqueues when multiple automation-worker replicas are active.
 * The lock is acquired via a dedicated client connection that is held for the
 * lifetime of the scheduler leadership; it is released on shutdown or when the
 * connection is lost.
 */
export async function startScheduler(): Promise<void> {
  // Acquire advisory lock via a direct pool query; if another replica holds it,
  // we skip starting the scheduler and log a standby event.
  const { rows } = await getPool().query(
    `SELECT pg_try_advisory_lock(${SCHEDULER_ADVISORY_KEY}) AS acquired`,
  );
  const granted = rows?.[0]?.acquired ?? false;
  if (!granted) {
    console.log(
      "[Scheduler] Advisory lock already held by another replica; skipping scheduler start.",
    );
    return;
  }
  // Release the lock on process exit so another replica can acquire it next time.
  process.on("beforeExit", async () => {
    try {
      await getPool().query(
        `SELECT pg_advisory_unlock(${SCHEDULER_ADVISORY_KEY})`,
      );
    } catch { }
  });
  if (process.env.DISABLE_BACKGROUND_JOBS === "1") {
    console.log(
      "[Scheduler] Background jobs disabled via DISABLE_BACKGROUND_JOBS",
    );
    // Still release the lock since we're not running the scheduler.
    await getPool().query(
      `SELECT pg_advisory_unlock(${SCHEDULER_ADVISORY_KEY})`,
    );
    return;
  }
  schedulerStarted = true;

  // Run full project audit sweep every 6 hours
  cron.schedule("0 */6 * * *", () => {
    const jitter = randomInt(0, Math.max(1, SCHEDULER_CONFIG.jitterMs));
    setTimeout(() => {
      enqueueAllProjectsForAudit().catch((err) => {
        console.error("[Scheduler] Audit sweep failed:", err.message);
        emitBackboneEvent("bix.error", {
          source: "scheduler",
          error: String(err?.message || err),
        });
      });
    }, jitter);
  });

  // Clean up stale audit jobs every hour
  cron.schedule("0 * * * *", async () => {
    try {
      const pool = getPool();
      // Mark stale queued audits as failed after 15 minutes
      await pool.query(`
        UPDATE v1_audits
        SET status = 'failed',
            updated_at = NOW()
        WHERE status = 'queued'
          AND COALESCE(updated_at, created_at) < NOW() - INTERVAL '15 minutes'
      `);

      // Mark stale running audits as failed after 30 minutes
      await pool.query(`
        UPDATE v1_audits
        SET status = 'failed',
            updated_at = NOW()
        WHERE status = 'running'
          AND COALESCE(updated_at, created_at) < NOW() - INTERVAL '30 minutes'
      `);
    } catch (err: any) {
      console.warn("[Scheduler] Stale job cleanup failed:", err.message);
    }
  });

  console.log(
    "[Scheduler] Cron scheduler started (6h audit sweep, 1h stale cleanup)",
  );
}
