/**
 * Domain Audit Page Queue , BullMQ.
 *
 * Fan-out queue: one job per discovered page. The domain audit worker consumes
 * these in parallel, scans each page (reusing the single-page chain), and the
 * worker that finishes the last page finalizes the run.
 *
 * Gracefully degrades: when Redis is not configured, enqueue returns false and
 * the service falls back to a bounded-concurrency inline pool.
 */

import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export const DOMAIN_AUDIT_PAGE_QUEUE = 'domain-audit-page';

export interface DomainAuditPageJobData {
  runId: string;
  url: string;
  depth: number;
  isHomepage: boolean;
}

let instance: Queue<DomainAuditPageJobData> | null = null;
registerQueueReset(() => {
  instance = null;
});

export function getDomainAuditPageQueue(): Queue<DomainAuditPageJobData> | null {
  if (instance) return instance;
  const connection = getBullMQConnection();
  if (!connection) return null;
  instance = new Queue<DomainAuditPageJobData>(DOMAIN_AUDIT_PAGE_QUEUE, {
    connection,
    defaultJobOptions: {
      // attempts=1: scanOnePage handles its own failures and increments the
      // progress counter exactly once, so a retry would double-count.
      attempts: 1,
      removeOnComplete: 500,
      removeOnFail: 200,
    },
  });
  return instance;
}

/**
 * Enqueue one job per page. Returns true when jobs were enqueued (Redis up),
 * false when no queue is available (caller should scan inline instead).
 */
export async function enqueueDomainAuditPages(
  runId: string,
  pages: Array<{ url: string; depth: number; isHomepage: boolean }>,
): Promise<boolean> {
  const queue = getDomainAuditPageQueue();
  if (!queue) return false;
  try {
    await queue.addBulk(
      pages.map((p) => ({
        name: 'scan-page',
        data: { runId, url: p.url, depth: p.depth, isHomepage: p.isHomepage },
        opts: { jobId: buildSafeBullJobId(['dap', runId, p.url]) },
      })),
    );
    return true;
  } catch (err) {
    console.error('[domainAuditQueue] enqueue failed, falling back to inline:', (err as Error)?.message);
    return false;
  }
}
