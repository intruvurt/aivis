import { getPool } from "../postgresql.js";
import type {
  CanonicalTier,
  CrawlJobOptions,
  CrawlJobStatus,
  CrawlProgress,
  DiscoveredUrl,
  PageCrawlJob,
  PageHealthSnapshot,
  PageJobStatus,
  SiteCrawlJob,
  SiteHealthIssue,
  SiteHealthIssueType,
  SiteHealthReport,
} from './types.js';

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
-- The column must exist before its index. In the other order, a database whose
-- audits table has no batch_id fails this whole block, every /api/site-crawl
-- route returns 500, and AI Site Crawl shows an error on load.
ALTER TABLE audits ADD COLUMN IF NOT EXISTS batch_id UUID;
CREATE INDEX IF NOT EXISTS idx_audits_batch_id ON audits(batch_id) WHERE batch_id IS NOT NULL;
`;

export const SITE_CRAWL_HEALTH_MIGRATIONS = `
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS http_status_code SMALLINT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS page_title TEXT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS meta_description TEXT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS meta_robots TEXT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS h1 TEXT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS h2_count SMALLINT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS word_count INTEGER;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS canonical_url TEXT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS response_time_ms INTEGER;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS redirect_target TEXT;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS is_indexable BOOLEAN;

CREATE TABLE IF NOT EXISTS site_crawl_links (
  crawl_job_id UUID NOT NULL REFERENCES site_crawl_jobs(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  target_url TEXT NOT NULL,
  PRIMARY KEY (crawl_job_id, source_url, target_url)
);
CREATE INDEX IF NOT EXISTS idx_site_crawl_links_target ON site_crawl_links(crawl_job_id, target_url);
`;

/**
 * Multisite + AI readiness columns (18 Dec 2026). Each crawl belongs to one
 * site in the workspace (workspace_sites). Page rows keep the evidence-backed
 * readiness score, the failing rules behind it and how the page was fetched.
 */
export const SITE_CRAWL_MULTISITE_MIGRATIONS = `
ALTER TABLE site_crawl_jobs ADD COLUMN IF NOT EXISTS site_id UUID REFERENCES workspace_sites(id) ON DELETE SET NULL;
ALTER TABLE site_crawl_jobs ADD COLUMN IF NOT EXISTS discovery_method TEXT;
CREATE INDEX IF NOT EXISTS idx_site_crawl_jobs_ws_site ON site_crawl_jobs(workspace_id, site_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_crawl_jobs_user_created ON site_crawl_jobs(user_id, created_at DESC);
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS top_failing_rules JSONB;
ALTER TABLE site_crawl_pages ADD COLUMN IF NOT EXISTS scrape_method TEXT;
`;

let schemaReady = false;

export async function ensureSiteCrawlSchema(): Promise<void> {
  if (schemaReady) return;
  await getPool().query(SITE_CRAWL_MIGRATIONS);
  await getPool().query(SITE_CRAWL_HEALTH_MIGRATIONS);
  await getPool().query(SITE_CRAWL_MULTISITE_MIGRATIONS);
  schemaReady = true;
}

export interface CreateCrawlJobInput {
  userId: string;
  workspaceId: string | null;
  siteId: string | null;
  tier: CanonicalTier;
  rootUrl: string;
  inputSource: string;
  pageCap: number;
  concurrency: number;
  options: CrawlJobOptions;
}

export async function createCrawlJob(input: CreateCrawlJobInput): Promise<SiteCrawlJob> {
  const { rows } = await getPool().query<SiteCrawlJob>(
    `INSERT INTO site_crawl_jobs
      (user_id, workspace_id, site_id, tier, root_url, input_source, page_cap, concurrency, options, discovery_method)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)
     RETURNING *`,
    [
      input.userId,
      input.workspaceId,
      input.siteId,
      input.tier,
      input.rootUrl,
      input.inputSource,
      input.pageCap,
      input.concurrency,
      JSON.stringify(input.options),
      input.options.discoveryMethod ?? 'hybrid',
    ],
  );
  return rows[0];
}

/** Workspace site row, only if it belongs to the workspace. */
export async function getWorkspaceSite(
  workspaceId: string,
  siteId: string,
): Promise<{ id: string; domain: string; label: string | null } | null> {
  const { rows } = await getPool().query<{ id: string; domain: string; label: string | null }>(
    `SELECT id, domain, label FROM workspace_sites WHERE id = $1::uuid AND workspace_id = $2::uuid`,
    [siteId, workspaceId],
  );
  return rows[0] ?? null;
}

/** Crawls this user started since `since`, and how many of them in the last 7 days. */
export async function countUserCrawls(
  userId: string,
  since: Date,
  weekAgo: Date,
): Promise<{ total: number; week: number }> {
  const { rows } = await getPool().query<{ total: string; week: string }>(
    `SELECT COUNT(*)::text AS total,
            COUNT(*) FILTER (WHERE created_at >= $3)::text AS week
       FROM site_crawl_jobs
      WHERE user_id = $1::uuid AND created_at >= $2`,
    [userId, since.toISOString(), weekAgo.toISOString()],
  );
  return {
    total: Number.parseInt(rows[0]?.total ?? '0', 10) || 0,
    week: Number.parseInt(rows[0]?.week ?? '0', 10) || 0,
  };
}

const ACTIVE_STATUSES = ['pending', 'discovering', 'queued', 'running'];

/** Crawls still in flight in the workspace, newest first. */
export async function listActiveWorkspaceCrawls(
  workspaceId: string,
): Promise<Array<{ id: string; site_id: string | null }>> {
  const { rows } = await getPool().query<{ id: string; site_id: string | null }>(
    `SELECT id, site_id FROM site_crawl_jobs
      WHERE workspace_id = $1::uuid AND status = ANY($2::text[])
        AND created_at > NOW() - INTERVAL '6 hours'
      ORDER BY created_at DESC`,
    [workspaceId, ACTIVE_STATUSES],
  );
  return rows;
}

export interface CrawlJobSummary {
  id: string;
  site_id: string | null;
  root_url: string;
  status: string;
  discovery_method: string | null;
  page_cap: number;
  total_urls: number;
  completed_urls: number;
  failed_urls: number;
  skipped_urls: number;
  avg_score: number | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

/** Crawl history for one site of the workspace (or every site when siteId is null). */
export async function listCrawlJobs(
  workspaceId: string,
  siteId: string | null,
  limit = 20,
): Promise<CrawlJobSummary[]> {
  const { rows } = await getPool().query<CrawlJobSummary>(
    `SELECT j.id, j.site_id, j.root_url, j.status, j.discovery_method, j.page_cap,
            j.total_urls, j.completed_urls, j.failed_urls, j.skipped_urls,
            j.error, j.created_at, j.completed_at,
            (SELECT ROUND(AVG(p.visibility_score))::int FROM site_crawl_pages p
              WHERE p.crawl_job_id = j.id AND p.status = 'completed' AND p.visibility_score IS NOT NULL) AS avg_score
       FROM site_crawl_jobs j
      WHERE j.workspace_id = $1::uuid
        AND ($2::uuid IS NULL OR j.site_id = $2::uuid)
      ORDER BY j.created_at DESC
      LIMIT $3`,
    [workspaceId, siteId, Math.max(1, Math.min(100, limit))],
  );
  return rows;
}

/** Jobs a restart left in flight; the worker can pick them up again. */
export async function listResumableCrawlJobs(): Promise<SiteCrawlJob[]> {
  const { rows } = await getPool().query<SiteCrawlJob>(
    `SELECT * FROM site_crawl_jobs
      WHERE status IN ('queued','running')
        AND created_at > NOW() - INTERVAL '24 hours'
      ORDER BY created_at ASC`,
  );
  return rows;
}

/** Jobs a restart interrupted during discovery cannot resume: mark them failed. */
export async function failStaleDiscoveringJobs(): Promise<number> {
  const { rowCount } = await getPool().query(
    `UPDATE site_crawl_jobs
        SET status = 'failed', error = 'The crawl was interrupted while finding pages. Start it again.', completed_at = NOW()
      WHERE status IN ('pending','discovering')
        AND created_at < NOW() - INTERVAL '10 minutes'`,
  );
  return rowCount ?? 0;
}

export interface CrawlPageDetailRow {
  url: string;
  depth: number;
  status: string;
  error: string | null;
  visibility_score: number | null;
  top_failing_rules: unknown[] | null;
  scrape_method: string | null;
  http_status_code: number | null;
  page_title: string | null;
  canonical_url: string | null;
  word_count: number | null;
  outlinks: number;
  completed_at?: string | null;
  /** Latest completed audit of this URL in the workspace that has a NIST profile (reused, never re-run). */
  audit_id: string | null;
  audit_score: number | null;
  audit_at: string | null;
  nist_rmf_profile: Record<string, unknown> | null;
  /** Latest audit attempt of this URL in the workspace, whatever its outcome. */
  latest_audit_id?: string | null;
  latest_audit_status?: string | null;
  latest_audit_at?: string | null;
  latest_audit_error?: string | null;
}

const NORMALIZED_URL_SQL = (col: string) =>
  `lower(regexp_replace(regexp_replace(${col}, '^https?://(www\\.)?', ''), '/+$', ''))`;

/**
 * Every page of a crawl with its readiness score and, where the workspace has
 * already audited that exact URL, the qualifying completed audit (score, NIST
 * profile, date) and the latest audit attempt (so a failed or running audit
 * can be explained). Only audits in the same workspace are joined, never
 * another tenant's. Crawling never creates an audit.
 */
export async function getCrawlPageDetails(jobId: string, workspaceId: string | null): Promise<CrawlPageDetailRow[]> {
  const { rows } = await getPool().query<CrawlPageDetailRow>(
    `SELECT p.url, p.depth, p.status, p.error, p.visibility_score, p.top_failing_rules,
            p.scrape_method, p.http_status_code, p.page_title, p.canonical_url, p.word_count,
            p.completed_at,
            (SELECT COUNT(*)::int FROM site_crawl_links l WHERE l.crawl_job_id = p.crawl_job_id AND l.source_url = p.url) AS outlinks,
            q.id AS audit_id, q.visibility_score AS audit_score, COALESCE(q.completed_at, q.created_at) AS audit_at,
            q.result->'nist_rmf_profile' AS nist_rmf_profile,
            la.id AS latest_audit_id, la.status AS latest_audit_status, la.created_at AS latest_audit_at,
            la.result->>'error' AS latest_audit_error
       FROM site_crawl_pages p
       LEFT JOIN LATERAL (
         SELECT au.id, au.visibility_score, au.created_at, au.completed_at, au.result
           FROM audits au
          WHERE $2::uuid IS NOT NULL
            AND au.workspace_id = $2::uuid
            AND au.deleted_at IS NULL
            AND COALESCE(au.status, 'completed') IN ('completed', 'complete')
            AND jsonb_typeof(au.result->'nist_rmf_profile') = 'object'
            AND ${NORMALIZED_URL_SQL('au.url')} = ${NORMALIZED_URL_SQL('p.url')}
          ORDER BY au.created_at DESC
          LIMIT 1
       ) q ON TRUE
       LEFT JOIN LATERAL (
         SELECT au.id, au.status, au.created_at, au.result
           FROM audits au
          WHERE $2::uuid IS NOT NULL
            AND au.workspace_id = $2::uuid
            AND au.deleted_at IS NULL
            AND ${NORMALIZED_URL_SQL('au.url')} = ${NORMALIZED_URL_SQL('p.url')}
          ORDER BY au.created_at DESC
          LIMIT 1
       ) la ON TRUE
      WHERE p.crawl_job_id = $1::uuid
      ORDER BY p.depth ASC, p.url ASC`,
    [jobId, workspaceId],
  );
  return rows;
}

/** Every internal link the crawl observed, with when its source page was fetched. */
export async function getCrawlLinks(
  jobId: string,
  limit = 5000,
): Promise<Array<{ source: string; target: string; observed_at: string | null }>> {
  const { rows } = await getPool().query<{ source: string; target: string; observed_at: string | null }>(
    `SELECT l.source_url AS source, l.target_url AS target, s.completed_at AS observed_at
       FROM site_crawl_links l
       LEFT JOIN site_crawl_pages s ON s.crawl_job_id = l.crawl_job_id AND s.url = l.source_url
      WHERE l.crawl_job_id = $1::uuid AND l.source_url <> l.target_url
      LIMIT $2`,
    [jobId, limit],
  );
  return rows;
}

/** Internal links between crawled pages, for the navigation graph. */
export async function getCrawlEdges(jobId: string): Promise<Array<{ source: string; target: string }>> {
  const { rows } = await getPool().query<{ source: string; target: string }>(
    `SELECT l.source_url AS source, l.target_url AS target
       FROM site_crawl_links l
       JOIN site_crawl_pages t ON t.crawl_job_id = l.crawl_job_id AND t.url = l.target_url
      WHERE l.crawl_job_id = $1::uuid
      LIMIT 5000`,
    [jobId],
  );
  return rows;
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

/** Pages still waiting for a (re)try: pending with attempts left. */
export async function countWaitingPages(crawlJobId: string): Promise<number> {
  const { rows } = await getPool().query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM site_crawl_pages
      WHERE crawl_job_id = $1 AND status = 'pending' AND attempt_count < 3`,
    [crawlJobId],
  );
  return Number.parseInt(rows[0]?.cnt ?? '0', 10) || 0;
}

export async function markPageComplete(
  pageId: string,
  auditId: string | null,
  score: number | null,
  extra: { topFailingRules?: unknown[]; scrapeMethod?: string | null } = {},
): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_pages
     SET status = 'completed', completed_at = NOW(), audit_id = $2, visibility_score = $3, error = NULL,
         top_failing_rules = COALESCE($4::jsonb, top_failing_rules),
         scrape_method = COALESCE($5, scrape_method)
     WHERE id = $1`,
    [
      pageId,
      auditId,
      score,
      extra.topFailingRules ? JSON.stringify(extra.topFailingRules) : null,
      extra.scrapeMethod ?? null,
    ],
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
    pool.query<{ total_urls: number; started_at: string | null; status: CrawlJobStatus; error: string | null }>(
      "SELECT total_urls, started_at, status, error FROM site_crawl_jobs WHERE id = $1",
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
      `SELECT COALESCE(r.elem->>'title', r.elem #>> '{}') AS rule, COUNT(*)::text AS cnt
       FROM site_crawl_pages p
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.top_failing_rules, '[]'::jsonb)) AS r(elem)
       WHERE p.crawl_job_id = $1 AND p.status = 'completed'
       GROUP BY 1
       ORDER BY COUNT(*) DESC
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
    status: jobRes.rows[0]?.status,
    error: jobRes.rows[0]?.error ?? null,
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

export async function savePageHealth(
  crawlJobId: string,
  url: string,
  health: PageHealthSnapshot,
): Promise<void> {
  await getPool().query(
    `UPDATE site_crawl_pages SET
       http_status_code = $3,
       page_title = $4,
       meta_description = $5,
       meta_robots = $6,
       h1 = $7,
       h2_count = $8,
       word_count = $9,
       canonical_url = $10,
       response_time_ms = $11,
       redirect_target = $12,
       is_indexable = $13
     WHERE crawl_job_id = $1 AND url = $2`,
    [
      crawlJobId,
      url,
      health.http_status_code,
      health.page_title,
      health.meta_description,
      health.meta_robots,
      health.h1,
      health.h2_count,
      health.word_count,
      health.canonical_url,
      health.response_time_ms,
      health.redirect_target,
      health.is_indexable,
    ],
  );
}

export async function savePageLinks(
  crawlJobId: string,
  sourceUrl: string,
  targetUrls: string[],
): Promise<void> {
  if (targetUrls.length === 0) return;
  const pool = getPool();
  const chunkSize = 500;
  for (let i = 0; i < targetUrls.length; i += chunkSize) {
    const chunk = targetUrls.slice(i, i + chunkSize);
    const values = chunk.map((_, j) => `($1, $2, $${j + 3})`).join(",");
    await pool.query(
      `INSERT INTO site_crawl_links (crawl_job_id, source_url, target_url)
       VALUES ${values}
       ON CONFLICT DO NOTHING`,
      [crawlJobId, sourceUrl, ...chunk],
    );
  }
}

export async function getSiteHealthReport(jobId: string): Promise<SiteHealthReport | null> {
  const pool = getPool();

  const jobRow = await pool.query<{ root_url: string; completed_at: string | null }>(
    "SELECT root_url, completed_at FROM site_crawl_jobs WHERE id = $1",
    [jobId],
  );
  if (!jobRow.rows[0]) return null;
  const { root_url, completed_at } = jobRow.rows[0];

  const [pagesRes, inlinksRes, dupMetaRes, dupTitleRes] = await Promise.all([
    pool.query<{
      id: string;
      url: string;
      http_status_code: number | null;
      page_title: string | null;
      meta_description: string | null;
      h1: string | null;
      word_count: number | null;
      response_time_ms: number | null;
      is_indexable: boolean | null;
      visibility_score: number | null;
      redirect_target: string | null;
    }>(
      `SELECT id, url, http_status_code, page_title, meta_description, h1,
              word_count, response_time_ms, is_indexable, visibility_score, redirect_target
       FROM site_crawl_pages
       WHERE crawl_job_id = $1 AND status IN ('completed','failed')`,
      [jobId],
    ),
    pool.query<{ target_url: string; cnt: string }>(
      `SELECT target_url, COUNT(*)::text AS cnt
       FROM site_crawl_links WHERE crawl_job_id = $1 GROUP BY target_url`,
      [jobId],
    ),
    pool.query<{ meta_description: string }>(
      `SELECT meta_description FROM site_crawl_pages
       WHERE crawl_job_id = $1 AND meta_description IS NOT NULL AND meta_description <> ''
       GROUP BY meta_description HAVING COUNT(*) > 1`,
      [jobId],
    ),
    pool.query<{ page_title: string }>(
      `SELECT page_title FROM site_crawl_pages
       WHERE crawl_job_id = $1 AND page_title IS NOT NULL AND page_title <> ''
       GROUP BY page_title HAVING COUNT(*) > 1`,
      [jobId],
    ),
  ]);

  const inlinkMap = new Map<string, number>();
  for (const row of inlinksRes.rows) inlinkMap.set(row.target_url, Number.parseInt(row.cnt, 10));

  const dupMetas = new Set(dupMetaRes.rows.map((r) => r.meta_description));
  const dupTitles = new Set(dupTitleRes.rows.map((r) => r.page_title));

  const GENERIC_PATTERN = /^AiVIS Cite Ledger page for /i;
  const SLOW_THRESHOLD_MS = 3_000;
  const THIN_THRESHOLD = 200;

  const issues: SiteHealthIssue[] = [];
  const pages = pagesRes.rows.map((p) => {
    const pageIssues: SiteHealthIssueType[] = [];
    const inlinks = inlinkMap.get(p.url) ?? 0;

    if (p.http_status_code === 404 || p.http_status_code === 410) {
      pageIssues.push("broken_link");
      issues.push({ type: "broken_link", severity: "critical", url: p.url, detail: `HTTP ${p.http_status_code}` });
    } else if (p.redirect_target) {
      pageIssues.push("redirect");
      issues.push({ type: "redirect", severity: "info", url: p.url, detail: `→ ${p.redirect_target}` });
    }

    if (!p.page_title) {
      pageIssues.push("missing_title");
      issues.push({ type: "missing_title", severity: "warning", url: p.url, detail: "No <title> tag found" });
    } else if (dupTitles.has(p.page_title)) {
      pageIssues.push("duplicate_title");
      issues.push({ type: "duplicate_title", severity: "warning", url: p.url, detail: `Duplicate: "${p.page_title.slice(0, 60)}"` });
    }

    if (!p.meta_description) {
      pageIssues.push("missing_meta_description");
      issues.push({ type: "missing_meta_description", severity: "warning", url: p.url, detail: "No meta description" });
    } else if (GENERIC_PATTERN.test(p.meta_description) || p.meta_description.length < 50) {
      pageIssues.push("generic_meta_description");
      issues.push({ type: "generic_meta_description", severity: "warning", url: p.url, detail: "Generic or too-short meta description" });
    } else if (dupMetas.has(p.meta_description)) {
      pageIssues.push("duplicate_meta_description");
      issues.push({ type: "duplicate_meta_description", severity: "warning", url: p.url, detail: `Duplicate: "${p.meta_description.slice(0, 60)}"` });
    }

    if (!p.h1) {
      pageIssues.push("missing_h1");
      issues.push({ type: "missing_h1", severity: "warning", url: p.url, detail: "No H1 found" });
    }

    if ((p.word_count ?? 0) < THIN_THRESHOLD && p.http_status_code === 200) {
      pageIssues.push("thin_content");
      issues.push({ type: "thin_content", severity: "info", url: p.url, detail: `${p.word_count ?? 0} words` });
    }

    if (inlinks === 0 && p.http_status_code === 200) {
      pageIssues.push("orphaned_page");
      issues.push({ type: "orphaned_page", severity: "warning", url: p.url, detail: "No internal inlinks detected" });
    }

    if (p.is_indexable === false && p.http_status_code === 200) {
      pageIssues.push("no_index");
      issues.push({ type: "no_index", severity: "info", url: p.url, detail: "noindex directive" });
    }

    if ((p.response_time_ms ?? 0) > SLOW_THRESHOLD_MS) {
      pageIssues.push("slow_page");
      issues.push({ type: "slow_page", severity: "info", url: p.url, detail: `${p.response_time_ms}ms` });
    }

    return {
      url: p.url,
      http_status_code: p.http_status_code,
      page_title: p.page_title,
      meta_description: p.meta_description,
      h1: p.h1,
      word_count: p.word_count,
      response_time_ms: p.response_time_ms,
      is_indexable: p.is_indexable,
      visibility_score: p.visibility_score,
      inlink_count: inlinks,
      issues: pageIssues,
    };
  });

  const pages200 = pagesRes.rows.filter((p) => p.http_status_code === 200).length;
  const pages404 = pagesRes.rows.filter((p) => p.http_status_code === 404 || p.http_status_code === 410).length;
  const pagesRedirect = pagesRes.rows.filter((p) => p.redirect_target).length;
  const pagesError = pagesRes.rows.filter((p) => (p.http_status_code ?? 0) >= 500).length;
  const pagesIndexable = pagesRes.rows.filter((p) => p.is_indexable).length;
  const pagesThin = pages.filter((p) => p.issues.includes("thin_content")).length;
  const pagesMissingMeta = pages.filter((p) => p.issues.includes("missing_meta_description")).length;
  const pagesDupMeta = pages.filter((p) => p.issues.includes("duplicate_meta_description")).length;
  const pagesMissingH1 = pages.filter((p) => p.issues.includes("missing_h1")).length;
  const pagesOrphaned = pages.filter((p) => p.issues.includes("orphaned_page")).length;

  const wordCounts = pagesRes.rows.map((p) => p.word_count ?? 0);
  const responseTimes = pagesRes.rows.map((p) => p.response_time_ms ?? 0);
  const scores = pagesRes.rows.map((p) => p.visibility_score).filter((s): s is number => s !== null);

  const avg = (arr: number[]) => arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;

  return {
    job_id: jobId,
    root_url,
    generated_at: completed_at ?? new Date().toISOString(),
    summary: {
      pages_crawled: pagesRes.rows.length,
      pages_200: pages200,
      pages_404: pages404,
      pages_redirect: pagesRedirect,
      pages_error: pagesError,
      pages_indexable: pagesIndexable,
      pages_thin_content: pagesThin,
      pages_missing_meta: pagesMissingMeta,
      pages_duplicate_meta: pagesDupMeta,
      pages_missing_h1: pagesMissingH1,
      pages_orphaned: pagesOrphaned,
      avg_word_count: avg(wordCounts),
      avg_response_time_ms: avg(responseTimes),
      avg_visibility_score: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    },
    issues: issues.sort((a, b) => {
      const sev: Record<string, number> = { critical: 0, warning: 1, info: 2 };
      return (sev[a.severity] ?? 3) - (sev[b.severity] ?? 3);
    }),
    pages,
  };
}
