/**
 * The queued audit worker reports its own stage names (crawl, entity_discovery,
 * evidence, score, ...). The progress overlay and the step ranking only know the
 * pipeline keys used by the synchronous analyze stream (dns, crawl, extract,
 * schema, ...). Unknown names fell back to the first phase, so a queued audit
 * showed "Connect" for its whole run although the worker was further along.
 *
 * Order follows server/src/workers/auditWorker.ts progress updates
 * (percent in brackets): incremental_diff 12, crawl 20, entity_discovery 44,
 * evidence 56, score 64, instant_mode/validate 70, ledger 76, entity_profile 80,
 * answer_presence 84, gap_diagnostic 88, persist 92.
 */
const WORKER_STAGE_TO_PIPELINE_KEY: Record<string, string> = {
  queued: 'starting',
  incremental_diff: 'dns',
  crawl: 'crawl',
  entity_discovery: 'extract',
  evidence: 'schema',
  score: 'technical',
  instant_mode: 'security',
  validate: 'security',
  ledger: 'ai1',
  entity_profile: 'ai2',
  answer_presence: 'ai3',
  gap_diagnostic: 'compile',
  persist: 'finalize',
  completed: 'complete',
};

/** Map a worker stage name onto the pipeline key the progress UI understands. */
export function normalizeAuditStage(step: string | null | undefined): string {
  const s = String(step || '')
    .trim()
    .toLowerCase();
  return WORKER_STAGE_TO_PIPELINE_KEY[s] ?? s;
}
