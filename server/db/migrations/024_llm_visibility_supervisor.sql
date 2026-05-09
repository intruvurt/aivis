-- LLM Visibility Supervisor
-- Monitors LLM output quality/risk for real tracking workflows with tenant attribution.

CREATE TABLE IF NOT EXISTS llm_visibility_supervisor_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  run_id UUID REFERENCES tracking_runs(id) ON DELETE SET NULL,
  query_id UUID REFERENCES tracking_queries(id) ON DELETE SET NULL,
  workflow TEXT NOT NULL,
  model TEXT NOT NULL,
  source_type TEXT NOT NULL,
  user_agent TEXT,
  response_hash VARCHAR(64) NOT NULL,
  response_chars INTEGER NOT NULL DEFAULT 0,
  url_count INTEGER NOT NULL DEFAULT 0,
  has_domain_citation BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL,
  risk_score SMALLINT NOT NULL DEFAULT 0,
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_llm_supervisor_tenant_created
  ON llm_visibility_supervisor_runs(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_llm_supervisor_run_query
  ON llm_visibility_supervisor_runs(run_id, query_id);

CREATE INDEX IF NOT EXISTS idx_llm_supervisor_status
  ON llm_visibility_supervisor_runs(status, created_at DESC);
