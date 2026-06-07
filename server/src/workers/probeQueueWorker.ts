/**
 * workers/probeQueueWorker.ts — BullMQ worker for Perplexity probes
 *
 * Consumes probe tasks from Redis queue and executes via PerplexityProbeService.
 * Handles retries, dead-letter, and telemetry integration.
 */

import { Queue, Worker } from 'bullmq';
import { getRedis } from '../infra/redis.js';
import { perplexityProbeService } from '../telemetry/perplexityProbeService.js';
import {
  ProbeQueueJob,
  ProbePresenceInput,
  ProbePersistenceInput,
} from '../telemetry/types.js';

const redis = getRedis();
if (!redis) {
  console.warn('[ProbeQueue] Redis unavailable; probe queue disabled');
}

const probeQueue = redis
  ? new Queue<ProbeQueueJob>('probe-queue', {
      connection: {
        host: process.env.REDIS_HOST || 'localhost',
        port: Number(process.env.REDIS_PORT || 6379),
      },
    })
  : null;

let workerRunning = false;

/**
 * Process a single probe job
 */
async function processProbeJob(job: any): Promise<unknown> {
  const { id, type, input, scanId, maxRetries } = job.data;

  try {
    console.log(
      `[ProbeQueueWorker] Processing ${type} probe (job_id=${id}, scan_id=${scanId})`,
    );

    let result;
    if (type === 'presence') {
      result = await perplexityProbeService.probePresence(
        input as ProbePresenceInput,
        { scanId },
      );
    } else if (type === 'persistence') {
      result = await perplexityProbeService.probePersistence(
        input as ProbePersistenceInput,
        { scanId },
      );
    } else {
      throw new Error(`Unknown probe type: ${type}`);
    }

    console.log(
      `[ProbeQueueWorker] ${type} probe succeeded (telemetry_id=${result.telemetry_id})`,
    );

    return result;
  } catch (err: any) {
    const attemptsMade = job.attemptsMade || 0;
    const isLastAttempt = attemptsMade >= (maxRetries || 3);

    if (!isLastAttempt) {
      console.warn(
        `[ProbeQueueWorker] ${type} probe failed (attempt ${attemptsMade} of ${maxRetries}), will retry`,
        { error: String(err) },
      );
      throw err; // BullMQ will retry
    }

    console.error(
      `[ProbeQueueWorker] ${type} probe exhausted retries (job_id=${id})`,
      { error: String(err) },
    );

    // Send to dead-letter queue
    await sendToDeadLetter(job.data, String(err));
    throw err;
  }
}

/**
 * Send failed job to dead-letter queue
 */
async function sendToDeadLetter(jobData: ProbeQueueJob, reason: string) {
  try {
    if (!redis) return;
    const dlqKey = 'probe-queue:dlq';
    await redis.lpush(
      dlqKey,
      JSON.stringify({
        ...jobData,
        dlq_reason: reason,
        dlq_timestamp: new Date().toISOString(),
      }),
    );
    await redis.ltrim(dlqKey, 0, 1000); // Keep last 1000 DLQ items
  } catch (dlqErr) {
    console.warn('[ProbeQueueWorker] DLQ send failed:', String(dlqErr));
  }
}

/**
 * Start the probe queue worker
 */
let probeWorker: Worker<ProbeQueueJob> | null = null;

export function startProbeQueueWorker() {
  if (!probeQueue) {
    console.log('[ProbeQueueWorker] Disabled (Redis unavailable)');
    return;
  }

  if (workerRunning) return;
  workerRunning = true;

  probeWorker = new Worker<ProbeQueueJob>('probe-queue', processProbeJob, {
    connection: {
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT || 6379),
    },
    concurrency: 1,
  });

  probeWorker.on('active', (job) => {
    console.log(`[ProbeQueueWorker] Job ${job.id} started`);
  });

  probeWorker.on('completed', (job, result) => {
    console.log(`[ProbeQueueWorker] Job ${job.id} completed`);
  });

  probeWorker.on('failed', (job, err) => {
    if (job) {
      console.error(`[ProbeQueueWorker] Job ${job.id} failed:`, String(err));
    } else {
      console.error(`[ProbeQueueWorker] Worker failed:`, String(err));
    }
  });

  console.log('[ProbeQueueWorker] Started (concurrency=1)');
}

/**
 * Stop the probe queue worker
 */
export function stopProbeQueueWorker() {
  if (!probeWorker || !probeQueue) return;
  void probeWorker.close();
  void probeQueue.close();
  workerRunning = false;
  console.log('[ProbeQueueWorker] Stopped');
}

/**
 * Enqueue a presence probe
 */
export async function enqueuePresenceProbe(
  input: ProbePresenceInput,
  scanId?: string,
): Promise<any | null> {
  if (!probeQueue) return null;

  const jobData = {
    id: `probe-${Date.now()}`,
    type: 'presence' as const,
    input,
    scanId,
    retries: 0,
    maxRetries: 3,
  } as ProbeQueueJob;

  return probeQueue.add('probe', jobData as any, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: true,
  });
}

/**
 * Enqueue a persistence probe
 */
export async function enqueuePersistenceProbe(
  input: ProbePersistenceInput,
  scanId?: string,
): Promise<any | null> {
  if (!probeQueue) return null;

  const jobData = {
    id: `probe-${Date.now()}`,
    type: 'persistence' as const,
    input,
    scanId,
    retries: 0,
    maxRetries: 3,
  } as ProbeQueueJob;

  return probeQueue.add('probe', jobData as any, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: true,
  });
}

/**
 * Get queue stats
 */
export async function getProbeQueueStats(): Promise<{
  active: number;
  waiting: number;
  completed: number;
  failed: number;
} | null> {
  if (!probeQueue) return null;

  const counts = await probeQueue.getJobCounts();
  return {
    active: counts.active || 0,
    waiting: counts.waiting || 0,
    completed: counts.completed || 0,
    failed: counts.failed || 0,
  };
}

export default {
  startProbeQueueWorker,
  stopProbeQueueWorker,
  enqueuePresenceProbe,
  enqueuePersistenceProbe,
  getProbeQueueStats,
};
