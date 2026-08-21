/**
 * Citation Worker, Processes citation result persistence jobs
 *
 * Consumes CitationResultData from queue, applies supervisory enforcement,
 * and writes to citation_results + citation_prompt_ledger tables.
 *
 * Isolation: Worker runs in separate process/thread, no HTTP request context.
 * Idempotency: Deterministic job IDs prevent duplicate writes on replay.
 * Supervision: Every write decision goes through supervisorIntercept gate.
 * DLQ: Failed writes after 3 attempts move to dead-letter queue for inspection.
 */

import { getPool } from '../services/postgresql.js';
import { markQueueHeartbeat } from '../services/queueObservability.js';
import {
  claimNextCitationJob,
  completeCitationJob,
  failCitationJob,
  type CitationResultData,
} from '../infra/queues/citationQueue.js';
import { supervisorIntercept } from '../services/executionContract.js';

let workerInterval: ReturnType<typeof setInterval> | null = null;
let isRunning = false;

/**
 * Process a single citation result persistence job
 *
 * Steps:
 * 1. Supervisor gate (REQUIRED, fail-closed)
 * 2. INSERT citation_results (with ON CONFLICT for idempotency)
 * 3. INSERT citation_prompt_ledger
 * 4. Mark job complete
 * 5. On error: failCitationJob (retry up to 3x, then DLQ)
 */
export async function processCitationJobOnce(): Promise<void> {
  const job = await claimNextCitationJob();
  if (!job) return; // Queue empty

  const jobId = job.id;

  const { payload } = job;
  const { citationTestId, userId, url, query, platform, mentioned, position, excerpt } = payload;

  try {
    // 1. SUPERVISOR GATE, fail-closed
    const decision = await supervisorIntercept({
      traceId: payload.traceId || `citation-persist:${jobId}`,
      userId,
      action: 'worker:citation-result-persist',
      source: 'citation',
      payload: {
        url,
        rawLlmOutput: JSON.stringify({ query, platform, mentioned }),
        models: [payload.modelUsed || 'citation-worker'],
        crawledData: { pageText: '', metaDescription: '', entities: [], citations: [] },
      },
      metadata: {
        workerId: 'citation_result_worker',
        jobId,
        testId: citationTestId,
        tier: 'signal', // Citation writes are signal-tier minimum
      },
    });

    if (!decision.approved) {
      throw new Error(
        `Citation result rejected by supervisor: tier/quota/policy violation (traceId: ${decision.traceId})`,
      );
    }

    const pool = getPool();

    // 2. INSERT citation_results with ON CONFLICT for idempotency
    const entityMatch = payload.entityMatch ?? null;
    await pool.query(
      `INSERT INTO citation_results 
       (citation_test_id, query, platform, mentioned, position, excerpt, competitors_mentioned, mention_quality_score, is_false_positive, canonical_entity_id, matched_alias, match_rule, match_evidence_ids, match_confidence)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (citation_test_id, query, platform) DO UPDATE SET
         mentioned = EXCLUDED.mentioned,
         position = EXCLUDED.position,
         excerpt = EXCLUDED.excerpt,
         mention_quality_score = EXCLUDED.mention_quality_score,
         is_false_positive = EXCLUDED.is_false_positive,
         canonical_entity_id = EXCLUDED.canonical_entity_id,
         matched_alias = EXCLUDED.matched_alias,
         match_rule = EXCLUDED.match_rule,
         match_evidence_ids = EXCLUDED.match_evidence_ids,
         match_confidence = EXCLUDED.match_confidence,
         updated_at = NOW()`,
      [
        citationTestId,
        query,
        platform,
        mentioned,
        position,
        excerpt,
        JSON.stringify(payload.competitorsMentioned),
        payload.mentionQualityScore,
        payload.isFalsePositive,
        entityMatch?.canonicalEntityId ?? null,
        entityMatch?.matchedAlias ?? null,
        entityMatch?.matchRule ?? 'no_match',
        JSON.stringify(entityMatch?.matchEvidenceIds ?? []),
        entityMatch?.matchConfidence ?? 0,
      ],
    );

    // 3. INSERT citation_prompt_ledger
    const { promptLedger } = payload;
    await pool.query(
      `INSERT INTO citation_prompt_ledger
       (user_id, citation_test_id, url, query, prompt_text, prompt_hash, validation_status,
        platform, model_used, model_role, mentioned, position, evidence_excerpt, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, 'validated', $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (citation_test_id, prompt_hash, platform)
       DO UPDATE SET
         model_used = EXCLUDED.model_used,
         model_role = EXCLUDED.model_role,
         mentioned = EXCLUDED.mentioned,
         position = EXCLUDED.position,
         evidence_excerpt = EXCLUDED.evidence_excerpt,
         metadata = EXCLUDED.metadata,
         updated_at = NOW()`,
      [
        userId,
        citationTestId,
        url,
        query,
        promptLedger.promptText,
        promptLedger.promptHash,
        platform,
        payload.modelUsed || null,
        payload.modelRole || null,
        mentioned,
        position,
        excerpt.slice(0, 2000),
        JSON.stringify({
          competitors_mentioned: payload.competitorsMentioned,
          created_at: promptLedger.createdAt,
          mention_rate_at_write: promptLedger.mentionRateAtWrite,
        }),
      ],
    );

    // 4. Mark job complete
    await completeCitationJob(jobId);
    console.log(
      `[CitationWorker] Job ${jobId} completed (test: ${citationTestId}, platform: ${platform})`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[CitationWorker] Job ${jobId} failed: ${message} (attempt ${job.attempts}/${job.maxAttempts})`);

    // Fail with retry/DLQ logic
    await failCitationJob(jobId, message);
  }
}

/**
 * Start the citation worker loop
 * Pulls jobs from queue every 500ms, processes up to 3 in parallel
 */
export function startCitationWorker(): void {
  if (isRunning) {
    console.log('[CitationWorker] Already running');
    return;
  }

  isRunning = true;
  console.log('[CitationWorker] Started (queue: citation:pending)');

  workerInterval = setInterval(async () => {
    markQueueHeartbeat('citation', 'citation-worker');
    // Process up to 3 jobs in parallel per tick (500ms)
    const promises: Promise<void>[] = [];
    for (let i = 0; i < 3; i++) {
      promises.push(
        processCitationJobOnce().catch((e) => {
          console.error('[CitationWorker] Unhandled error:', e?.message || String(e));
        }),
      );
    }
    await Promise.all(promises);
  }, 500);
}

/**
 * Stop the citation worker loop
 */
export async function stopCitationWorker(): Promise<void> {
  if (workerInterval) {
    clearInterval(workerInterval);
    workerInterval = null;
  }
  isRunning = false;
  console.log('[CitationWorker] Stopped');
}

/**
 * Health check, is worker running?
 */
export function isCitationWorkerRunning(): boolean {
  return isRunning;
}
