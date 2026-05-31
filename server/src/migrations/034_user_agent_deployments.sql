-- Migration 034: Persistent user agent deployments.
-- Agent deployments are runtime schedules that queue evidence-producing work.
-- They do not author visibility truth; outputs must remain tied to scan lifecycle,
-- citation_ledger.evidence_hash, or derived registry records.

CREATE TABLE IF NOT EXISTS user_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  blueprint_key TEXT NOT NULL CHECK (blueprint_key IN ('competitor-monitor', 'citation-guardian', 'brand-sentinel')),
  description TEXT,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'error')),
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_agents_user_created
  ON user_agents(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_agents_due
  ON user_agents(next_run_at ASC)
  WHERE status = 'active' AND next_run_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS agent_executions (
  id BIGSERIAL PRIMARY KEY,
  user_agent_id UUID NOT NULL REFERENCES user_agents(id) ON DELETE CASCADE,
  audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'completed', 'failed')),
  output_summary TEXT,
  evidence_hashes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_agent_executions_agent_ran
  ON agent_executions(user_agent_id, ran_at DESC);

CREATE INDEX IF NOT EXISTS idx_agent_executions_audit
  ON agent_executions(audit_id)
  WHERE audit_id IS NOT NULL;

CREATE OR REPLACE FUNCTION touch_user_agents_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_user_agents_updated_at ON user_agents;
CREATE TRIGGER trg_user_agents_updated_at
  BEFORE UPDATE ON user_agents
  FOR EACH ROW
  EXECUTE FUNCTION touch_user_agents_updated_at();

ALTER TABLE user_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_executions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_agents_owner_select ON user_agents;
CREATE POLICY user_agents_owner_select ON user_agents
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS user_agents_owner_insert ON user_agents;
CREATE POLICY user_agents_owner_insert ON user_agents
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS user_agents_owner_update ON user_agents;
CREATE POLICY user_agents_owner_update ON user_agents
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS agent_executions_owner_select ON agent_executions;
CREATE POLICY agent_executions_owner_select ON agent_executions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM user_agents
      WHERE user_agents.id = agent_executions.user_agent_id
        AND user_agents.user_id = auth.uid()
    )
  );

COMMENT ON TABLE user_agents IS
  'Workspace-member agent deployments. Agent runtime schedules evidence-producing work; visibility truth remains in citation_ledger and derived registry records.';

COMMENT ON TABLE agent_executions IS
  'Runtime execution trace for deployed user agents. evidence_hashes must reference citation_ledger.evidence_hash when downstream scans have committed ledger evidence.';
