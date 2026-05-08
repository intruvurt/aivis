import { getPool } from "../postgresql.js";
import type {
  CanonicalTier,
  CrawlJobOptions,
  CrawlJobStatus,
  CrawlProgress,
  DiscoveredUrl,
  PageCrawlJob,
  PageJobStatus,
  SiteCrawlJob,
} from "./types.js";

export const SITE_CRAWL_MIGRATIONS = `
CREATE TABLE IF NOT EXISTS site_crawl_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  root_url TEXT NOT NULL,
  input_source TEXT NOT NULL DEFAULT 'sitemap',
  status TEXT NOT NULL DEFAULT 'pending',
  total_urls INTEGER NOT NULL DEFAULT 0,
  completed_urls INTEGER NOT NULL DEFAULT 0,
  failed_urls INTEGER NOT NULL DEFAULT 0,
  skipped_urls INTEGER NOT NULL DEFAULT 0,
  page_cap INTEGER NOT NULL DEFAULT 50,
  concurrency INTEGER NOT NULL DEFAULT 4,
  checkpoint_cursor INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  options JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS site_crawl_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crawl_job_id UUID NOT NULL REFERENCES site_crawl_jobs(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  depth INTEGER NOT NULL DEFAULT 0,
  discovered_from TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
  error TEXT,
  visibility_score INTEGER,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  UNIQUE(crawl_job_id, url)
);

CREATE INDEX IF NOT EXISTS idx_site_crawl_pages_job_status ON site_crawl_pages(crawl_job_id, status);
CREATE INDEX IF NOT EXISTS idx_site_crawl_pages_job_pending ON site_crawl_pages(crawl_job_id, queued_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_site_crawl_jobs_status ON site_crawl_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_audits_batch_id ON audits(batch_id) WHERE batch_id IS NOT NULL;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS batch_id UUID;
`;

let schemaReady = false;

export async function ensureSiteCrawlSchema(): Promise<void> {
  if (schemaReady) return;
  await getPool().query(SITE_CRAWL_MIGRATIONS);
  schemaReady = true;
}

export async function createCrawlJob(
  userId: string,
  workspaceId: string | null,
  tier: CanonicalTier,
  rootUrl: string,
  inputSource: string,
  pageCap: number,
  concurrency: number,
  options: CrawlJobOptions,
): Promise<SiteCrawlJob> {
  const { rows } = await getPool().query<SiteCrawlJob>(
    `INSERT INTO site_crawl_jobs
      (user_id, workspace_id, tier, root_url, input_source, page_cap, concurrency, options)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
     RETURNING *`,
    [userId, workspaceId, tier, rootUrl, inputSource, pageCap, concurrency, JSON.stringify(options)],
  );
  return rows[0];
}

export async function getCrawlJob(jobId: string): Promise<SiteCrawlJob | null> {
  const { rows } = await getPool().query<SiteCrawlJob>(
    "SELECT * FROM site_crawl_jobs WHERE id = $1",
    [jobId],
  );
  return rows[0] ?? null;
}

export async function updateCrawlJobStatus(
  jobId: string,
  status: CrawlJobStatus,
  extra: Partial<Pick<SiteCrawlJob, "total_urls" | "error" | "started_at" | "completed_at" | "checkpoint_cursor">> = {},
): Promise<void> {
  const sets = ["status = $2"];
  const params: unknown[] = [jobId, status];

  if (extra.total_urls !== undefined) {
    sets.push(`total_urls = $${params.length + 1}`);
    params.push(extra.total_urls);
  }
  if (extra.error !== undefined) {
    sets.push(`error = $${params.length + 1}`);
    params.push(extra.error);
  }
  if (extra.started_at !== undefined) {
    sets.push(`started_at = $${params.length + 1}`);
    params.push(extra.started_at);
  }
  if (extra.completed_at !== undefined) {
    sets.push(`completed_at = $${params.length + 1}`);
    params.push(extra.completed_at);
  }
  if (extra.checkpoint_cursor !== undefined) {
    sets.push(`checkpoint_cursor = $${params.length + 1}`);
    params.push(extra.checkpoint_cursor);
  }

  await getPool().query(`UPDATE site_crawl_jobs SET ${sets.join(", ")} WHERE id = $1`, params);
}

export async function incrementJobCounters(
  jobId: string,
  delta: { completed?: number; failed?: number; skipped?: number },
): Promise<void> {
  const updates: string[] = [];
  if (delta.completed) updates.push(`completed_urls = completed_urls + ${delta.completed}`);
  if (delta.failed) updates.push(`failed_urls = failed_urls + ${delta.failed}`);
  if (delta.skipped) updates.push(`skipped_urls = skipped_urls + ${delta.skipped}`);
  if (updates.length === 0) return;
  await getPool().query(`UPDATE site_crawl_jobs SET ${updates.join(", ")} WHERE id = $1`, [jobId]);
}

export async function bulkInsertPageJobs(crawlJobId: string, urls: DiscoveredUrl[]): Promise<void> {
  if (urls.length === 0) return;
  const pool = getPool();
  const chunkSize = 500;

  for (let i = 0; i < urls.length; i += chunkSize) {
    const chunk = urls.slice(i, i + chunkSize);
    const values = chunk.map((_, j) => {
      const base = j * 4;
      return `($${base + 1},$${base + 2},$${base + 3},$${base + 4})`;
    }).join(",");
    const params = chunk.flatMap((u) => [crawlJobId, u.url, u.depth, u.discovered_from]);

    await pool.query(
      `INSERT INTO site_crawl_pages (crawl_job_id, url, depth, discovered_from)
       VALUES ${values}
       ON CONFLICT (crawl_job_id, url) DO NOTHING`,
      params,
    );
  }
}

export async function claimNextPageBatch(
  crawlJobId: string,
  batchSize: number,
  _workerId: string,
): Promise<PageCrawlJob[]> {
  const { rows } = await getPool().query<PageCrawlJob>(
    `UPDATE site_crawl_pages
     SET status = 'running', started_at = NOW(), attempt_count = attempt_count + 1
     WHERE id IN (
       SELECT id
       FROM site_crawl_pages
       WHERE crawl_job_id = $1
         AND status = 'pending'
         AND queued_at <= NOW()
         AND attempt_count < 3
       ORDER BY queued_at ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [crawlJobId, batchSize],
  );
  return rows;
}

export async function markPageComplete(
  pageId: string,
  auditId: string | null,
  score: number | null,
): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_pages
     SET status = 'completed', completed_at = NOW(), audit_id = $2, visibility_score = $3, error = NULL
     WHERE id = $1`,
    [pageId, auditId, score],
  );
}

export async function markPageFailed(
  pageId: string,
  error: string,
  attemptCount: number,
): Promise<void> {
  const nextStatus: PageJobStatus = attemptCount >= 3 ? "failed" : "pending";
  await getPool().query(
    `UPDATE site_crawl_pages
     SET status = $2,
         started_at = NULL,
         queued_at = CASE WHEN $2 = 'pending' THEN NOW() + INTERVAL '3 seconds' ELSE queued_at END,
         error = $3
     WHERE id = $1`,
    [pageId, nextStatus, error.slice(0, 500)],
  );
}

export async function markPageRateLimited(pageId: string, retryAfterMs: number): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_pages
     SET status = 'pending', started_at = NULL,
         queued_at = NOW() + ($2 || ' milliseconds')::INTERVAL
     WHERE id = $1`,
    [pageId, retryAfterMs],
  );
}

export async function markPageSkipped(pageId: string, reason: string): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_pages
     SET status = 'skipped', error = $2, completed_at = NOW()
     WHERE id = $1`,
    [pageId, reason.slice(0, 500)],
  );
}

export async function requeueStalledPages(crawlJobId: string, staleAfterMs = 120_000): Promise<number> {
  const { rowCount } = await getPool().query(
    `UPDATE site_crawl_pages
     SET status = 'pending', started_at = NULL
     WHERE crawl_job_id = $1
       AND status = 'running'
       AND started_at < NOW() - ($2 || ' milliseconds')::INTERVAL`,
    [crawlJobId, staleAfterMs],
  );
  return rowCount ?? 0;
}

export async function getCrawlProgress(jobId: string): Promise<CrawlProgress> {
  const pool = getPool();
  const [jobRes, statsRes, lowestRes, issuesRes, avgRes] = await Promise.all([
    pool.query<{ total_urls: number; started_at: string | null }>(
      "SELECT total_urls, started_at FROM site_crawl_jobs WHERE id = $1",
      [jobId],
    ),
    pool.query<{ status: string; cnt: string }>(
      "SELECT status, COUNT(*)::text AS cnt FROM site_crawl_pages WHERE crawl_job_id = $1 GROUP BY status",
      [jobId],
    ),
    pool.query<{ url: string; visibility_score: number }>(
      `SELECT url, visibility_score
       FROM site_crawl_pages
       WHERE crawl_job_id = $1 AND status = 'completed' AND visibility_score IS NOT NULL
       ORDER BY visibility_score ASC
       LIMIT 5`,
      [jobId],
    ),
    pool.query<{ rule: string | null; cnt: string }>(
      `SELECT (a.result->>'topIssue')::text AS rule, COUNT(*)::text AS cnt
       FROM site_crawl_pages p
       JOIN audits a ON a.id = p.audit_id
       WHERE p.crawl_job_id = $1
         AND a.result->>'topIssue' IS NOT NULL
       GROUP BY (a.result->>'topIssue')
       ORDER BY cnt DESC
       LIMIT 5`,
      [jobId],
    ),
    pool.query<{ avg: string | null }>(
      `SELECT AVG(visibility_score)::text AS avg
       FROM site_crawl_pages
       WHERE crawl_job_id = $1 AND status = 'completed' AND visibility_score IS NOT NULL`,
      [jobId],
    ),
  ]);

  const total = jobRes.rows[0]?.total_urls ?? 0;
  const startedAt = jobRes.rows[0]?.started_at;

  const statusMap: Record<string, number> = {};
  for (const row of statsRes.rows) statusMap[row.status] = Number.parseInt(row.cnt, 10);

  const completed = statusMap.completed ?? 0;
  const failed = statusMap.failed ?? 0;
  const skipped = statusMap.skipped ?? 0;
  const running = statusMap.running ?? 0;
  const pending = statusMap.pending ?? 0;

  const done = completed + failed + skipped;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  let etaSeconds: number | null = null;
  if (startedAt && done > 0 && pending > 0) {
    const elapsedMs = new Date().getTime() - new Date(startedAt).getTime();
    const ratePerMs = done / Math.max(elapsedMs, 1);
    etaSeconds = ratePerMs > 0 ? Math.round(pending / ratePerMs / 1000) : null;
  }

  return {
    job_id: jobId,
    total,
    completed,
    failed,
    skipped,
    running,
    pending,
    percent,
    eta_seconds: etaSeconds,
    avg_score: avgRes.rows[0]?.avg ? Math.round(Number.parseFloat(avgRes.rows[0].avg)) : null,
    lowest_scoring: lowestRes.rows.map((r) => ({ url: r.url, score: r.visibility_score })),
    top_issues: issuesRes.rows
      .filter((r) => !!r.rule)
      .map((r) => ({ rule: String(r.rule), count: Number.parseInt(r.cnt, 10) })),
  };
}

export async function getRollupReport(jobId: string): Promise<Record<string, unknown> | null> {
  const { rows } = await getPool().query(
    `SELECT
      j.root_url,
      j.total_urls,
      j.completed_urls,
      j.failed_urls,
      j.skipped_urls,
      j.created_at,
      j.completed_at,
      j.input_source,
      ROUND(AVG(p.visibility_score)) AS avg_score,
      MIN(p.visibility_score) AS min_score,
      MAX(p.visibility_score) AS max_score,
      COUNT(CASE WHEN p.visibility_score >= 80 THEN 1 END) AS excellent_pages,
      COUNT(CASE WHEN p.visibility_score >= 60 AND p.visibility_score < 80 THEN 1 END) AS good_pages,
      COUNT(CASE WHEN p.visibility_score >= 40 AND p.visibility_score < 60 THEN 1 END) AS fair_pages,
      COUNT(CASE WHEN p.visibility_score < 40 THEN 1 END) AS poor_pages
     FROM site_crawl_jobs j
     LEFT JOIN site_crawl_pages p ON p.crawl_job_id = j.id AND p.status = 'completed'
     WHERE j.id = $1
     GROUP BY j.id`,
    [jobId],
  );
  return rows[0] ?? null;
}
