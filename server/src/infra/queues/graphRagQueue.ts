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

export type OnDemandGraphJobState =
  | 'queued'
  | 'already_queued'
  | 'queue_unavailable';

function onDemandJobId(auditRunId: string): string {
  return buildSafeBullJobId(['graphrag-manual', auditRunId]);
}

/**
 * On-demand graph build (15 Dec 2026 product decision: the knowledge graph is
 * its own Alignment+ feature, built when the user asks for it, not inside every
 * audit). One job per audit at a time: a waiting/active job is reported back
 * instead of duplicated; a finished or failed job is replaced so the user can
 * rebuild.
 */
export async function enqueueOnDemandGraphRagIndexJob(
  data: GraphRagJobData,
): Promise<{ state: OnDemandGraphJobState; jobId: string | null }> {
  const queue = getGraphRagQueue();
  if (!queue) return { state: 'queue_unavailable', jobId: null };
  const jobId = onDemandJobId(data.auditRunId);
  const existing = await queue.getJob(jobId);
  if (existing) {
    const current = await existing.getState();
    if (current === 'waiting' || current === 'active' || current === 'delayed' || current === 'prioritized' || current === 'waiting-children') {
      return { state: 'already_queued', jobId };
    }
    await existing.remove().catch(() => undefined);
  }
  await queue.add('index-audit-graph', data, { jobId });
  return { state: 'queued', jobId };
}

export async function getOnDemandGraphRagJobStatus(auditRunId: string): Promise<{
  state: string;
  failedReason: string | null;
  finishedAt: number | null;
} | null> {
  const queue = getGraphRagQueue();
  if (!queue) return null;
  const job = await queue.getJob(onDemandJobId(auditRunId));
  if (!job) return { state: 'none', failedReason: null, finishedAt: null };
  return {
    state: await job.getState(),
    failedReason: job.failedReason ? String(job.failedReason).slice(0, 300) : null,
    finishedAt: job.finishedOn ?? null,
  };
}
