/**
 * Dataset Visibility Queue , BullMQ
 *
 * Processes visibility observation events produced by the AiVIS Cite Ledger engine.
 * Every job writes to dataset_visibility + backfills dataset_entries fields.
 */

import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export interface DatasetVisibilityJobData {
  entryId: string;
  userId: string;
  visibilityScore: number;
  driftIndex: number;
  adwinWindowSize?: number;
  adwinMean?: number;
  lastAdwinDriftAt?: string;
  driftType?: 'none' | 'abrupt' | 'gradual';
  semanticDriftIndex?: number;
  bragConfidence: number;
  querySource: string;
  url: string;
  modelId?: string;
  supervisorRunId?: string;
  /** Optional: also record a citation link */
  citation?: {
    retrievalEventId: string;
    authorityWeight: number;
    vertical?: string;
  };
}

let instance: Queue<DatasetVisibilityJobData> | null = null;
// Reset singleton if Redis drops so the next call recreates the connection
registerQueueReset(() => { instance = null; });

export function getDatasetVisibilityQueue(): Queue<DatasetVisibilityJobData> | null {
  if (instance) return instance;
  const connection = getBullMQConnection();
  if (!connection) return null;

  instance = new Queue<DatasetVisibilityJobData>('dataset-visibility', {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2_000 },
      removeOnComplete: { count: 5_000, age: 259_200 },
      removeOnFail: { count: 1_000, age: 604_800 },
    },
  });

  return instance;
}

export async function enqueueVisibilityObservation(
  data: DatasetVisibilityJobData,
): Promise<void> {
  const queue = getDatasetVisibilityQueue();
  if (!queue) return; // Redis not configured , degrade gracefully
  const jobId = buildSafeBullJobId([
    'dv',
    data.userId,
    data.entryId,
    data.querySource,
    data.url,
    data.citation?.retrievalEventId,
  ]);
  await queue.add('observe-visibility', data, { jobId });
}

