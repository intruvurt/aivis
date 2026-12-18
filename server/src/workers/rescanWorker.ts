/**
 * Rescan Queue Worker, BullMQ consumer for scheduled-rescans queue.
 *
 * Consumes jobs produced by scheduledRescanService (via enqueueRescanJob) and
 * executes them with full retry semantics, backoff, and observability.
 *
 * Concurrency is controlled by RESCAN_WORKER_CONCURRENCY (default 4).
 *
 * On tier downgrade the schedule is disabled so future jobs are never enqueued.
 * On 'once' frequency the schedule is disabled after the job completes.
 */

import { isMonitoringPaused } from '../services/monitoringPause.js';
import { Worker, type Job } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import { hasFeatureAccess } from '../middleware/featureGate.js';
import { getPool } from '../services/postgresql.js';
import {
  markQueueHeartbeat,
  observeQueueJobCompleted,
  observeQueueJobFailed,
  observeQueueJobStart,
} from '../services/queueObservability.js';
import type { RescanJobData } from '../infra/queues/rescanQueue.js';

const FREQUENCY_MS: Record<string, number> = {
  daily: 86_400_000,
  weekly: 604_800_000,
  monthly: 2_592_000_000,
  once: 0,
};

type AnalyzeInternally = (userId: string, workspaceId: string, url: string) => Promise<string | null>;

let rescanWorkerInstance: Worker<RescanJobData> | null = null;

async function processRescanJob(
  job: Job<RescanJobData>,
  analyzeInternally: AnalyzeInternally,
): Promise<void> {
  const { rescanId, userId, workspaceId, url, tier, frequency } = job.data;
  const pool = getPool();

  // The owner paused all monitoring: skip without spending an audit.
  if (await isMonitoringPaused(userId)) {
    console.log(`[rescanWorker] Skipped rescanId=${rescanId}: monitoring paused for user`);
    return;
  }

  // Re-verify tier access at execution time, tier may have changed since enqueue
  if (!hasFeatureAccess(tier, 'scheduledRescans')) {
    await pool.query(
      `UPDATE scheduled_rescans SET enabled = FALSE, updated_at = NOW() WHERE id = $1`,
      [rescanId],
    );
    // Do not throw, this is expected on tier downgrade; no retry needed
    return;
  }

  let auditId: string | null = null;
  try {
    auditId = await analyzeInternally(userId, workspaceId, url);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[rescanWorker] analyzeInternally failed for rescanId=${rescanId}: ${msg}`);
    throw err; // Let BullMQ apply retry backoff
  }

  const now = new Date();

  if (frequency === 'once') {
    // One-shot: disable the schedule after execution
    await pool.query(
      `UPDATE scheduled_rescans
         SET enabled = FALSE,
             last_run_at = $1,
             last_audit_id = $2,
             updated_at = NOW()
         WHERE id = $3`,
      [now.toISOString(), auditId, rescanId],
    );
    return;
  }

  const intervalMs = FREQUENCY_MS[frequency] ?? FREQUENCY_MS.weekly;
  const nextRunAt = new Date(now.getTime() + intervalMs);

  await pool.query(
    `UPDATE scheduled_rescans
       SET last_run_at = $1,
           last_audit_id = $2,
           next_run_at = $3,
           updated_at = NOW()
       WHERE id = $4`,
    [now.toISOString(), auditId, nextRunAt.toISOString(), rescanId],
  );
}

export function startRescanQueueWorker(analyzeInternally: AnalyzeInternally): void {
  if (rescanWorkerInstance) return; // Already running

  const connection = getBullMQConnection();
  if (!connection) {
    console.warn('[rescanWorker] Redis unavailable, rescan queue worker not started');
    return;
  }

  const concurrency = Math.max(1, parseInt(process.env.RESCAN_WORKER_CONCURRENCY ?? '4', 10));

  rescanWorkerInstance = new Worker<RescanJobData>(
    'scheduled-rescans',
    (job) => processRescanJob(job, analyzeInternally),
    {
      connection,
      concurrency,
      autorun: true,
    },
  );

  // Single source of truth for queue metrics. Each BullMQ lifecycle event
  // produces exactly one observability mutation; do NOT also observe inside
  // the processor (would double-count `completed` and `failed`).
  rescanWorkerInstance.on('active', (job) => {
    markQueueHeartbeat('scheduled-rescans', 'rescan-worker');
    observeQueueJobStart('scheduled-rescans', 'rescan-worker', job);
  });

  rescanWorkerInstance.on('completed', (job) => {
    observeQueueJobCompleted('scheduled-rescans', 'rescan-worker', job);
    console.info(`[rescanWorker] job completed: ${job.id} rescanId=${job.data.rescanId}`);
  });

  rescanWorkerInstance.on('failed', (job, err) => {
    observeQueueJobFailed('scheduled-rescans', 'rescan-worker', err, job);
    const id = job?.id ?? 'unknown';
    const rescanId = job?.data?.rescanId ?? 'unknown';
    console.error(`[rescanWorker] job failed: ${id} rescanId=${rescanId} err=${err.message}`);
  });

  console.info(`[rescanWorker] started (concurrency=${concurrency})`);
}

export async function stopRescanQueueWorker(): Promise<void> {
  if (!rescanWorkerInstance) return;
  try {
    await rescanWorkerInstance.close();
  } finally {
    rescanWorkerInstance = null;
    console.info('[rescanWorker] stopped');
  }
}
