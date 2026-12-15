/**
 * Citation Verification Worker
 *
 * Consumes jobs from the `citation-verification` BullMQ queue and runs the
 * 4-level verification pipeline from citationVerifier.ts:
 *
 *   Level 1 — Existence:   HTTP reachability check
 *   Level 2 — Relevance:   Embedding cosine similarity (claim vs page chunks)
 *   Level 3 — Support:     LLM-as-judge (full | partial | none | contradicts)
 *   Level 4 — Faithfulness: LLM-as-judge on AI excerpt vs source
 *
 * Results are persisted to `citation_verification_results` and the
 * originating `citation_results` row is updated with a `verified_at` stamp.
 *
 * Scaling: run multiple processes of this worker — BullMQ handles
 * deduplication via the jobId strategy in citationVerificationQueue.ts.
 *
 * Entry point: imported by citation.worker.ts (standalone) and by
 * the main worker.ts supervisor for embedded mode.
 */

import '../config/bootstrapEnv.js';
import { Worker, type Job } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import {
  CITATION_VERIFICATION_QUEUE,
  type CitationVerificationJob,
} from '../infra/queues/citationVerificationQueue.js';
import { verifyCitation } from '../services/citationVerifier.js';
import { getPool } from '../services/postgresql.js';
import { markQueueHeartbeat } from '../services/queueObservability.js';

// ─── Worker config ────────────────────────────────────────────────────────────

/**
 * Concurrency: 5 per process instance.
 * Each job does HTTP fetch + embeddings + 1-2 LLM calls, so 5 is a safe
 * ceiling that keeps provider rate limits comfortable at startup scale.
 * Raise to 10-20 for agency-tier throughput.
 */
const CONCURRENCY = Number(process.env.CITATION_VERIFY_CONCURRENCY ?? 5);

// ─── Job processor ────────────────────────────────────────────────────────────

export async function processCitationVerificationJob(
  job: Job<CitationVerificationJob>,
): Promise<void> {
  const { data } = job;
  const logPrefix = `[CitationVerificationWorker][${job.id}]`;

  const levels = data.levels ?? [1, 2, 3, 4];
  console.log(
    `${logPrefix} start url=${data.cited_url.slice(0, 80)} levels=${JSON.stringify(levels)}`,
  );

  const result = await verifyCitation({
    claim: data.claim,
    cited_url: data.cited_url,
    ai_excerpt: data.ai_excerpt,
    levels,
    ledger_id: data.ledger_id,
    audit_id: data.audit_id,
    user_id: data.user_id,
    trace_id: data.trace_id ?? String(job.id),
  });

  // No stored evidence row means no proof behind the verdict: fail the job so
  // BullMQ retries it, instead of stamping citation_results as verified.
  if (result.evidence_persisted === false) {
    throw new Error(
      `verification evidence for ${data.ledger_id ?? data.cited_url.slice(0, 80)} was not persisted; not stamping citation_results`,
    );
  }

  // Stamp the originating citation_results row so the UI can show
  // "verified" vs "unverified" without joining to verification_results.
  if (data.ledger_id) {
    await getPool()
      .query(
        `UPDATE citation_results cr
            SET verified_at         = NOW(),
                verification_status = $2,
                verification_score  = $3
          FROM citation_tests ct
          WHERE cr.id = $1
            AND cr.citation_test_id = ct.id
            AND ($4::uuid IS NULL OR ct.user_id = $4::uuid)`,
        [
          data.ledger_id,
          result.overall_verdict,
          result.support_confidence ?? null,
          data.user_id ?? null,
        ],
      )
      .catch((err: Error) => {
        // Non-fatal: the verification result is already in citation_verification_results.
        // The UPDATE may fail if the columns don't exist yet (they're added via ALTER TABLE).
        console.warn(`${logPrefix} citation_results stamp failed (non-fatal):`, err.message);
      });
  }

  console.log(
    `${logPrefix} done verdict=${result.overall_verdict} problem=${result.problem_type}` +
    ` support=${result.support_level ?? 'n/a'} relevance=${result.relevance_score ?? 'n/a'}`,
  );

  markQueueHeartbeat('citation-verification', 'cite-verify-worker');
}

// ─── Worker lifecycle ─────────────────────────────────────────────────────────

let workerInstance: Worker<CitationVerificationJob> | null = null;

export function startCitationVerificationWorker(): Worker<CitationVerificationJob> | null {
  const connection = getBullMQConnection();
  if (!connection) {
    console.warn('[CitationVerificationWorker] Redis not available — worker not started');
    return null;
  }
  if (workerInstance) return workerInstance;

  workerInstance = new Worker<CitationVerificationJob>(
    CITATION_VERIFICATION_QUEUE,
    processCitationVerificationJob,
    {
      connection,
      concurrency: CONCURRENCY,
    },
  );

  workerInstance.on('completed', (job) => {
    console.log(`[CitationVerificationWorker] job ${job.id} completed`);
  });

  workerInstance.on('failed', (job, err) => {
    const attempt = job?.attemptsMade ?? '?';
    const maxAttempts = job?.opts?.attempts ?? 3;
    console.error(
      `[CitationVerificationWorker] job ${job?.id} failed (attempt ${attempt}/${maxAttempts}): ${err.message}`,
    );
  });

  workerInstance.on('error', (err) => {
    console.error('[CitationVerificationWorker] worker error:', err.message);
  });

  console.log(
    `[CitationVerificationWorker] started (concurrency=${CONCURRENCY})`,
  );
  return workerInstance;
}

export async function stopCitationVerificationWorker(timeoutMs = 30_000): Promise<void> {
  if (!workerInstance) return;
  await workerInstance.close();
  workerInstance = null;
  console.log('[CitationVerificationWorker] stopped');
}

// ─── Standalone entry point ───────────────────────────────────────────────────
// Run: tsx src/workers/citationVerificationWorker.ts
// OR:  node dist/workers/citationVerificationWorker.js

import { pathToFileURL } from 'url';
const isMainModule = (() => {
  const entry = process.argv[1];
  return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
})();

if (isMainModule) {
  console.log('[CitationVerificationWorker] starting in standalone mode');
  const worker = startCitationVerificationWorker();

  if (!worker) {
    console.error('[CitationVerificationWorker] failed to start — is REDIS_URL set?');
    process.exit(1);
  }

  const shutdown = async (signal: string) => {
    console.log(`[CitationVerificationWorker] ${signal} received — draining...`);
    await stopCitationVerificationWorker(30_000);
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
