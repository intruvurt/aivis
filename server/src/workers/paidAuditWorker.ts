/**
 * paidAuditWorker.ts
 *
 * Worker loop that claims rows from the `paid_jobs` table and executes the
 * AiVIS audit pipeline for x402-paid requests.
 *
 * Execution model:
 *   - Claims one job at a time via SELECT … FOR UPDATE SKIP LOCKED.
 *   - Calls runAnswerPresenceAnalysis() as the shared pipeline engine.
 *   - On success: writes result + SHA-256 proof hash to paid_jobs.
 *   - On failure: marks job as 'failed' with error_message (retriable via re-payment).
 *
 * Concurrency governed by:
 *   PAID_WORKER_CONCURRENCY  (default: 3)
 *   PAID_JOB_TIMEOUT_MS      (default: 300000 = 5 min)
 */

import { claimNextPaidJob, finalizePaidJob } from '../services/paidJobsService.js';
import { runAnswerPresenceAnalysis } from '../services/answerPresenceService.js';
import { scrapeWebsite } from '../services/scraper.js';

// ── Constants ─────────────────────────────────────────────────────────────────
const POLL_INTERVAL_MS = 2_000;
const PAID_CONCURRENCY = Math.max(
  1,
  parseInt(process.env.PAID_WORKER_CONCURRENCY || '3', 10),
);
const PAID_JOB_TIMEOUT_MS = parseInt(
  process.env.PAID_JOB_TIMEOUT_MS || '300000',
  10,
);

const WORKER_ID = `paid-worker:${process.pid}`;

// ── State ─────────────────────────────────────────────────────────────────────
let workerInterval: ReturnType<typeof setInterval> | null = null;
let active = 0;
let stopping = false;
let drainResolve: (() => void) | null = null;

// ── Core job runner ───────────────────────────────────────────────────────────

async function runOnePaidJob(): Promise<void> {
  const job = await claimNextPaidJob(WORKER_ID);
  if (!job) return; // nothing in queue

  const timeout = Math.min(job.limits.maxRuntimeMs, PAID_JOB_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    console.log(
      `[PaidAuditWorker] Starting job ${job.id} for ${job.targetUrl} (tool=${job.toolName})`,
    );

    // Step 1: Scrape the target URL
    const scrapeResult = await scrapeWebsite(job.targetUrl, { tier: 'signal' });
    const domain = new URL(job.targetUrl).hostname;
    const html = scrapeResult.data.html ?? '';

    // Step 2: Run the full analysis pipeline
    const result = await runAnswerPresenceAnalysis({
      url: job.targetUrl,
      domain,
      html,
      scrapeResult,
      tier: 'signal', // x402 paid jobs always get signal-tier depth
    });

    await finalizePaidJob({
      jobId: job.id,
      status: 'complete',
      resultPayload: result,
    });

    console.log(`[PaidAuditWorker] Job ${job.id} complete`);
  } catch (err: unknown) {
    const msg = (err as Error)?.message || String(err);
    const isAbort = msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout');
    console.error(
      `[PaidAuditWorker] Job ${job.id} failed (${isAbort ? 'timeout' : 'error'}): ${msg}`,
    );

    await finalizePaidJob({
      jobId: job.id,
      status: 'failed',
      errorMessage: isAbort
        ? `Job timed out after ${timeout}ms`
        : msg.substring(0, 500),
    });
  } finally {
    clearTimeout(timer);
  }
}

// ── Worker loop ───────────────────────────────────────────────────────────────

export function startPaidAuditWorker(): void {
  if (workerInterval) return;
  stopping = false;

  console.log(
    `[PaidAuditWorker] Starting — concurrency=${PAID_CONCURRENCY}, timeout=${PAID_JOB_TIMEOUT_MS}ms`,
  );

  workerInterval = setInterval(() => {
    if (stopping) return;

    while (active < PAID_CONCURRENCY) {
      active += 1;
      runOnePaidJob()
        .catch((err: unknown) => {
          console.error(
            '[PaidAuditWorker] Unexpected loop error:',
            (err as Error)?.message || err,
          );
        })
        .finally(() => {
          active = Math.max(0, active - 1);
          // If we're draining and nothing is in flight, resolve the drain promise.
          if (stopping && active === 0 && drainResolve) {
            drainResolve();
            drainResolve = null;
          }
        });
    }
  }, POLL_INTERVAL_MS);
}

/**
 * Signal the worker to stop accepting new jobs and wait for in-flight work to
 * finish, up to `drainTimeoutMs`.
 */
export async function stopPaidAuditWorker(drainTimeoutMs = 30_000): Promise<void> {
  stopping = true;
  if (workerInterval) {
    clearInterval(workerInterval);
    workerInterval = null;
  }

  if (active === 0) {
    console.log('[PaidAuditWorker] Stopped (no active jobs).');
    return;
  }

  console.log(`[PaidAuditWorker] Draining ${active} active job(s)…`);

  await new Promise<void>((resolve, reject) => {
    drainResolve = resolve;
    setTimeout(
      () => reject(new Error(`[PaidAuditWorker] Drain timed out after ${drainTimeoutMs}ms`)),
      drainTimeoutMs,
    ).unref();
  }).catch((e: unknown) => {
    console.warn('[PaidAuditWorker]', (e as Error)?.message);
  });
}
