-- Migration 028: agent_request_log
-- Transaction log for every external agent / MCP / API tool invocation.
-- Provides full observability across sources: mcp, webmcp, external_api, oauth.
-- Each row is immutable once written; status is updated via UPDATE on the same id.

CREATE TABLE IF NOT EXISTS agent_request_log (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trace_id          TEXT NOT NULL,
  user_id           UUID REFERENCES users(id) ON DELETE SET NULL,
  workspace_id      UUID,
  source            TEXT NOT NULL CHECK (source IN ('mcp', 'webmcp', 'external_api', 'oauth')),
  tool_name         TEXT,
  canonical_tool    TEXT,
  auth_type         TEXT,
  api_key_id        TEXT,
  tier              TEXT NOT NULL DEFAULT 'observer',
  quota_consumed    INT  NOT NULL DEFAULT 1,
  status            TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'success', 'failed', 'quota_exceeded', 'rejected')),
  elapsed_ms        INT,
  error_code        TEXT,
  error_message     TEXT,
  client_ip         TEXT,
  user_agent        TEXT,
  request_hash      TEXT,
  idempotency_key   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at      TIMESTAMPTZ
);

-- Query indexes
CREATE INDEX IF NOT EXISTS idx_arl_user_id      ON agent_request_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_arl_trace_id     ON agent_request_log (trace_id);
CREATE INDEX IF NOT EXISTS idx_arl_tool_name    ON agent_request_log (tool_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_arl_source_date  ON agent_request_log (source, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_arl_status       ON agent_request_log (status, created_at DESC);

-- Comment for introspection
COMMENT ON TABLE agent_request_log IS
  'Immutable per-invocation ledger for all external agent, MCP, and API calls. Used for observability, quota audit, and abuse detection.';

-- AI files generator crawl job telemetry (priority-based sitemap sampling).
CREATE TABLE IF NOT EXISTS ai_file_crawl_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  target_url TEXT NOT NULL,
  normalized_url TEXT NOT NULL,
  site_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  urls_discovered INTEGER NOT NULL DEFAULT 0 CHECK (urls_discovered >= 0),
  pages_sampled INTEGER NOT NULL DEFAULT 0 CHECK (pages_sampled >= 0),
  pages_fully_audited INTEGER NOT NULL DEFAULT 0 CHECK (pages_fully_audited >= 0),
  top_pages JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_file_crawl_jobs_user_created
  ON ai_file_crawl_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_file_crawl_jobs_normalized_url
  ON ai_file_crawl_jobs (normalized_url);

ALTER TABLE ai_file_crawl_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_file_crawl_jobs_owner_select ON ai_file_crawl_jobs;
CREATE POLICY ai_file_crawl_jobs_owner_select ON ai_file_crawl_jobs
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS ai_file_crawl_jobs_owner_insert ON ai_file_crawl_jobs;
CREATE POLICY ai_file_crawl_jobs_owner_insert ON ai_file_crawl_jobs
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS ai_file_crawl_jobs_owner_update ON ai_file_crawl_jobs;
CREATE POLICY ai_file_crawl_jobs_owner_update ON ai_file_crawl_jobs
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS ai_file_crawl_jobs_owner_delete ON ai_file_crawl_jobs;
CREATE POLICY ai_file_crawl_jobs_owner_delete ON ai_file_crawl_jobs
  FOR DELETE USING (auth.uid() = user_id);
