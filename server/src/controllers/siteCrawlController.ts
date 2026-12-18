import type { Request, Response } from "express";
import { randomUUID } from "crypto";
import {
  bulkInsertPageJobs,
  countUserCrawls,
  createCrawlJob,
  ensureSiteCrawlSchema,
  failStaleDiscoveringJobs,
  getCrawlEdges,
  getCrawlJob,
  getCrawlLinks,
  getCrawlPageDetails,
  getCrawlProgress,
  getRollupReport,
  getSiteHealthReport,
  getWorkspaceSite,
  listActiveWorkspaceCrawls,
  listCrawlJobs,
  listResumableCrawlJobs,
  savePageHealth,
  savePageLinks,
  updateCrawlJobStatus,
} from "../services/siteCrawl/siteCrawlDb.js";
import { extractPageHealth } from "../services/siteCrawl/pageHealthExtractor.js";
import { discoverUrls } from "../services/siteCrawl/urlDiscovery.js";
import type { CrawlJobOptions, DiscoveredUrl, SiteCrawlJob, SiteHealthIssueType } from "../services/siteCrawl/types.js";
import { getWorkerStatus, startCrawlWorker, stopCrawlWorker, type AuditRunner } from "../services/siteCrawl/crawlWorker.js";
import {
  clampDepth,
  clampPageCap,
  decideCrawlTrialQuota,
  parseDiscoveryMethod,
  parseUserCrawlOptions,
  resolveCrawlEntitlement,
  resolveRootUrl,
  rootMatchesSite,
  type CrawlTrialDecision,
} from "../services/siteCrawl/siteCrawlPolicy.js";
import { buildAiCrawlResult, buildNavigationGraph, pickFailingRules } from "../services/siteCrawl/siteCrawlResults.js";
import { trialStart } from "../services/citationTrialLimit.js";
import { scrapeWebsite } from "../services/scraper.js";
import { extractEvidenceFromScrapedData } from "../services/audit/evidenceLedger.js";
import { evaluateRules, computeScore as computeRuleScore } from "../services/audit/ruleEngine.js";
import type { CanonicalTier } from "@aivis/shared-types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Kill switch. The crawl is on unless ENABLE_SITE_CRAWL_JOBS is set to "false". */
export function isSiteCrawlEnabled(): boolean {
  return String(process.env.ENABLE_SITE_CRAWL_JOBS ?? "true").trim().toLowerCase() !== "false";
}

/**
 * Fetches one page, stores its health snapshot and internal links, then runs
 * the evidence extractor and rule engine on it. The page's readiness score is
 * the rule engine's final score; the failing rules carry their evidence IDs.
 * A 4xx page is stored for the health report and then skipped.
 */
export function createDefaultAuditRunner(rootUrl: string): AuditRunner {
  return async (url, _userId, _workspaceId, tier, crawlJobId) => {
    const health = await extractPageHealth(url, rootUrl);
    if (crawlJobId) {
      await Promise.all([
        savePageHealth(crawlJobId, url, health),
        savePageLinks(crawlJobId, url, health.outlinks),
      ]).catch((err: any) => {
        console.warn(`[SiteCrawl] could not save page health for ${url}: ${err?.message || err}`);
      });
    }

    const code = health.http_status_code;
    if (code === 404 || code === 410) throw new Error(`HTTP ${code} not found`);
    if (code === 401 || code === 403) throw new Error(`HTTP ${code} forbidden`);
    if (code === 429) throw new Error("HTTP 429 rate limit");

    const scrape = await scrapeWebsite(url, { tier: tier as CanonicalTier });
    const evidence = extractEvidenceFromScrapedData(randomUUID(), scrape);
    const ruleResults = evaluateRules(evidence.items, evidence.contradictions);
    const ruleSnapshot = computeRuleScore(ruleResults, evidence.items, evidence.contradictions.length);

    return {
      auditId: null,
      score: Number.isFinite(ruleSnapshot.finalScore) ? Math.round(ruleSnapshot.finalScore) : null,
      topFailingRules: pickFailingRules(ruleResults as any),
      scrapeMethod: (scrape as any)?.scrapeMethod ?? null,
    };
  };
}

function buildOptions(overrides: Partial<CrawlJobOptions> = {}): CrawlJobOptions {
  return {
    respectRobotsTxt: true,
    followExternalLinks: false,
    maxDepth: 3,
    includePatterns: [],
    excludePatterns: ["/wp-admin", "/admin", "/login", "\\.pdf$", "\\.zip$"],
    deduplicateQueryStrings: true,
    overwriteExisting: false,
    discoveryMethod: "hybrid",
    ...overrides,
  };
}

function workspaceIdOf(req: Request): string | null {
  const id = String((req as any).workspace?.id || "").trim();
  return UUID_RE.test(id) ? id : null;
}

/** A job is visible to members of its workspace; older jobs without one only to their creator. */
function canAccessJob(req: Request, job: SiteCrawlJob | null): job is SiteCrawlJob {
  if (!job) return false;
  const userId = String((req.user as any)?.id || "");
  const workspaceId = workspaceIdOf(req);
  if (job.workspace_id) return !!workspaceId && job.workspace_id === workspaceId;
  return job.user_id === userId;
}

async function loadJob(req: Request, res: Response): Promise<SiteCrawlJob | null> {
  const jobId = String(req.params.jobId || "");
  if (!UUID_RE.test(jobId)) {
    res.status(404).json({ success: false, error: "Crawl not found" });
    return null;
  }
  await ensureSiteCrawlSchema();
  const job = await getCrawlJob(jobId);
  if (!canAccessJob(req, job)) {
    res.status(404).json({ success: false, error: "Crawl not found" });
    return null;
  }
  return job;
}

async function trialDecisionFor(user: any, now: Date): Promise<CrawlTrialDecision> {
  const since = trialStart(user);
  const counts = await countUserCrawls(String(user.id), since, new Date(now.getTime() - WEEK_MS));
  return decideCrawlTrialQuota(counts.week, counts.total);
}

/** GET /api/site-crawl/quota — what this user can run right now. */
export async function getCrawlQuota(req: Request, res: Response): Promise<Response> {
  const user = req.user as any;
  await ensureSiteCrawlSchema();
  const now = new Date();
  const ent = resolveCrawlEntitlement(user, now);
  const workspaceId = workspaceIdOf(req);
  const active = workspaceId ? await listActiveWorkspaceCrawls(workspaceId) : [];
  const trial = ent.allowed && ent.trial ? await trialDecisionFor(user, now) : null;
  return res.json({
    success: true,
    enabled: isSiteCrawlEnabled(),
    allowed: ent.allowed,
    tier: ent.tier,
    page_cap: ent.pageCap,
    max_depth: ent.maxDepth,
    max_active_crawls: ent.maxActiveCrawls,
    active_crawls: active.length,
    trial: trial
      ? {
          used_this_week: trial.usedThisWeek,
          used_total: trial.usedTotal,
          weekly_limit: trial.weeklyLimit,
          total_limit: trial.totalLimit,
          can_start: trial.allowed,
          message: trial.error ?? null,
        }
      : null,
  });
}

/** GET /api/site-crawl?siteId= — crawl history for one site (or the whole workspace). */
export async function listSiteCrawls(req: Request, res: Response): Promise<Response> {
  const workspaceId = workspaceIdOf(req);
  if (!workspaceId) return res.status(403).json({ success: false, error: "Workspace context required" });
  const rawSite = String(req.query.siteId || "").trim();
  if (rawSite && !UUID_RE.test(rawSite)) return res.status(400).json({ success: false, error: "Invalid site" });
  await ensureSiteCrawlSchema();
  const rows = await listCrawlJobs(workspaceId, rawSite || null, Number(req.query.limit) || 20);
  return res.json({ success: true, data: rows });
}

export async function startSiteCrawl(req: Request, res: Response): Promise<Response | void> {
  if (!isSiteCrawlEnabled()) {
    return res.status(503).json({
      success: false,
      code: "SITE_CRAWL_DISABLED",
      error: "The site crawl is switched off right now. Try again later.",
    });
  }

  const user = req.user as any;
  if (!user?.id) return res.status(401).json({ success: false, error: "Authentication required" });

  const workspaceId = workspaceIdOf(req);
  if (!workspaceId) return res.status(403).json({ success: false, error: "Workspace context required" });

  await ensureSiteCrawlSchema();

  const now = new Date();
  const ent = resolveCrawlEntitlement(user, now);
  if (!ent.allowed) {
    return res.status(403).json({ success: false, code: ent.code, error: ent.error, required_tier: "alignment" });
  }

  // 1. Site: must be one of this workspace's sites.
  const siteId = String(req.body?.siteId || "").trim();
  if (!UUID_RE.test(siteId)) {
    return res.status(400).json({ success: false, code: "SITE_REQUIRED", error: "Pick a site to crawl." });
  }
  const site = await getWorkspaceSite(workspaceId, siteId);
  if (!site) return res.status(404).json({ success: false, code: "SITE_NOT_FOUND", error: "Site not found in this workspace." });

  // 2. Root URL: on that site's domain.
  const rootUrl = resolveRootUrl(req.body?.rootUrl, site.domain);
  if (!rootUrl) return res.status(400).json({ success: false, code: "INVALID_URL", error: "Enter a valid web address." });
  if (!rootMatchesSite(rootUrl, site.domain)) {
    return res.status(400).json({
      success: false,
      code: "ROOT_NOT_ON_SITE",
      error: `The start address must be on ${site.domain}. Pick the matching site or change the address.`,
    });
  }

  // 3. Trial allowance (Alignment free trial: 2 per week, 4 in total).
  if (ent.trial) {
    const decision = await trialDecisionFor(user, now);
    if (!decision.allowed) {
      return res.status(429).json({
        success: false,
        code: decision.code,
        error: decision.error,
        used_this_week: decision.usedThisWeek,
        used_total: decision.usedTotal,
        weekly_limit: decision.weeklyLimit,
        total_limit: decision.totalLimit,
      });
    }
  }

  // 4. One crawl per site at a time, and a per-workspace ceiling by tier.
  const active = await listActiveWorkspaceCrawls(workspaceId);
  const runningForSite = active.find((a) => a.site_id === site.id);
  if (runningForSite) {
    return res.status(409).json({
      success: false,
      code: "CRAWL_ALREADY_RUNNING",
      error: "A crawl of this site is already running.",
      job_id: runningForSite.id,
    });
  }
  if (active.length >= ent.maxActiveCrawls) {
    return res.status(429).json({
      success: false,
      code: "TOO_MANY_ACTIVE_CRAWLS",
      error: `Your plan runs ${ent.maxActiveCrawls} crawl${ent.maxActiveCrawls === 1 ? "" : "s"} at a time. Wait for the current one to finish.`,
    });
  }

  const userOpts = parseUserCrawlOptions(req.body?.options);
  const pageCap = clampPageCap(req.body?.pageCap, ent.pageCap);
  const options = buildOptions({
    maxDepth: clampDepth(req.body?.maxDepth ?? userOpts.maxDepth),
    discoveryMethod: parseDiscoveryMethod(req.body?.discoveryMethod ?? userOpts.discoveryMethod),
  });

  const job = await createCrawlJob({
    userId: String(user.id),
    workspaceId,
    siteId: site.id,
    tier: ent.tier,
    rootUrl,
    inputSource: "sitemap",
    pageCap,
    concurrency: ent.concurrency,
    options,
  });

  console.log(
    `[SiteCrawl] job=${job.id} created site=${site.id} root=${rootUrl} cap=${pageCap} depth=${options.maxDepth} method=${options.discoveryMethod} trial=${ent.trial}`,
  );

  res.status(202).json({
    success: true,
    status: "pending",
    job_id: job.id,
    site_id: site.id,
    root_url: rootUrl,
    page_cap: pageCap,
    max_depth: options.maxDepth,
    discovery_method: options.discoveryMethod,
    concurrency: ent.concurrency,
    trial: ent.trial,
  });

  const runner = createDefaultAuditRunner(rootUrl);
  setImmediate(() => {
    kickoffCrawl(job, options, pageCap, runner).catch(async (err: any) => {
      console.error(`[SiteCrawl] job=${job.id} kickoff failed: ${err?.message || err}`);
      await updateCrawlJobStatus(job.id, "failed", {
        error: "The crawl could not start. Try again.",
        completed_at: new Date().toISOString(),
      }).catch(() => undefined);
    });
  });
}

async function kickoffCrawl(
  job: SiteCrawlJob,
  options: CrawlJobOptions,
  pageCap: number,
  runner: AuditRunner,
): Promise<void> {
  await updateCrawlJobStatus(job.id, "discovering");

  const result = await discoverUrls(job.root_url, options, pageCap);
  const urls: DiscoveredUrl[] = result.urls;

  if (urls.length === 0) {
    await updateCrawlJobStatus(job.id, "failed", {
      error: "No pages could be found. The site may block crawlers in robots.txt, or the start page did not load.",
      completed_at: new Date().toISOString(),
    });
    return;
  }

  await bulkInsertPageJobs(job.id, urls);
  await updateCrawlJobStatus(job.id, "queued", { total_urls: urls.length });

  const current = await getCrawlJob(job.id);
  if (current && current.status !== "cancelled") {
    await startCrawlWorker(current, runner);
  }
}

/**
 * Called at startup: picks up crawls a restart left mid-run. Their remaining
 * pages are still queued in site_crawl_pages, so the worker continues from
 * where it stopped. Crawls interrupted while finding pages are marked failed.
 */
export async function resumeInterruptedCrawls(): Promise<number> {
  if (!isSiteCrawlEnabled()) return 0;
  await ensureSiteCrawlSchema();
  await failStaleDiscoveringJobs();
  const jobs = await listResumableCrawlJobs();
  for (const job of jobs) {
    void startCrawlWorker(job, createDefaultAuditRunner(job.root_url)).catch((err: any) => {
      console.warn(`[SiteCrawl] resume failed job=${job.id}: ${err?.message || err}`);
    });
  }
  return jobs.length;
}

export async function streamCrawlProgress(req: Request, res: Response): Promise<Response | void> {
  const job = await loadJob(req, res);
  if (!job) return;
  const jobId = job.id;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const send = (data: object) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  const interval = setInterval(async () => {
    try {
      const progress = await getCrawlProgress(jobId);
      send(progress);
      if (progress.status && ["completed", "failed", "cancelled"].includes(progress.status)) {
        clearInterval(interval);
        res.write("event: done\ndata: {}\n\n");
        res.end();
      }
    } catch {
      clearInterval(interval);
      res.end();
    }
  }, 2_000);

  req.on("close", () => clearInterval(interval));
}

export async function getCrawlProgressSnapshot(req: Request, res: Response): Promise<Response | void> {
  const job = await loadJob(req, res);
  if (!job) return;
  const progress = await getCrawlProgress(job.id);
  return res.json({ ...progress, site_id: job.site_id ?? null, root_url: job.root_url });
}

export async function getCrawlReport(req: Request, res: Response): Promise<Response | void> {
  const job = await loadJob(req, res);
  if (!job) return;
  const report = await getRollupReport(job.id);
  return res.json({ success: true, report });
}

export async function getCrawlHealthReport(req: Request, res: Response): Promise<Response | void> {
  const job = await loadJob(req, res);
  if (!job) return;
  const report = await getSiteHealthReport(job.id);
  if (!report) {
    return res.status(404).json({ success: false, error: "Health report not available yet" });
  }
  return res.json({ success: true, report });
}

/** GET /api/site-crawl/:jobId/results — per-page AI readiness view of one crawl. */
export async function getCrawlResults(req: Request, res: Response): Promise<Response | void> {
  const job = await loadJob(req, res);
  if (!job) return;
  const [rows, edges, health] = await Promise.all([
    getCrawlPageDetails(job.id, job.workspace_id),
    getCrawlEdges(job.id),
    getSiteHealthReport(job.id),
  ]);
  const issuesByUrl = new Map<string, SiteHealthIssueType[]>();
  for (const p of health?.pages ?? []) issuesByUrl.set(p.url, p.issues);
  return res.json({ success: true, data: buildAiCrawlResult(job, rows, edges, issuesByUrl) });
}

/**
 * GET /api/site-crawl/:jobId/graph — the Navigation Graph: pages as nodes and
 * the internal links the crawl observed in their HTML as edges, each with its
 * provenance (crawl job, page it was seen on, when that page was fetched).
 */
export async function getCrawlGraph(req: Request, res: Response): Promise<Response | void> {
  const job = await loadJob(req, res);
  if (!job) return;
  const [rows, links] = await Promise.all([getCrawlPageDetails(job.id, job.workspace_id), getCrawlLinks(job.id)]);
  return res.json({ success: true, data: buildNavigationGraph(job, rows, links) });
}

export async function cancelSiteCrawl(req: Request, res: Response): Promise<Response | void> {
  const job = await loadJob(req, res);
  if (!job) return;
  if (["completed", "failed", "cancelled"].includes(job.status)) {
    return res.json({ success: true, status: job.status });
  }
  stopCrawlWorker(job.id);
  await updateCrawlJobStatus(job.id, "cancelled", { completed_at: new Date().toISOString() });
  return res.json({ success: true, status: "cancelled" });
}

export async function getWorkerHealth(_req: Request, res: Response): Promise<Response> {
  return res.json({ success: true, workers: getWorkerStatus() });
}
