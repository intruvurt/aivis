CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS audit_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
  cite_ledger_id UUID,
  cite_evidence_hash TEXT,
  fingerprint TEXT NOT NULL,
  title TEXT NOT NULL,
  severity VARCHAR(24) NOT NULL DEFAULT 'medium',
  evidence_url TEXT,
  evidence_message TEXT,
  evidence_raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, fingerprint)
);

CREATE TABLE IF NOT EXISTS fix_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID NOT NULL REFERENCES audit_issues(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  cite_ledger_id UUID NOT NULL,
  evidence_hash TEXT,
  issue_fingerprint TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'queued',
  patch_artifacts JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_issues_workspace ON audit_issues(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_issues_cite_ledger ON audit_issues(cite_ledger_id);
CREATE INDEX IF NOT EXISTS idx_fix_jobs_workspace ON fix_jobs(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fix_jobs_status ON fix_jobs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fix_jobs_cite_ledger ON fix_jobs(cite_ledger_id);

ALTER TABLE fix_jobs ALTER COLUMN cite_ledger_id SET NOT NULL;
ALTER TABLE fix_jobs ALTER COLUMN issue_fingerprint SET NOT NULL;
