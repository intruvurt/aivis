/**
 * GraphRAG Worker, BullMQ consumer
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
    console.log('[GraphRagWorker] Redis not configured, worker disabled');
    return;
  }
  if (workerInstance) return;

  workerInstance = new Worker<GraphRagJobData>(
    'graphrag-index',
    async (job) => {
      const result = await indexAuditGraph(job.data);
      let communities = 0;
      if (job.data.scanId) {
        const c = await detectAndPersistCommunities(job.data.auditRunId).catch(() => ({ communities: 0, summarized: 0 }));
        communities = c.communities;
      }
      // Per-audit structured outcome, a completed job that produced an EMPTY
      // graph (zero nodes) is a silent product failure for Signal-tier GraphRAG,
      // so surface it at WARN, not just success metrics.
      const line = JSON.stringify({
        auditRunId: job.data.auditRunId,
        nodes: result.nodes,
        edges: result.edges,
        rejected: result.rejected,
        citeRows: result.citeRows,
        source: result.source,
        embedded: result.embedded ?? 0,
        communities,
      });
      if (result.nodes > 0) console.log(`[GraphRagWorker] indexed ${line}`);
      else console.warn(`[GraphRagWorker] EMPTY GRAPH (no nodes) ${line}`);
      return result;
    },
    {
      connection,
      concurrency: 4,
    },
  );

  // Single source of truth for queue metrics. Each BullMQ lifecycle event
  // produces exactly one observability mutation; do NOT also observe inside
  // the processor (would double-count `completed` and `failed`).
  workerInstance.on('active', (job) => {
    markQueueHeartbeat('graphrag-index', 'graphrag-worker');
    observeQueueJobStart('graphrag-index', 'graphrag-worker', job);
  });

  workerInstance.on('completed', (job) => {
    observeQueueJobCompleted('graphrag-index', 'graphrag-worker', job);
  });

  workerInstance.on('failed', (job, err) => {
    observeQueueJobFailed('graphrag-index', 'graphrag-worker', err, job);
    console.error(
      `[GraphRagWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
    );
  });

  console.log('[GraphRagWorker] started (queue: graphrag-index)');
}

export function stopGraphRagWorker(): Promise<void> {
  return workerInstance?.close() ?? Promise.resolve();
}
