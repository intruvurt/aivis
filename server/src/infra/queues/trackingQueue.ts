import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export interface TrackingJobData {
  runId: string;
  projectId: string;
  /** Canonical tier string from the enqueueing user; used for P0/P1 priority routing. */
  tenantTier?: string;
  /** Authenticated user id that triggered the run (for monitoring attribution). */
  workflowUserId?: string;
  /** Incoming request user-agent of the actor that triggered the run. */
  workflowUserAgent?: string;
}

let trackingQueueInstance: Queue<TrackingJobData> | null = null;
// Reset singleton if Redis drops so the next call recreates the connection
registerQueueReset(() => { trackingQueueInstance = null; });

export function getTrackingQueue(): Queue<TrackingJobData> | null {
  if (trackingQueueInstance) return trackingQueueInstance;
  const connection = getBullMQConnection();
  if (!connection) return null;

  trackingQueueInstance = new Queue<TrackingJobData>('tracking', {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 3_000 },
      removeOnComplete: { count: 1000, age: 172_800 },
      removeOnFail: { count: 500, age: 345_600 },
    },
  });

  return trackingQueueInstance;
}

export async function enqueueTrackingRun(data: TrackingJobData): Promise<string> {
  const queue = getTrackingQueue();
  if (!queue) throw new Error('Tracking queue unavailable - Redis not configured');
  // P0 (priority 1) for signal/agency; P1 (priority 3) for everything else.
  const bullPriority = (data.tenantTier === 'signal' || data.tenantTier === 'agency') ? 1 : 3;
  const job = await queue.add('run-tracking', data, {
    jobId: buildSafeBullJobId(['tracking', data.runId]),
    priority: bullPriority,
  });
  return String(job.id || data.runId);
}
