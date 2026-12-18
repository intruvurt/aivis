import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  claimNextPageBatch: vi.fn(),
  countWaitingPages: vi.fn(),
  getCrawlJob: vi.fn(),
  incrementJobCounters: vi.fn(async () => undefined),
  markPageComplete: vi.fn(async () => undefined),
  markPageFailed: vi.fn(async () => undefined),
  markPageRateLimited: vi.fn(async () => undefined),
  markPageSkipped: vi.fn(async () => undefined),
  requeueStalledPages: vi.fn(async () => 0),
  updateCrawlJobStatus: vi.fn(async () => undefined),
}));
vi.mock('../services/siteCrawl/siteCrawlDb.js', () => db);

import { startCrawlWorker } from '../services/siteCrawl/crawlWorker.js';

const job: any = {
  id: 'job-1',
  user_id: 'u1',
  workspace_id: 'w1',
  tier: 'alignment',
  root_url: 'https://example.com/',
  concurrency: 2,
  started_at: null,
  status: 'queued',
};
const page = (attempt: number) => ({ id: 'p1', crawl_job_id: 'job-1', url: 'https://example.com/', attempt_count: attempt });

describe('crawl worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    db.getCrawlJob.mockResolvedValue({ ...job, status: 'running', completed_urls: 1, failed_urls: 0, skipped_urls: 0 });
  });
  afterEach(() => vi.useRealTimers());

  it('waits for a page queued for retry instead of finishing early', async () => {
    // attempt 1 fails, then nothing is claimable while the retry waits, then attempt 2 succeeds.
    db.claimNextPageBatch
      .mockResolvedValueOnce([page(1)])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([page(2)])
      .mockResolvedValue([]);
    db.countWaitingPages.mockResolvedValueOnce(1).mockResolvedValue(0);

    const runner = vi
      .fn()
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockResolvedValueOnce({ auditId: null, score: 64, topFailingRules: [{ rule_id: 'S01' }], scrapeMethod: 'fetch' });

    const done = startCrawlWorker(job, runner);
    await vi.advanceTimersByTimeAsync(60_000);
    await done;

    expect(runner).toHaveBeenCalledTimes(2);
    expect(db.markPageFailed).toHaveBeenCalledWith('p1', 'socket hang up', 1);
    expect(db.markPageComplete).toHaveBeenCalledWith('p1', null, 64, { topFailingRules: [{ rule_id: 'S01' }], scrapeMethod: 'fetch' });
    const statuses = db.updateCrawlJobStatus.mock.calls.map((c: any[]) => c[1]);
    expect(statuses[statuses.length - 1]).toBe('completed');
  });

  it('skips 404 pages without retrying', async () => {
    db.claimNextPageBatch.mockResolvedValueOnce([page(1)]).mockResolvedValue([]);
    db.countWaitingPages.mockResolvedValue(0);
    const runner = vi.fn().mockRejectedValue(new Error('HTTP 404 not found'));

    const done = startCrawlWorker(job, runner);
    await vi.advanceTimersByTimeAsync(10_000);
    await done;

    expect(runner).toHaveBeenCalledTimes(1);
    expect(db.markPageSkipped).toHaveBeenCalled();
    expect(db.incrementJobCounters).toHaveBeenCalledWith('job-1', { skipped: 1 });
  });

  it('stops when the job is cancelled', async () => {
    db.getCrawlJob.mockResolvedValue({ ...job, status: 'cancelled' });
    const runner = vi.fn();
    await startCrawlWorker(job, runner);
    expect(runner).not.toHaveBeenCalled();
    expect(db.updateCrawlJobStatus.mock.calls.map((c: any[]) => c[1])).not.toContain('completed');
  });
});
