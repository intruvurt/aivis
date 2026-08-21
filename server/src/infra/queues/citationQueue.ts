/**
 * Citation Queue, Redis-backed queue for citation test result persistence
 *
 * Isolates citation result writes from HTTP request lifecycle.
 * Supports DLQ routing for failed writes with supervisory enforcement.
 *
 * Flow:
 *   citations.controllers.ts → enqueueCitationResults()
 *   → citationWorker.ts consumes job
 *   → supervisorIntercept() gate
 *   → INSERT citation_results, citation_prompt_ledger
 *   → DLQ on failure
 */

import { randomUUID } from 'crypto';
import { createHash } from 'crypto';
import { getRedis } from '../redis.js';

function redis() {
  const r = getRedis();
  if (!r) throw new Error('Redis is not configured - citation queue requires REDIS_URL or REDIS_HOST');
  return r;
}

export type CitationResultData = {
  citationTestId: string;
  userId: string;
  url: string;
  query: string;
  platform: string;
  mentioned: boolean;
  position: number;
  excerpt: string;
  competitorsMentioned: string[];
  mentionQualityScore: number;
  isFalsePositive: boolean;
  modelUsed?: string;
  modelRole?: string;
  traceId?: string;
  /** Canonical entity match metadata — set by citation tester, persisted for pipeline propagation */
  entityMatch?: {
    canonicalEntityId: string | null;
    matchedAlias: string | null;
    matchRule: 'exact' | 'verified_alias' | 'ambiguous' | 'no_match';
    matchEvidenceIds: string[];
    matchConfidence: number;
  } | null;
};

export type CitationPromptLedgerData = {
  citationTestId: string;
  userId: string;
  url: string;
  query: string;
  promptText: string;
  promptHash: string;
  platform: string;
  modelUsed?: string;
  modelRole?: string;
  mentioned: boolean;
  position: number;
  evidenceExcerpt: string;
  competitorsMentioned: string[];
  createdAt: string;
  mentionRateAtWrite?: number;
};

type StoredJob = {
  id: string;
  state: 'queued' | 'running' | 'completed' | 'failed' | 'dlq';
  payload: CitationResultData & { promptLedger: CitationPromptLedgerData };
  error?: string;
  createdAt: string;
  updatedAt: string;
  attempts: number;
  maxAttempts: number;
};

const QUEUE_KEY = 'queue:citation:pending';
const DLQ_KEY = 'queue:citation:dlq';
const JOB_KEY = (id: string) => `queue:citation:job:${id}`;

/**
 * Deterministic job ID based on citation test, query, and platform
 * Enables idempotent replay, same test + query + platform = same job ID
 */
export function computeCitationJobId(testId: string, query: string, platform: string): string {
  return createHash('sha256')
    .update(`citation:${testId}:${query}:${platform}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Enqueue a citation result for persistence
 * Called by citations.controllers after test completion
 */
export async function enqueueCitationResult(
  resultData: CitationResultData,
  promptLedgerData: CitationPromptLedgerData,
): Promise<string> {
  const jobId = computeCitationJobId(
    resultData.citationTestId,
    resultData.query,
    resultData.platform,
  );

  const now = new Date().toISOString();
  const job: StoredJob = {
    id: jobId,
    state: 'queued',
    payload: {
      ...resultData,
      promptLedger: promptLedgerData,
    },
    createdAt: now,
    updatedAt: now,
    attempts: 0,
    maxAttempts: 3,
  };

  await redis().set(JOB_KEY(jobId), JSON.stringify(job), 'EX', 60 * 60 * 24);
  await redis().rpush(QUEUE_KEY, jobId);

  return jobId;
}

/**
 * Claim next citation job from queue
 * Called by citationWorker
 */
export async function claimNextCitationJob(): Promise<StoredJob | null> {
  const jobId = await redis().lpop(QUEUE_KEY);
  if (!jobId) return null;

  const raw = await redis().get(JOB_KEY(jobId));
  if (!raw) return null;

  const job = JSON.parse(raw) as StoredJob;
  job.state = 'running';
  job.attempts += 1;
  job.updatedAt = new Date().toISOString();

  await redis().set(JOB_KEY(jobId), JSON.stringify(job), 'EX', 60 * 60 * 24);

  return job;
}

/**
 * Mark citation job as completed
 */
export async function completeCitationJob(jobId: string): Promise<void> {
  const raw = await redis().get(JOB_KEY(jobId));
  if (!raw) return;

  const job = JSON.parse(raw) as StoredJob;
  job.state = 'completed';
  job.updatedAt = new Date().toISOString();

  await redis().set(JOB_KEY(jobId), JSON.stringify(job), 'EX', 60 * 60 * 24);
}

/**
 * Mark citation job as failed with error message
 * On max attempts, moves to DLQ for manual inspection
 */
export async function failCitationJob(jobId: string, error: string): Promise<void> {
  const raw = await redis().get(JOB_KEY(jobId));
  if (!raw) return;

  const job = JSON.parse(raw) as StoredJob;
  job.error = error;
  job.updatedAt = new Date().toISOString();

  if (job.attempts >= job.maxAttempts) {
    // Move to DLQ for manual inspection
    job.state = 'dlq';
    await redis().zadd(DLQ_KEY, Date.now(), jobId);
    console.warn(`[CitationQueue] Job ${jobId} moved to DLQ after ${job.attempts} attempts: ${error}`);
  } else {
    // Requeue for retry
    job.state = 'queued';
    await redis().rpush(QUEUE_KEY, jobId);
  }

  await redis().set(JOB_KEY(jobId), JSON.stringify(job), 'EX', 60 * 60 * 24 * 7);
}

/**
 * Get job details (for monitoring)
 */
export async function getCitationJob(jobId: string): Promise<StoredJob | null> {
  const raw = await redis().get(JOB_KEY(jobId));
  return raw ? (JSON.parse(raw) as StoredJob) : null;
}

/**
 * Get DLQ entries for manual review
 */
export async function getDLQEntries(limit: number = 100): Promise<string[]> {
  return redis().zrange(DLQ_KEY, 0, limit - 1);
}

/**
 * Inspect a DLQ entry
 */
export async function inspectDLQEntry(jobId: string): Promise<StoredJob | null> {
  return getCitationJob(jobId);
}

/**
 * Manually requeue a DLQ entry
 */
export async function requeueFromDLQ(jobId: string): Promise<void> {
  const raw = await redis().get(JOB_KEY(jobId));
  if (!raw) return;

  const job = JSON.parse(raw) as StoredJob;
  job.state = 'queued';
  job.attempts = 0;
  job.error = undefined;
  job.updatedAt = new Date().toISOString();

  await redis().zrem(DLQ_KEY, jobId);
  await redis().set(JOB_KEY(jobId), JSON.stringify(job), 'EX', 60 * 60 * 24);
  await redis().rpush(QUEUE_KEY, jobId);
}
