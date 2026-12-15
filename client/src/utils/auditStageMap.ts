/**
 * Maps the stage names the audit worker writes into the queue job
 * (server/src/workers/auditWorker.ts → safeUpdateAuditJobProgress) onto the
 * client pipeline keys the progress UI understands (AnalyzePage PIPELINE_STEPS).
 *
 * Without this mapping every worker stage except `crawl` was unknown to the
 * client, so the live progress overlay stayed on its first phase ("Connect")
 * for the whole audit even though real SSE progress was arriving.
 *
 * Keys already in client vocabulary pass through unchanged.
 */
const WORKER_STAGE_TO_PIPELINE_KEY: Readonly<Record<string, string>> = {
  queued: 'starting',
  pending: 'starting',
  claimed: 'starting',
  incremental_diff: 'dns',
  crawl: 'crawl',
  scrape: 'crawl',
  entity_discovery: 'extract',
  evidence: 'schema',
  score: 'technical',
  validate: 'security',
  ledger: 'security',
  entity_profile: 'ai1',
  answer_presence: 'ai2',
  gap_diagnostic: 'ai3',
  instant_mode: 'compile',
  persist: 'finalize',
  completed: 'complete',
  failed: 'timeout',
};

/** Plain-language description of what the worker is doing right now, keyed by worker stage. */
const WORKER_STAGE_LABELS: Readonly<Record<string, string>> = {
  incremental_diff: 'Comparing against your previous audit',
  crawl: 'Capturing your page with multiple renderers',
  entity_discovery: 'Identifying your brand entity',
  evidence: 'Extracting on-page evidence',
  score: 'Scoring evidence and running model cross-checks',
  validate: 'Validating score integrity',
  ledger: 'Writing evidence to the citation ledger',
  entity_profile: 'Building your entity profile',
  answer_presence: 'Asking live AI engines about your category',
  gap_diagnostic: 'Diagnosing citation gaps',
  instant_mode: 'Preparing your findings',
  persist: 'Saving your report',
  completed: 'Complete',
};

export function normalizeAuditStage(stage: unknown): string {
  const raw = String(stage ?? '')
    .trim()
    .toLowerCase();
  if (!raw) return '';
  return WORKER_STAGE_TO_PIPELINE_KEY[raw] ?? raw;
}

export function describeWorkerStage(stage: unknown): string | null {
  const raw = String(stage ?? '')
    .trim()
    .toLowerCase();
  return WORKER_STAGE_LABELS[raw] ?? null;
}
