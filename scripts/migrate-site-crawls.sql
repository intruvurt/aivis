-- Migration: site crawl batch tracking
-- Run once against Supabase Postgres (service-role or psql)
-- Safe to re-run (all statements are idempotent)

-- 1. Add batch_id to existing audits rows for batch grouping
ALTER TABLE audits ADD COLUMN IF NOT EXISTS batch_id UUID;
CREATE INDEX IF NOT EXISTS audits_batch_id_idx ON audits (batch_id) WHERE batch_id IS NOT NULL;

-- 2. Create site_crawls table that tracks multi-page crawl jobs
CREATE TABLE IF NOT EXISTS site_crawls (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id     UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  root_url     TEXT NOT NULL,
  tier         TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','running','complete','failed')),
  page_cap     INT NOT NULL,
  pages_discovered INT DEFAULT 0,
  pages_queued     INT DEFAULT 0,
  pages_done       INT DEFAULT 0,
  pages_failed     INT DEFAULT 0,
  avg_score    NUMERIC(5,1),
  lowest_score INT,
  lowest_url   TEXT,
  error        TEXT,
  started_at   TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS site_crawls_user_id_idx    ON site_crawls (user_id);
CREATE INDEX IF NOT EXISTS site_crawls_batch_id_idx   ON site_crawls (batch_id);
CREATE INDEX IF NOT EXISTS site_crawls_created_at_idx ON site_crawls (created_at DESC);

-- 3. Rollup view: aggregate per-batch stats from audits table
CREATE OR REPLACE VIEW site_crawl_rollup AS
SELECT
  batch_id,
  COUNT(*)                                          AS pages_scanned,
  ROUND(AVG(visibility_score)::numeric, 1)          AS avg_score,
  MIN(visibility_score)                             AS lowest_score,
  MAX(visibility_score)                             AS highest_score,
  COUNT(*) FILTER (WHERE visibility_score < 40)     AS critical_pages,
  COUNT(*) FILTER (WHERE visibility_score >= 65)    AS healthy_pages
FROM audits
WHERE batch_id IS NOT NULL
GROUP BY batch_id;

COMMENT ON TABLE site_crawls IS
  'Tracks multi-page AI visibility crawl jobs. Each row is one site-crawl run. '
  'Per-page audit results are stored in the audits table with a matching batch_id.';
