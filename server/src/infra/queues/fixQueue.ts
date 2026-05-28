/**
 * BullMQ Fix Queue - processes automated fix generation for audit issues.
 * Fix → Generate Patch → Enqueue PR → GitHub service → PR created.
 */
import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';

export interface LegacyFixJobData {
  issueId: string;
  projectId: string;
  orgId: string;
  userId: string;
  expectedDelta: number;
}

export interface AloeAutofixJobData {
  fixJobId: string;
  traceId?: string;
}

export type FixJobData = LegacyFixJobData | AloeAutofixJobData;

export function isAloeAutofixJobData(data: FixJobData): data is AloeAutofixJobData {
  return 'fixJobId' in data;
}

let fixQueueInstance: Queue<FixJobData> | null = null;
// Reset singleton if Redis drops so the next call recreates the connection
registerQueueReset(() => { fixQueueInstance = null; });

export function getFixQueue(): Queue<FixJobData> | null {
  if (fixQueueInstance) return fixQueueInstance;
  const connection = getBullMQConnection();
  if (!connection) return null;
  fixQueueInstance = new Queue<FixJobData>('fix', {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { count: 500, age: 86_400 },
      removeOnFail: { count: 200, age: 172_800 },
    },
  });
  return fixQueueInstance;
}

export async function enqueueFixJob(data: LegacyFixJobData): Promise<string> {
  const queue = getFixQueue();
  if (!queue) throw new Error('Fix queue unavailable - Redis not configured');
  const job = await queue.add('generate-fix', data, { priority: 2 });
  return job.id!;
}
