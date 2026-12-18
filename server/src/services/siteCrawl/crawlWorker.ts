import { randomUUID } from "crypto";
import {
  claimNextPageBatch,
  countWaitingPages,
  getCrawlJob,
  incrementJobCounters,
  markPageComplete,
  markPageFailed,
  markPageRateLimited,
  markPageSkipped,
  requeueStalledPages,
  updateCrawlJobStatus,
} from "./siteCrawlDb.js";
import { WORKER_CONFIG, type PageCrawlJob, type SiteCrawlJob } from "./types.js";

export type AuditRunner = (
  url: string,
  userId: string,
  workspaceId: string | null,
  tier: string,
  batchId: string,
) => Promise<CrawlPageOutcome>;

export interface CrawlPageOutcome {
  auditId: string | null;
  score: number | null;
  topFailingRules?: unknown[];
  scrapeMethod?: string | null;
}

interface WorkerState {
  jobId: string;
  workerId: string;
  active: boolean;
  inflight: number;
  stalledTimer: ReturnType<typeof setInterval> | null;
}

const activeWorkers = new Map<string, WorkerState>();

export async function startCrawlWorker(job: SiteCrawlJob, auditRunner: AuditRunner): Promise<void> {
  if (activeWorkers.has(job.id)) return;

  const state: WorkerState = {
    jobId: job.id,
    workerId: randomUUID(),
    active: true,
    inflight: 0,
    stalledTimer: null,
  };
  activeWorkers.set(job.id, state);

  await updateCrawlJobStatus(job.id, "running", job.started_at ? {} : { started_at: new Date().toISOString() });
  console.log(`[SiteCrawlWorker:${state.workerId}] started job=${job.id} root=${job.root_url} concurrency=${job.concurrency}`);

  state.stalledTimer = setInterval(async () => {
    const recovered = await requeueStalledPages(job.id, 120_000);
    if (recovered > 0) {
      console.log(`[SiteCrawlWorker:${state.workerId}] requeued stalled pages: ${recovered}`);
    }
  }, 60_000);

  try {
    await runDispatchLoop(job, state, auditRunner);
  } catch (err: any) {
    await updateCrawlJobStatus(job.id, "failed", {
      error: err?.message || "Worker failed",
      completed_at: new Date().toISOString(),
    });
  } finally {
    stopWorker(state);
    activeWorkers.delete(job.id);
  }
}

export function stopCrawlWorker(jobId: string): void {
  const state = activeWorkers.get(jobId);
  if (state) state.active = false;
}

async function runDispatchLoop(
  job: SiteCrawlJob,
  state: WorkerState,
  auditRunner: AuditRunner,
): Promise<void> {
  const batchId = job.id;

  while (state.active) {
    const current = await getCrawlJob(job.id);
    if (!current || current.status === "cancelled" || current.status === "paused") {
      state.active = false;
      break;
    }

    const slotsAvailable = job.concurrency - state.inflight;
    if (slotsAvailable <= 0) {
      await sleep(WORKER_CONFIG.pollIntervalMs);
      continue;
    }

    const pages = await claimNextPageBatch(job.id, slotsAvailable, state.workerId);
    if (pages.length === 0) {
      // Retries and rate-limited pages wait in 'pending' with a future
      // queued_at. Only finish once nothing is waiting or in flight.
      if (state.inflight === 0 && (await countWaitingPages(job.id)) === 0) break;
      await sleep(WORKER_CONFIG.pollIntervalMs);
      continue;
    }

    for (const page of pages) {
      state.inflight += 1;
      processPage(page, job, batchId, state, auditRunner).finally(() => {
        state.inflight -= 1;
      });
    }

    await sleep(100);
  }

  while (state.inflight > 0) {
    await sleep(500);
  }

  const finalState = await getCrawlJob(job.id);
  if (finalState && finalState.status !== "cancelled" && finalState.status !== "failed") {
    await updateCrawlJobStatus(job.id, "completed", {
      completed_at: new Date().toISOString(),
    });
    console.log(
      `[SiteCrawlWorker:${state.workerId}] completed job=${job.id} pages=${finalState.completed_urls} failed=${finalState.failed_urls} skipped=${finalState.skipped_urls}`,
    );
  }
}

async function processPage(
  page: PageCrawlJob,
  job: SiteCrawlJob,
  batchId: string,
  state: WorkerState,
  auditRunner: AuditRunner,
): Promise<void> {
  if (page.attempt_count > 1) {
    const idx = Math.min(page.attempt_count - 2, WORKER_CONFIG.retryBackoffMs.length - 1);
    await sleep(WORKER_CONFIG.retryBackoffMs[idx]);
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => reject(new Error("Page audit timeout")), WORKER_CONFIG.pageTimeoutMs);
  });

  try {
    const outcome = await Promise.race([
      auditRunner(page.url, job.user_id, job.workspace_id, job.tier, batchId),
      timeoutPromise,
    ]);

    await markPageComplete(page.id, outcome.auditId, outcome.score, {
      topFailingRules: outcome.topFailingRules,
      scrapeMethod: outcome.scrapeMethod ?? null,
    });
    await incrementJobCounters(job.id, { completed: 1 });
  } catch (err: any) {
    const message = String(err?.message || "Unknown error");

    if (isRateLimitError(message) && page.attempt_count < WORKER_CONFIG.maxRetries) {
      await markPageRateLimited(page.id, WORKER_CONFIG.rateLimitBackoffMs);
      return;
    }

    if (isSkippableError(message)) {
      await markPageSkipped(page.id, message);
      await incrementJobCounters(job.id, { skipped: 1 });
      return;
    }

    if (page.attempt_count >= WORKER_CONFIG.maxRetries) {
      await markPageFailed(page.id, message, page.attempt_count);
      await incrementJobCounters(job.id, { failed: 1 });
    } else {
      await markPageFailed(page.id, message, page.attempt_count);
    }

    console.warn(`[SiteCrawlWorker:${state.workerId}] page failed: ${page.url} ${message}`);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }
}

function isRateLimitError(message: string): boolean {
  return /429|rate.?limit|too.?many.?request/i.test(message);
}

function isSkippableError(message: string): boolean {
  return /404|403|410|blocked|private|local.?address|ssrf|not.?found|forbidden|gone/i.test(message);
}

function stopWorker(state: WorkerState): void {
  state.active = false;
  if (state.stalledTimer) clearInterval(state.stalledTimer);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getWorkerStatus(): Array<{ jobId: string; workerId: string; inflight: number }> {
  return [...activeWorkers.values()].map((w) => ({
    jobId: w.jobId,
    workerId: w.workerId,
    inflight: w.inflight,
  }));
}
