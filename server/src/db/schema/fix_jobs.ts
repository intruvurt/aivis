export const fixJobsTable = 'fix_jobs' as const;

export const fixJobsColumns = [
  'id',
  'issue_id',
  'workspace_id',
  'cite_ledger_id',
  'evidence_hash',
  'issue_fingerprint',
  'status',
  'patch_artifacts',
  'error_message',
  'created_at',
  'updated_at',
] as const;

export const fixJobsRequiredColumns = [
  'id',
  'issue_id',
  'workspace_id',
  'cite_ledger_id',
  'issue_fingerprint',
  'status',
  'created_at',
  'updated_at',
] as const;

export type FixJobsColumn = (typeof fixJobsColumns)[number];
export type FixJobsRequiredColumn = (typeof fixJobsRequiredColumns)[number];
export type FixJobStatus = 'queued' | 'in_progress' | 'artifacts_ready' | 'failed';
