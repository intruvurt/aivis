import type { Request, Response } from "express";
import { randomUUID } from "crypto";
import {
  bulkInsertPageJobs,
  createCrawlJob,
  ensureSiteCrawlSchema,
  getCrawlJob,
  getCrawlProgress,
  getRollupReport,
  getSiteHealthReport,
  savePageHealth,
  savePageLinks,
  updateCrawlJobStatus,
} from "../services/siteCrawl/siteCrawlDb.js";
import { extractPageHealth } from "../services/siteCrawl/pageHealthExtractor.js";
import {
  discoverUrls,
  normalizeUrl,
  parseUrlsFromCsv,
  parseUrlsFromJson,
  parseUrlsFromTxt,
} from "../services/siteCrawl/urlDiscovery.js";
import {
  CRAWL_CONCURRENCY,
  CRAWL_TIER_LIMITS,
  type CanonicalTier,
  type CrawlJobOptions,
  type DiscoveredUrl,
} from "../services/siteCrawl/types.js";
import { getWorkerStatus, startCrawlWorker, stopCrawlWorker, type AuditRunner } from "../services/siteCrawl/crawlWorker.js";
import { scrapeWebsite } from "../services/scraper.js";
import { extractEvidenceFromScrapedData } from "../services/audit/evidenceLedger.js";
import { evaluateRules, computeScore as computeRuleScore } from "../services/audit/ruleEngine.js";

const SITE_CRAWL_PUBLIC_ENABLED = String(process.env.ENABLE_SITE_CRAWL_JOBS || "false").trim().toLowerCase() === "true";

function createDefaultAuditRunner(rootUrl: string): AuditRunner {
  return async (url, _userId, _workspaceId, tier, crawlJobId) => {
    const [scrape, health] = await Promise.all([
      scrapeWebsite(url, { tier: tier as CanonicalTier }),
      extractPageHealth(url, rootUrl),
    ]);

    const evidence = extractEvidenceFromScrapedData(randomUUID(), scrape);
    const ruleResults = evaluateRules(evidence.items, evidence.contradictions.length);
    const ruleSnapshot = computeRuleScore(ruleResults, evidence.items, evidence.contradictions.length);

    if (crawlJobId) {
      await Promise.all([
        savePageHealth(crawlJobId, url, health),
        savePageLinks(crawlJobId, url, health.outlinks),
      ]).catch(() => {/* non-fatal */});
    }

    return {
      auditId: null,
      score: Number.isFinite(ruleSnapshot.finalScore) ? Math.round(ruleSnapshot.finalScore) : null,
    };
  };
}

function getPageCap(tier: CanonicalTier, requested?: number): number {
  const max = CRAWL_TIER_LIMITS[tier] ?? 0;
  if (max <= 0) return 0;
  if (!requested || requested <= 0) return max;
  return Math.min(requested, max);
}

function buildOptions(overrides: Partial<CrawlJobOptions> = {}): CrawlJobOptions {
  return {
    respectRobotsTxt: true,
    followExternalLinks: false,
    maxDepth: 4,
    includePatterns: [],
    excludePatterns: ["/wp-admin", "/admin", "/login", "\\.pdf$", "\\.zip$"],
    deduplicateQueryStrings: true,
    overwriteExisting: false,
    ...overrides,
  };
}

export async function startSiteCrawl(req: Request, res: Response): Promise<Response | void> {
  if (!SITE_CRAWL_PUBLIC_ENABLED) {
    return res.status(423).json({
      success: false,
      code: "SITE_CRAWL_DISABLED",
      error: "Site crawl launch is temporarily disabled while QA and rollout hardening complete.",
    });
  }

  const user = req.user as any;
  if (!user?.id) return res.status(401).json({ success: false, error: "Authentication required" });

  await ensureSiteCrawlSchema();

  const tier = ((user?.tier as CanonicalTier) || "observer") as CanonicalTier;
  const requestedCap = Number.parseInt(String(req.body?.pageCap || ""), 10);
  const pageCap = getPageCap(tier, Number.isFinite(requestedCap) ? requestedCap : undefined);

  if (!pageCap) {
    return res.status(403).json({
      success: false,
      code: "TIER_INSUFFICIENT",
      error: "Site crawl is not available on your current tier.",
    });
  }

  const inputSource = String(req.body?.inputSource || "sitemap").trim();
  const options = buildOptions(req.body?.options ? JSON.parse(String(req.body.options)) : {});
  const concurrency = CRAWL_CONCURRENCY[tier] ?? 1;
  const workspaceId = (req as any).workspace?.id ?? null;

  const rawRoot = String(req.body?.rootUrl || "").trim();
  const rootUrl = rawRoot ? normalizeUrl(rawRoot) : null;

  let seedUrls: string[] = [];
  if (["csv", "json", "txt"].includes(inputSource)) {
    const file = (req as any).file as { buffer?: Buffer } | undefined;
    const inline = req.body?.rawContent ? String(req.body.rawContent) : "";
    const bodyUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];

    let content = "";
    if (file?.buffer) content = file.buffer.toString("utf-8");
    else if (inline) content = inline;
    else if (bodyUrls.length > 0) {
      seedUrls = bodyUrls
        .map((u: unknown) => normalizeUrl(String(u || "").trim()))
        .filter((u: string | null): u is string => !!u);
    }

    if (content) {
      if (inputSource === "csv") seedUrls = parseUrlsFromCsv(content);
      if (inputSource === "json") seedUrls = parseUrlsFromJson(content);
      if (inputSource === "txt") seedUrls = parseUrlsFromTxt(content);
    }

    seedUrls = [...new Set(seedUrls)].slice(0, pageCap);
    if (seedUrls.length === 0) {
      return res.status(400).json({ success: false, error: "No valid URLs found in upload." });
    }
  } else if (["sitemap", "deep_discovery"].includes(inputSource)) {
    if (!rootUrl) {
      return res.status(400).json({ success: false, error: "rootUrl is required for sitemap/discovery." });
    }
  } else {
    return res.status(400).json({ success: false, error: `Unknown inputSource: ${inputSource}` });
  }

  const effectiveRoot = rootUrl || (seedUrls[0] ? new URL(seedUrls[0]).origin : null);
  if (!effectiveRoot) {
    return res.status(400).json({ success: false, error: "Could not determine root URL." });
  }

  const job = await createCrawlJob(
    String(user.id),
    workspaceId,
    tier,
    effectiveRoot,
    inputSource,
    pageCap,
    Math.max(1, concurrency),
    options,
  );

  res.json({
    success: true,
    status: "pending",
    job_id: job.id,
    root_url: effectiveRoot,
    input_source: inputSource,
    page_cap: pageCap,
    concurrency,
    message: "Crawl job created. Discovery will continue asynchronously.",
  });

  const runner = createDefaultAuditRunner(effectiveRoot);
  setImmediate(() => {
    kickoffCrawl(job, seedUrls, options, pageCap, runner).catch(async (err: any) => {
      await updateCrawlJobStatus(job.id, "failed", { error: String(err?.message || "Kickoff failed") });
    });
  });
}

async function kickoffCrawl(
  job: { id: string; root_url: string },
  seedUrls: string[],
  options: CrawlJobOptions,
  pageCap: number,
  runner: AuditRunner,
): Promise<void> {
  await updateCrawlJobStatus(job.id, "discovering");

  let urls: DiscoveredUrl[] = [];
  if (seedUrls.length > 0) {
    urls = seedUrls.map((url) => ({ url, depth: 0, source: "input", discovered_from: null }));
  } else {
    const result = await discoverUrls(job.root_url, options, pageCap);
    urls = result.urls;
  }

  if (urls.length === 0) {
    await updateCrawlJobStatus(job.id, "failed", {
      error: "No URLs discovered. Check sitemap, robots.txt, and URL filters.",
    });
    return;
  }

  await bulkInsertPageJobs(job.id, urls);
  await updateCrawlJobStatus(job.id, "queued", { total_urls: urls.length });

  const current = await getCrawlJob(job.id);
  if (current) {
    await startCrawlWorker(current, runner);
  }
}

export async function streamCrawlProgress(req: Request, res: Response): Promise<Response | void> {
  const user = req.user as any;
  const jobId = String(req.params.jobId || "");

  const job = await getCrawlJob(jobId);
  if (!job || job.user_id !== String(user?.id || "")) {
    return res.status(404).json({ success: false, error: "Job not found" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const send = (data: object) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  const interval = setInterval(async () => {
    try {
      const progress = await getCrawlProgress(jobId);
      const latest = await getCrawlJob(jobId);
      send(progress);

      const terminal = latest && ["completed", "failed", "cancelled"].includes(latest.status);
      if (terminal && progress.pending === 0 && progress.running === 0) {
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

export async function getCrawlProgressSnapshot(req: Request, res: Response): Promise<Response> {
  const user = req.user as any;
  const jobId = String(req.params.jobId || "");
  const job = await getCrawlJob(jobId);
  if (!job || job.user_id !== String(user?.id || "")) {
    return res.status(404).json({ success: false, error: "Not found" });
  }
  const progress = await getCrawlProgress(jobId);
  return res.json(progress);
}

export async function getCrawlReport(req: Request, res: Response): Promise<Response> {
  const user = req.user as any;
  const jobId = String(req.params.jobId || "");
  const job = await getCrawlJob(jobId);
  if (!job || job.user_id !== String(user?.id || "")) {
    return res.status(404).json({ success: false, error: "Not found" });
  }
  const report = await getRollupReport(jobId);
  return res.json({ success: true, report });
}

export async function getCrawlHealthReport(req: Request, res: Response): Promise<Response> {
  const user = req.user as any;
  const jobId = String(req.params.jobId || "");
  const job = await getCrawlJob(jobId);
  if (!job || job.user_id !== String(user?.id || "")) {
    return res.status(404).json({ success: false, error: "Not found" });
  }
  const report = await getSiteHealthReport(jobId);
  if (!report) {
    return res.status(404).json({ success: false, error: "Health report not available yet" });
  }
  return res.json({ success: true, report });
}

export async function cancelSiteCrawl(req: Request, res: Response): Promise<Response> {
  const user = req.user as any;
  const jobId = String(req.params.jobId || "");
  const job = await getCrawlJob(jobId);
  if (!job || job.user_id !== String(user?.id || "")) {
    return res.status(404).json({ success: false, error: "Not found" });
  }

  stopCrawlWorker(jobId);
  await updateCrawlJobStatus(jobId, "cancelled", { completed_at: new Date().toISOString() });
  return res.json({ success: true });
}

export async function getWorkerHealth(_req: Request, res: Response): Promise<Response> {
  return res.json({ success: true, workers: getWorkerStatus() });
}
