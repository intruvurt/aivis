/**
 * Domain Audit Worker, consumes the domain-audit-page queue (BullMQ).
 *
 * Each job scans one page (reusing the single-page chain via scanOnePage); the
 * worker that completes the last page of a run finalizes it. No-op when Redis
 * is not configured (the service then scans inline with a bounded pool).
 */

import { Worker, type ConnectionOptions } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import {
  DOMAIN_AUDIT_PAGE_QUEUE,
  type DomainAuditPageJobData,
} from '../infra/queues/domainAuditQueue.js';
import { scanOnePage, finalizeIfAllScanned } from '../services/domainAudit/domainAuditService.js';

export function createDomainAuditWorker(connection: ConnectionOptions): Worker<DomainAuditPageJobData> {
  const concurrency = Math.max(1, Number(process.env.DOMAIN_AUDIT_CONCURRENCY || 4));
  const worker = new Worker<DomainAuditPageJobData>(
    DOMAIN_AUDIT_PAGE_QUEUE,
    async (job) => {
      const { runId } = job.data;
      // scanOnePage never throws (records failed page + increments counter), and
      // we swallow finalize errors so the job never retries, preventing a
      // re-scan that would double-increment scanned_count.
      await scanOnePage(runId, {
        url: job.data.url,
        depth: job.data.depth,
        isHomepage: job.data.isHomepage,
      });
      await finalizeIfAllScanned(runId).catch((err) =>
        console.error('[DomainAuditWorker] finalize check failed:', (err as Error)?.message),
      );
    },
    { connection, concurrency },
  );

  worker.on('failed', (job, err) => {
    console.error(`[DomainAuditWorker] job ${job?.id} failed:`, err?.message);
    // Even on failure scanOnePage records the page row + increments the counter,
    // so still check whether the run can be finalized.
    if (job?.data?.runId) void finalizeIfAllScanned(job.data.runId).catch(() => undefined);
  });

  console.log(`[DomainAuditWorker] started (concurrency=${concurrency}).`);
  return worker;
}

let legacyWorker: Worker<DomainAuditPageJobData> | null = null;

export async function startDomainAuditWorker(): Promise<Worker<DomainAuditPageJobData> | null> {
  if (legacyWorker) return legacyWorker;

  const connection = getBullMQConnection();
  if (!connection) {
    console.log('[DomainAuditWorker] Redis not configured, domain audits will run inline.');
    return null;
  }

  legacyWorker = createDomainAuditWorker(connection);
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

export async function stopDomainAuditWorker(): Promise<void> {
  const worker = legacyWorker;
  legacyWorker = null;
  if (worker) await worker.close();
}
