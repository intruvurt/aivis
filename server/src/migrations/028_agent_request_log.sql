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
