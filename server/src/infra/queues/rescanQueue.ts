/**
 * Scheduled Rescan Queue — BullMQ-backed queue for scheduled rescan jobs.
 *
 * Provides Redis-level retry semantics, dead-letter handling, and job
 * observability beyond the in-process setInterval loop model.
 *
 * Flow:
 *   scheduledRescanService (automation role) → enqueueRescanJob()
 *   → rescanWorker.ts (queue role) consumes and calls analyzeInternally()
 *
 * Falls back gracefully when Redis is unavailable (returns null).
 */
import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export interface RescanJobData {
  /** DB primary key from scheduled_rescans table */
  rescanId: string;
  userId: string;
  workspaceId: string;
  url: string;
  /** User's canonical tier at enqueue time (re-checked by worker) */
  tier: string;
  /** Rescan frequency: daily | weekly | monthly | once */
  frequency: string;
}

let rescanQueueInstance: Queue<RescanJobData> | null = null;
// Reset singleton when Redis reconnects
registerQueueReset(() => { rescanQueueInstance = null; });

export function getRescanQueue(): Queue<RescanJobData> | null {
  if (rescanQueueInstance) return rescanQueueInstance;
  const connection = getBullMQConnection();
  if (!connection) return null;

  rescanQueueInstance = new Queue<RescanJobData>('scheduled-rescans', {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: { count: 500, age: 86_400 * 7 },
      removeOnFail:    { count: 200, age: 86_400 * 14 },
    },
  });

  return rescanQueueInstance;
}

/**
 * Enqueue a single scheduled rescan job.
 * Returns the BullMQ job ID, or null when Redis is unavailable so the
 * caller can fall back to inline execution.
 */
export async function enqueueRescanJob(data: RescanJobData): Promise<string | null> {
  const queue = getRescanQueue();
  if (!queue) return null;

  const job = await queue.add('rescan', data, {
    // Stable per-schedule-cycle ID prevents duplicate enqueues within one loop tick
    jobId: buildSafeBullJobId(['rescan', data.rescanId, String(Math.floor(Date.now() / 60_000))]),
    priority: 5,
  });

  return String(job.id ?? data.rescanId);
}
