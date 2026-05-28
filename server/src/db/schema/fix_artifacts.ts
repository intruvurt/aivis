export const fixArtifactsTable = "fix_artifacts" as const;

export const fixArtifactPatchTypes = [
  "content_addition",
  "schema_markup",
  "meta_update",
  "redirect",
  "canonical",
] as const;

export type FixArtifactPatchType = (typeof fixArtifactPatchTypes)[number];

export const fixArtifactsColumns = [
  "id",
  "fix_job_id",
  "issue_fingerprint",
  "cite_ledger_id",
  "evidence_hash",
  "patch_type",
  "patch_content",
  "target_url",
  "created_at",
] as const;

export type FixArtifactColumn = (typeof fixArtifactsColumns)[number];

export const createFixArtifactsTableSql = `
CREATE TABLE IF NOT EXISTS fix_artifacts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fix_job_id        UUID NOT NULL REFERENCES fix_jobs(id),
  issue_fingerprint TEXT NOT NULL,
  cite_ledger_id    UUID NOT NULL REFERENCES citation_ledger(id),
  evidence_hash     TEXT NOT NULL,
  patch_type        TEXT NOT NULL CHECK (patch_type IN ('content_addition','schema_markup','meta_update','redirect','canonical')),
  patch_content     TEXT NOT NULL,
  target_url        TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;
