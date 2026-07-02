/**
 * citation-verification BullMQ queue.
 *
 * Enqueue jobs here from citationTester.ts whenever an AI model returns
 * grounded citation URLs. Workers pull from this queue and run the full
 * 4-level verification pipeline (existence → relevance → support → faithfulness).
 *
 * Job deduplication: jobId = sha256(audit_id + cited_url + query) so that
 * re-runs of the same citation test don't re-verify URLs that are already
 * pending or recently completed.
 */

import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export const CITATION_VERIFICATION_QUEUE = 'citation-verification';

/** Matches CitationVerificationInput in citationVerifier.ts — kept here as the queue-side type. */
export interface CitationVerificationJob {
  /** The specific claim the AI made (the query text or excerpt attributed to the URL). */
  claim: string;
  /** The URL the AI cited as the source. */
  cited_url: string;
  /** The AI's response excerpt (for Level 4 faithfulness check). */
  ai_excerpt?: string;
  /** Which verification levels to run (defaults to [1,2,3] in workers — level 4 adds LLM cost). */
  levels?: Array<1 | 2 | 3 | 4>;
  /** ID of the citation_results row this job originated from. */
  ledger_id?: string;
  /** Originating audit ID. */
  audit_id?: string;
  /** Owning user — for quota attribution and scoped result queries. */
  user_id?: string;
  /** Originating trace ID for observability. */
  trace_id?: string;
  /** AI model that produced the citation (for result labeling). */
  ai_model?: string;
  /** Platform / engine (chatgpt | perplexity | claude | gemini | …). */
  source_type?: string;
  /** Query string that produced the AI response (for context). */
  query?: string;
}

let instance: Queue<CitationVerificationJob> | null = null;
registerQueueReset(() => {
  instance = null;
});

export function getCitationVerificationQueue(): Queue<CitationVerificationJob> | null {
  if (instance) return instance;
  const connection = getBullMQConnection();
  if (!connection) return null;

  instance = new Queue<CitationVerificationJob>(CITATION_VERIFICATION_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { count: 5000, age: 7 * 24 * 3600 },   // keep 7 days for dashboard
      removeOnFail: { count: 2000, age: 30 * 24 * 3600 },       // keep failures 30 days for audit
    },
  });

  return instance;
}

/**
 * Enqueue a citation verification job.
 *
 * Returns true if enqueued, false if Redis is not available (non-fatal —
 * callers fall back to fire-and-forget inline verification).
 *
 * Deduplication: jobs with the same (audit_id, cited_url) are collapsed to a
 * single queue entry so burst citation tests don't amplify verification cost.
 */
export async function enqueueCitationVerification(
  job: CitationVerificationJob,
): Promise<boolean> {
  const queue = getCitationVerificationQueue();
  if (!queue) return false;

  const jobId = buildSafeBullJobId([
    'cite-verify',
    job.audit_id ?? 'no-audit',
    job.cited_url,
    job.claim.slice(0, 80),
  ]);

  try {
    await queue.add('verify-citation', job, { jobId });
    return true;
  } catch (err) {
    console.warn('[CitationVerificationQueue] enqueue failed (non-fatal):', (err as Error)?.message);
    return false;
  }
}

/**
 * Enqueue verification jobs for all citation URLs returned by a single AI
 * citation result. Caps at 5 URLs per result to bound queue growth.
 * Levels default to [1,2,3] — level 4 (faithfulness) is only added for
 * explicitly requested verification (via the REST API).
 */
export async function enqueueCitationUrlsFromResult(args: {
  citedUrls: string[];
  claim: string;
  ai_excerpt?: string;
  audit_id?: string;
  ledger_id?: string;
  user_id?: string;
  trace_id?: string;
  ai_model?: string;
  source_type?: string;
  query?: string;
}): Promise<number> {
  const urls = args.citedUrls.slice(0, 5);
  let enqueued = 0;
  for (const url of urls) {
    const ok = await enqueueCitationVerification({
      claim: args.claim,
      cited_url: url,
      ai_excerpt: args.ai_excerpt,
      levels: [1, 2, 3],
      audit_id: args.audit_id,
      ledger_id: args.ledger_id,
      user_id: args.user_id,
      trace_id: args.trace_id,
      ai_model: args.ai_model,
      source_type: args.source_type,
      query: args.query,
    });
    if (ok) enqueued++;
  }
  return enqueued;
}
