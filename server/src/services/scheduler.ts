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
import { ensureMonitoringPauseSchema, notPausedSql } from './monitoringPause.js';
import { ensureMonitorSettingsSchema, notifyMonitorEvent } from './monitorSettings.js';
import { queueFullMonitorAudit } from './monitorFullAudit.js';

import cron from "node-cron";
import type { ScheduledTask } from "node-cron";
import { randomInt } from "crypto";
import type { Client } from "pg";
import { createDatabaseClient, getPool } from "../services/postgresql.js";
import { enqueueAuditJob, cleanupStaleAuditJobs } from "../infra/queues/auditQueue.js";
import { emitBackboneEvent } from "./eventBackbone.js";
import { SCHEDULER_CONFIG, SYSTEM_CONFIG } from "../config/runtime.system.config.js";

/** SQL interval for a project's chosen auto-scan frequency (default weekly). */
const PROJECT_SCAN_INTERVAL_SQL = `CASE p.auto_scan_frequency
  WHEN 'daily' THEN INTERVAL '1 day'
  WHEN 'biweekly' THEN INTERVAL '14 days'
  WHEN 'monthly' THEN INTERVAL '30 days'
  ELSE INTERVAL '7 days' END`;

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
    // node-cron v4 stop()/destroy() return void | Promise<void>.
    // Wrap defensively so .catch() is always callable.
    const stopResult = task.stop();
    if (stopResult && typeof (stopResult as Promise<void>).catch === "function") {
      void (stopResult as Promise<void>).catch(() => undefined);
    }
    const destroyResult = task.destroy();
    if (destroyResult && typeof (destroyResult as Promise<void>).catch === "function") {
      void (destroyResult as Promise<void>).catch(() => undefined);
    }
  }
}

async function drainActiveCallbacks(): Promise<void> {
  if (activeCallbacks.size === 0) return;
  const callbacks = Array.from(activeCallbacks);
  await Promise.race([
    Promise.allSettled(callbacks),
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        resolve();
      }, SCHEDULER_SHUTDOWN_TIMEOUT_MS);
      // Allow the process to exit even if the drain timer is still pending.
      if (typeof timer === "object" && typeof (timer as NodeJS.Timeout).unref === "function") {
        (timer as NodeJS.Timeout).unref();
      }
    }),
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
  await ensureMonitoringPauseSchema();
  await ensureMonitorSettingsSchema();

  // Projects whose owner switched auto-scan on (Monitors page), on a paid
  // plan, not paused, and due by the frequency they picked.
  const { rows: projects } = await pool.query(`
    SELECT p.id, p.domain, p.org_id, p.auto_scan_frequency, p.auto_scan_last_run_at,
           u.id AS run_as_user, COALESCE(u.tier, 'observer') AS tier,
           w.id AS workspace_id
    FROM v1_projects p
    JOIN organizations o ON o.id = p.org_id
    JOIN users u ON u.id = o.owner_user_id
    LEFT JOIN LATERAL (
      SELECT id FROM workspaces WHERE organization_id = p.org_id ORDER BY created_at ASC LIMIT 1
    ) w ON TRUE
    WHERE COALESCE(p.auto_scan_enabled, FALSE) = TRUE
      AND COALESCE(u.tier, 'observer') IN ('alignment', 'signal', 'scorefix', 'agency')
      AND ${notPausedSql('u.id')}
      AND (
        p.auto_scan_last_run_at IS NULL
        OR p.auto_scan_last_run_at <= NOW() - (${PROJECT_SCAN_INTERVAL_SQL})
      )
    ORDER BY p.auto_scan_last_run_at ASC NULLS FIRST
    LIMIT 50
  `);

  if (projects.length === 0) return;

  const cappedProjects = projects.slice(0, Math.max(1, SYSTEM_CONFIG.bix.maxConcurrentScans));

  emitBackboneEvent("bix.tick.started", {
    source: "scheduler",
    candidateCount: projects.length,
    cappedCount: cappedProjects.length,
  });

  console.log(`[Scheduler] Project auto-scans due: ${cappedProjects.length}/${projects.length}`);

  for (const project of cappedProjects) {
    const url = project.domain.startsWith("http") ? project.domain : `https://${project.domain}`;
    try {
      if (!project.workspace_id) {
        console.warn(`[Scheduler] Project ${project.id} has no workspace; skipped`);
        continue;
      }
      // A project auto-scan is a full audit, so it is charged like one
      // (one monthly audit or pack credit, refunded if the audit fails).
      const queued = await queueFullMonitorAudit({
        userId: String(project.run_as_user),
        workspaceId: String(project.workspace_id),
        url,
        tier: String(project.tier),
        runKey: `project:${project.id}:${project.auto_scan_last_run_at ? new Date(project.auto_scan_last_run_at).toISOString() : "first"}`,
      });
      await pool.query(`UPDATE v1_projects SET auto_scan_last_run_at = NOW() WHERE id = $1`, [project.id]);

      await notifyMonitorEvent({
        userId: String(project.run_as_user),
        monitorType: "project_scan",
        eventType: queued.queued ? "project_auto_scan_queued" : "project_auto_scan_skipped",
        title: queued.queued ? `Auto-scan started for ${project.domain}` : `Auto-scan skipped for ${project.domain}`,
        message: queued.queued
          ? `A full audit of ${url} is running. It used ${queued.via === "pack_credit" ? "one pack credit" : "one monthly audit"}.`
          : `${queued.reason}. It will try again at the next scheduled time.`,
        url,
        important: !queued.queued,
        metadata: { projectId: project.id, jobId: queued.queued ? queued.jobId : null },
      });

      if (queued.queued) {
        emitBackboneEvent("bix.scan.enqueued", {
          source: "scheduler",
          userId: String(project.run_as_user),
          domain: project.domain,
          orgId: project.org_id,
        });
      }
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
 * Start the scheduler — acquires a dedicated advisory-lock client, then
 * registers cron jobs.  Only one Railway container can hold the lock at a
 * time; others enter standby.
 *
 * The same dedicated `Client` that acquires the lock is retained for the
 * entire leadership lifetime and used to release the lock on shutdown or
 * connection loss.
 */
export async function startScheduler(): Promise<void> {
  // Re-entry guard: already leader or in the process of starting.
  if (schedulerState === "leader" || schedulerState === "starting") {
    console.log("[Scheduler] Already running or starting; ignoring duplicate call.");
    return;
  }

  schedulerState = "starting";

  if (process.env.DISABLE_BACKGROUND_JOBS === "1") {
    console.log("[Scheduler] Background jobs disabled via DISABLE_BACKGROUND_JOBS");
    schedulerState = "idle";
    return;
  }

  // Acquire advisory lock via a dedicated client that is held for the
  // entire leadership lifetime.  The shared pool is used only for
  // ordinary data queries inside callbacks.
  let client: Client;
  try {
    client = createDatabaseClient("aivis-scheduler");
    await client.connect();
  } catch (err) {
    console.error("[Scheduler] Failed to connect dedicated client:", (err as Error)?.message || err);
    schedulerState = "idle";
    return;
  }

  let lockAcquired = false;
  try {
    const { rows } = await client.query(LOCK_ACQUIRE_SQL, [
      SCHEDULER_LOCK_NAMESPACE,
      SCHEDULER_LOCK_KEY,
    ]);
    lockAcquired = rows?.[0]?.acquired ?? false;
  } catch (err) {
    console.error("[Scheduler] Advisory lock query failed:", (err as Error)?.message || err);
    await client.end().catch(() => undefined);
    schedulerState = "idle";
    return;
  }

  if (!lockAcquired) {
    console.log("[Scheduler] Advisory lock held by another replica; entering standby.");
    await client.end().catch(() => undefined);
    schedulerState = "standby";
    return;
  }

  // Leadership acquired — pin the client and attach session guards.
  schedulerClient = client;
  attachSessionGuards(client);
  schedulerState = "leader";

  // Safety net: release lock on abnormal exit.  The primary shutdown
  // path is stopScheduler(), not beforeExit.
  process.on("beforeExit", () => {
    if (schedulerClient === client && schedulerState === "leader") {
      void releaseClient(client, true);
      schedulerClient = null;
      schedulerState = "idle";
    }
  });

  // ── Cron: 6-hour audit sweep ────────────────────────────────────────────
  const auditSweepTask = cron.schedule("0 */6 * * *", () => {
    const jitter = randomInt(0, Math.max(1, SCHEDULER_CONFIG.jitterMs));
    const timer = setTimeout(() => {
      pendingJitterTimers.delete(timer);
      trackCallback(
        enqueueAllProjectsForAudit().catch((err) => {
          console.error("[Scheduler] Audit sweep failed:", (err as Error)?.message || err);
          emitBackboneEvent("bix.error", {
            source: "scheduler",
            error: String((err as Error)?.message || err),
          });
        }),
      );
    }, jitter);
    pendingJitterTimers.add(timer);
  });

  // ── Cron: hourly stale-job cleanup ──────────────────────────────────────
  // A `failed` BullMQ event is a failed *attempt*, not a final outcome.
  // cleanupStaleAuditJobs() consults the Redis-backed retry budget before
  // marking a Postgres row as `failed`, so jobs that are still legitimately
  // retrying are left alone and do not trigger spurious user-facing
  // notifications or incidents.
  const cleanupTask = cron.schedule("0 * * * *", () => {
    trackCallback(
      cleanupStaleAuditJobs()
        .then(() => undefined)
        .catch((err: unknown) => {
          console.warn("[Scheduler] Stale job cleanup failed:", (err as Error)?.message || err);
        }),
    );
  });

  schedulerTasks.push(auditSweepTask, cleanupTask);
  console.log("[Scheduler] Cron scheduler started — leader (6h audit sweep, 1h stale cleanup)");
}

/**
 * Explicitly stop the scheduler: halt cron tasks, drain in-flight callbacks,
 * release the advisory lock, and close the dedicated client.
 *
 * Call this on SIGTERM / SIGINT rather than relying solely on beforeExit.
 */
export async function stopScheduler(): Promise<void> {
  if (schedulerState !== "leader" && schedulerState !== "starting") return;

  const wasLeader = schedulerState === "leader";
  schedulerState = "stopping";

  // 1. Stop all cron tasks and pending jitter timers.
  haltScheduledWork();

  // 2. Drain in-flight callbacks with a hard timeout.
  await drainActiveCallbacks();

  // 3. Release advisory lock + close dedicated client.
  const client = schedulerClient;
  schedulerClient = null;
  if (client) {
    await releaseClient(client, wasLeader);
  }

  schedulerState = "idle";
  console.log("[Scheduler] Scheduler stopped.");
}
