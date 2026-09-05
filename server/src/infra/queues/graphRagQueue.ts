/**
 * GraphRAG Queue, BullMQ
 *
 * Enqueues evidence-bound graph indexing after canonical citation_ledger rows
 * exist. The worker owns long-running extraction and graph persistence so audit
 * completion does not depend on an in-process fire-and-forget promise.
 */

import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';
import type { IndexAuditGraphOptions } from '../../services/graphRagIndexer.js';

export type GraphRagJobData = IndexAuditGraphOptions & {
  /**
   * When true (Signal/forensic path, the default), an empty graph (zero nodes)
   * is a BullMQ failure (EMPTY_GRAPH). Set false for observer/preview jobs that
   * may legally finish with no graph.
   */
  requireGraph?: boolean;
};

let instance: Queue<GraphRagJobData> | null = null;
registerQueueReset(() => {
  instance = null;
});

export function getGraphRagQueue(): Queue<GraphRagJobData> | null {
  if (instance) return instance;
  const connection = getBullMQConnection();
  if (!connection) return null;

  instance = new Queue<GraphRagJobData>('graphrag-index', {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { count: 5_000, age: 259_200 },
      removeOnFail: { count: 1_000, age: 604_800 },
    },
  });

  return instance;
}

export async function enqueueGraphRagIndexJob(data: GraphRagJobData): Promise<boolean> {
  const queue = getGraphRagQueue();
  if (!queue) return false;

  const jobId = buildSafeBullJobId([
    'graphrag',
    data.auditRunId,
    data.scanId || 'no-scan',
    data.url,
  ]);
  await queue.add('index-audit-graph', data, { jobId });
  return true;
}
