import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  ensureSiteCrawlSchema: vi.fn(async () => undefined),
  getWorkspaceSite: vi.fn(),
  countUserCrawls: vi.fn(async () => ({ total: 0, week: 0 })),
  listActiveWorkspaceCrawls: vi.fn(async () => [] as Array<{ id: string; site_id: string | null }>),
  createCrawlJob: vi.fn(async (input: any) => ({ id: '99999999-9999-9999-9999-999999999999', ...input, root_url: input.rootUrl })),
  updateCrawlJobStatus: vi.fn(async () => undefined),
  bulkInsertPageJobs: vi.fn(async () => undefined),
  getCrawlJob: vi.fn(),
  getCrawlProgress: vi.fn(),
  getRollupReport: vi.fn(),
  getSiteHealthReport: vi.fn(async () => null),
  getCrawlPageDetails: vi.fn(async () => []),
  getCrawlEdges: vi.fn(async () => []),
  listCrawlJobs: vi.fn(async () => []),
  listResumableCrawlJobs: vi.fn(async () => []),
  failStaleDiscoveringJobs: vi.fn(async () => 0),
  savePageHealth: vi.fn(),
  savePageLinks: vi.fn(),
}));

vi.mock('../services/siteCrawl/siteCrawlDb.js', () => db);
vi.mock('../services/siteCrawl/urlDiscovery.js', () => ({
  discoverUrls: vi.fn(async () => ({ urls: [] })),
}));
vi.mock('../services/siteCrawl/crawlWorker.js', () => ({
  startCrawlWorker: vi.fn(async () => undefined),
  stopCrawlWorker: vi.fn(),
  getWorkerStatus: vi.fn(() => []),
}));
vi.mock('../services/siteCrawl/pageHealthExtractor.js', () => ({ extractPageHealth: vi.fn() }));
vi.mock('../services/scraper.js', () => ({ scrapeWebsite: vi.fn() }));
vi.mock('../services/audit/evidenceLedger.js', () => ({ extractEvidenceFromScrapedData: vi.fn() }));
vi.mock('../services/audit/ruleEngine.js', () => ({ evaluateRules: vi.fn(), computeScore: vi.fn() }));

import {
  cancelSiteCrawl,
  getCrawlResults,
  isSiteCrawlEnabled,
  startSiteCrawl,
} from '../controllers/siteCrawlController.js';

const WS = '22222222-2222-2222-2222-222222222222';
const SITE = '33333333-3333-3333-3333-333333333333';
const DAY = 24 * 60 * 60 * 1000;

function mockRes() {
  const res: any = {};
  res.statusCode = 200;
  res.status = vi.fn((c: number) => {
    res.statusCode = c;
    return res;
  });
  res.json = vi.fn((b: unknown) => {
    res.body = b;
    return res;
  });
  return res;
}

function req(body: Record<string, unknown>, user: Record<string, unknown> = { id: 'u1', tier: 'alignment' }, params = {}) {
  return { body, user, workspace: { id: WS }, params, query: {} } as any;
}

describe('POST /api/site-crawl/start', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.ENABLE_SITE_CRAWL_JOBS;
    db.getWorkspaceSite.mockResolvedValue({ id: SITE, domain: 'example.com', label: null });
    db.listActiveWorkspaceCrawls.mockResolvedValue([]);
    db.countUserCrawls.mockResolvedValue({ total: 0, week: 0 });
  });

  it('is on by default and can be switched off', async () => {
    expect(isSiteCrawlEnabled()).toBe(true);
    process.env.ENABLE_SITE_CRAWL_JOBS = 'false';
    const res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }), res);
    expect(res.statusCode).toBe(503);
    expect(db.createCrawlJob).not.toHaveBeenCalled();
  });

  it('starts a crawl for a workspace site at the tier cap', async () => {
    const res = mockRes();
    await startSiteCrawl(req({ siteId: SITE, pageCap: 999, maxDepth: 2, discoveryMethod: 'sitemap', options: { maxDepth: 4 } }), res);
    expect(res.statusCode).toBe(202);
    const input = db.createCrawlJob.mock.calls[0][0];
    expect(input).toMatchObject({ workspaceId: WS, siteId: SITE, rootUrl: 'https://example.com/', pageCap: 35, tier: 'alignment' });
    expect(input.options).toMatchObject({ maxDepth: 2, discoveryMethod: 'sitemap', respectRobotsTxt: true });
    expect(res.body).toMatchObject({ success: true, page_cap: 35, site_id: SITE });
  });

  it('refuses tiers below Alignment', async () => {
    const res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }, { id: 'u1', tier: 'starter' }), res);
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('TIER_INSUFFICIENT');
  });

  it('requires a site from this workspace', async () => {
    let res = mockRes();
    await startSiteCrawl(req({}), res);
    expect(res.body.code).toBe('SITE_REQUIRED');

    db.getWorkspaceSite.mockResolvedValue(null);
    res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }), res);
    expect(res.statusCode).toBe(404);
    expect(db.getWorkspaceSite).toHaveBeenCalledWith(WS, SITE);
    expect(db.createCrawlJob).not.toHaveBeenCalled();
  });

  it('refuses a start address on another domain', async () => {
    const res = mockRes();
    await startSiteCrawl(req({ siteId: SITE, rootUrl: 'https://competitor.com' }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('ROOT_NOT_ON_SITE');
  });

  it('applies the trial allowance and trial page cap', async () => {
    const trialUser = { id: 'u1', tier: 'alignment', trial_ends_at: new Date(Date.now() + 10 * DAY).toISOString() };
    db.countUserCrawls.mockResolvedValue({ total: 2, week: 2 });
    let res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }, trialUser), res);
    expect(res.statusCode).toBe(429);
    expect(res.body.code).toBe('TRIAL_WEEKLY_CRAWL_LIMIT');

    db.countUserCrawls.mockResolvedValue({ total: 1, week: 1 });
    res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }, trialUser), res);
    expect(res.statusCode).toBe(202);
    expect(db.createCrawlJob.mock.calls[0][0].pageCap).toBe(17);
  });

  it('runs one crawl per site and respects the workspace ceiling', async () => {
    db.listActiveWorkspaceCrawls.mockResolvedValue([{ id: 'j1', site_id: SITE }]);
    let res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }), res);
    expect(res.statusCode).toBe(409);

    db.listActiveWorkspaceCrawls.mockResolvedValue([{ id: 'j2', site_id: 'other' }]);
    res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }), res);
    expect(res.statusCode).toBe(429);
    expect(res.body.code).toBe('TOO_MANY_ACTIVE_CRAWLS');

    res = mockRes();
    await startSiteCrawl(req({ siteId: SITE }, { id: 'u1', tier: 'agency' }), res);
    expect(res.statusCode).toBe(202);
  });
});

describe('crawl access by workspace', () => {
  const JOB = '44444444-4444-4444-4444-444444444444';
  beforeEach(() => vi.clearAllMocks());

  it('hides a job from another workspace', async () => {
    db.getCrawlJob.mockResolvedValue({ id: JOB, user_id: 'u1', workspace_id: '55555555-5555-5555-5555-555555555555', status: 'running' });
    const res = mockRes();
    await getCrawlResults(req({}, { id: 'u1', tier: 'agency' }, { jobId: JOB }), res);
    expect(res.statusCode).toBe(404);
    expect(db.getCrawlPageDetails).not.toHaveBeenCalled();
  });

  it('lets a workspace member read and cancel the job', async () => {
    db.getCrawlJob.mockResolvedValue({ id: JOB, user_id: 'other-user', workspace_id: WS, status: 'running', root_url: 'https://example.com/', options: {} });
    let res = mockRes();
    await getCrawlResults(req({}, { id: 'u1', tier: 'signal' }, { jobId: JOB }), res);
    expect(res.statusCode).toBe(200);
    expect(db.getCrawlPageDetails).toHaveBeenCalledWith(JOB, WS);

    res = mockRes();
    await cancelSiteCrawl(req({}, { id: 'u1', tier: 'signal' }, { jobId: JOB }), res);
    expect(res.body).toEqual({ success: true, status: 'cancelled' });
  });

  it('rejects a malformed job id', async () => {
    const res = mockRes();
    await getCrawlResults(req({}, { id: 'u1' }, { jobId: "1' OR '1'='1" }), res);
    expect(res.statusCode).toBe(404);
    expect(db.getCrawlJob).not.toHaveBeenCalled();
  });
});
