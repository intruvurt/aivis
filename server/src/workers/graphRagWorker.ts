/**
 * GraphRAG Worker, BullMQ consumer
 *
 * Consumes graph indexing jobs and persists graph_nodes / graph_edges from
 * canonical citation_ledger evidence. This makes GraphRAG execution explicit in
 * queue-worker containers instead of relying only on audit-worker process
 * lifetime.
 */

import { Worker, type ConnectionOptions } from 'bullmq';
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

/** Product-level errors mapped to BullMQ failed state. */
export class GraphRagProductError extends Error {
  readonly code: 'EMPTY_GRAPH' | 'COMMUNITY_FAILED';
  readonly result: Record<string, unknown>;

  constructor(
    code: 'EMPTY_GRAPH' | 'COMMUNITY_FAILED',
    result: Record<string, unknown>,
    message: string,
  ) {
    super(message);
    this.name = 'GraphRagProductError';
    this.code = code;
    this.result = result;
  }
}

export function createGraphRagWorker(connection: ConnectionOptions): Worker<GraphRagJobData> {
  const worker = new Worker<GraphRagJobData>(
    'graphrag-index',
    async (job) => {
      // ── 1. Index the audit graph from citation_ledger evidence ──────────
      const result = await indexAuditGraph(job.data);

      // ── 2. requireGraph policy: empty graph is a product failure ──────────
      // Signal-tier / forensic path (requireGraph defaults to true).
      // Preview/observer jobs can legally finish empty (requireGraph=false).
      if (job.data.requireGraph !== false && result.nodes === 0) {
        const failResult = {
          auditRunId: job.data.auditRunId,
          nodes: 0,
          edges: 0,
          rejected: 0,
          citeRows: result.citeRows,
          source: result.source,
          product_status: 'empty_graph' as const,
        };
        throw new GraphRagProductError(
          'EMPTY_GRAPH',
          failResult,
          'GRAPH_RAG_EMPTY_GRAPH: GraphRAG job produced zero nodes. Audit may lack sufficient citation evidence for graph extraction.',
        );
      }

      // ── 3. Community detection (always runs on auditRunId) ───────────────
      // scanId is correlation only; community persistence is per audit run.
      let communities = 0;
      const communityResult = await detectAndPersistCommunities(job.data.auditRunId);
      if (!communityResult.ok) {
        const failResult = {
          auditRunId: job.data.auditRunId,
          nodes: result.nodes,
          edges: result.edges,
          rejected: result.rejected,
          citeRows: result.citeRows,
          source: result.source,
          embedded: result.embedded ?? 0,
          product_status: 'community_failed' as const,
        };
        throw new GraphRagProductError(
          'COMMUNITY_FAILED',
          failResult,
          `GRAPH_RAG_COMMUNITY_FAILED: Community detection returned ok:false — ${communityResult.error ?? 'unknown error'}`,
        );
      }
      communities = communityResult.communities;

      // ── 4. Structured outcome on success ─────────────────────────────────
      const line = JSON.stringify({
        auditRunId: job.data.auditRunId,
        nodes: result.nodes,
        edges: result.edges,
        rejected: result.rejected,
        citeRows: result.citeRows,
        source: result.source,
        embedded: result.embedded ?? 0,
        communities,
        product_status: 'ok' as const,
      });
      console.log(`[GraphRagWorker] indexed ${line}`);

      return {
        ...result,
        communities,
        product_status: 'ok' as const,
      };
    },
    {
      connection,
      concurrency: 4,
    },
  );

  // Single source of truth for queue metrics. Each BullMQ lifecycle event
  // produces exactly one observability mutation; do NOT also observe inside
  // the processor (would double-count `completed` and `failed`).
  worker.on('active', (job) => {
    markQueueHeartbeat('graphrag-index', 'graphrag-worker');
    observeQueueJobStart('graphrag-index', 'graphrag-worker', job);
  });

  worker.on('completed', (job) => {
    observeQueueJobCompleted('graphrag-index', 'graphrag-worker', job);
  });

  worker.on('failed', (job, err) => {
    observeQueueJobFailed('graphrag-index', 'graphrag-worker', err, job);
    const productErr = err instanceof GraphRagProductError ? err : null;
    if (productErr) {
      console.error(
        `[GraphRagWorker] [${productErr.code}] Job ${job?.id ?? 'unknown'}: ${productErr.message}`,
      );
    } else {
      console.error(
        `[GraphRagWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
      );
    }
  });

  console.log('[GraphRagWorker] started (queue: graphrag-index)');
  return worker;
}

let legacyWorker: Worker<GraphRagJobData> | null = null;

export async function startGraphRagWorker(): Promise<Worker<GraphRagJobData> | null> {
  if (legacyWorker) return legacyWorker;

  const connection = getBullMQConnection();
  if (!connection) {
    console.log('[GraphRagWorker] Redis not configured, worker disabled');
    return null;
  }

  legacyWorker = createGraphRagWorker(connection);
  try {
    await legacyWorker.waitUntilReady();
    return legacyWorker;
  } catch (error) {
    const failedWorker = legacyWorker;
    legacyWorker = null;
    await failedWorker.close().catch(() => undefined);
    throw error;
  }
}

export async function stopGraphRagWorker(): Promise<void> {
  const worker = legacyWorker;
  legacyWorker = null;
  if (worker) await worker.close();
}
