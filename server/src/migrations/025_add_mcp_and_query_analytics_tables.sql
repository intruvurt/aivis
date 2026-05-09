CREATE TABLE IF NOT EXISTS mcp_usage_daily (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  auth_type VARCHAR(20) NOT NULL,
  api_key_id UUID NOT NULL,
  date DATE NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, workspace_id, auth_type, api_key_id, date)
);

CREATE INDEX IF NOT EXISTS idx_mcp_usage_workspace_date
  ON mcp_usage_daily(workspace_id, date);

CREATE INDEX IF NOT EXISTS idx_mcp_usage_auth_type_date
  ON mcp_usage_daily(auth_type, date);

CREATE TABLE IF NOT EXISTS query_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  query_slug VARCHAR(255) NOT NULL,
  event VARCHAR(50) NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  url TEXT,
  audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_query_analytics_created
  ON query_analytics(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_query_analytics_user_created
  ON query_analytics(user_id, created_at DESC);
