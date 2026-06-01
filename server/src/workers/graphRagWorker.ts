/**
 * GraphRAG Worker — BullMQ consumer
 *
 * Consumes graph indexing jobs and persists graph_nodes / graph_edges from
 * canonical citation_ledger evidence. This makes GraphRAG execution explicit in
 * queue-worker containers instead of relying only on audit-worker process
 * lifetime.
 */

import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { GraphRagJobData } from '../infra/queues/graphRagQueue.js';
import { indexAuditGraph } from '../services/graphRagIndexer.js';
import { detectAndPersistCommunities } from '../services/graphCommunityService.js';
import {
  markQueueHeartbeat,
  observeQueueJobCompleted,
  observeQueueJobFailed,
  observeQueueJobStart,
} from '../services/queueObservability.js';

let workerInstance: Worker<GraphRagJobData> | null = null;

export function startGraphRagWorker(): void {
  const connection = getBullMQConnection();
  if (!connection) {
    console.log('[GraphRagWorker] Redis not configured — worker disabled');
    return;
  }
  if (workerInstance) return;

  workerInstance = new Worker<GraphRagJobData>(
    'graphrag-index',
    async (job) => {
      observeQueueJobStart('graphrag-index', 'graphrag-worker', job);
      try {
        const result = await indexAuditGraph(job.data);
        if (job.data.scanId) {
          await detectAndPersistCommunities(job.data.auditRunId);
        }
        observeQueueJobCompleted('graphrag-index', 'graphrag-worker', job);
        return result;
      } catch (error) {
        observeQueueJobFailed('graphrag-index', 'graphrag-worker', error, job);
        throw error;
      }
    },
    {
      connection,
      concurrency: 4,
    },
  );

  workerInstance.on('failed', (job, err) => {
    observeQueueJobFailed('graphrag-index', 'graphrag-worker', err, job as any);
    console.error(
      `[GraphRagWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
    );
  });

  workerInstance.on('active', () => {
    markQueueHeartbeat('graphrag-index', 'graphrag-worker');
  });

  console.log('[GraphRagWorker] started (queue: graphrag-index)');
}

export function stopGraphRagWorker(): Promise<void> {
  return workerInstance?.close() ?? Promise.resolve();
}
