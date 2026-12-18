import { randomBytes, randomUUID } from 'crypto';
import { refundFailedAuditCharge, type AuditCharge } from '../../services/auditChargeRefund.js';
import { getRedis } from '../redis.js';
import { getPool } from '../../services/postgresql.js';
import {
  observeQueueJobStart,
  observeQueueJobCompleted,
  observeQueueJobFailed,
  observeQueueDepth,
} from '../../services/queueObservability.js';

const AUDIT_QUEUE_OBS_NAME = 'audit-queue';

function redis() {
  const r = getRedis();
  if (!r) throw new Error('Redis is not configured - audit queue requires REDIS_URL or REDIS_HOST');
  return r;
}

function generateShareSlug(): string {
  // hex-only: lowercase [0-9a-f], safe for case-sensitive WHERE slug = $1
  return randomBytes(5).toString('hex'); // 10 chars, 40 bits entropy
}

function buildShareMessage(url: string, score?: number): string {
  const domain = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } })();
  const band = score == null ? '' : score >= 70 ? 'strong' : score >= 45 ? 'moderate' : 'early-stage';
  return band
    ? `${domain} has ${band} AI visibility — full audit on AiVIS.biz`
    : `${domain}'s AI visibility audit is ready on AiVIS.biz`;
}

/**
 * Builds a minimal BullMQ-Job-shaped object from a StoredJob so the shared
 * queue observability service can surface live, workspace-scoped activity.
 */
function obsJob(job: { id: string; payload?: AuditQueueJobData; attempts?: number; maxAttempts?: number }) {
  return {
    id: job.id,
    data: {
      url: job.payload?.url,
      workspaceId: job.payload?.workspaceId,
      auditId: job.id,
    },
    attemptsMade: Number(job.attempts || 0),
    opts: { attempts: Number(job.maxAttempts || AUDIT_MAX_ATTEMPTS) },
  } as any;
}

function obsWorkerId(job: { workerId?: string }): string {
  return job.workerId || process.env.WORKER_ID || `pid:${process.pid}`;
}

export type AuditQueueJobData = {
  url: string;
  userId: string;
  workspaceId?: string;
  priority?: 'high' | 'normal';
  tier?: string;
  pagesPerScan?: number;
  traceId?: string;
  idempotencyKey?: string;
  quotaVerifiedAt?: string;
  quotaSource?: 'atomic-check' | 'internal-system';
  /** How this audit was paid for; a final failure refunds it. */
  charge?: AuditCharge;
};

export type AuditArtifactSnapshot = {
  stage?: string;
  sourceUrl?: string;
  title?: string;
  metaDescription?: string | null;
  canonical?: string | null;
  lang?: string | null;
  robots?: {
    fetched: boolean;
    present: boolean;
    userAgents: string[];
    disallow: string[];
    allow: string[];
    sitemapUrls: string[];
    aiBotsAllowed: string[];
  };
  sitemap?: {
    fetched: boolean;
    present: boolean;
    candidateCount: number;
    selectedCount: number;
    selectedPaths: string[];
  };
  llmsTxt?: {
    fetched: boolean;
    present: boolean;
    title?: string;
    description?: string;
    sectionCount: number;
    hasEntityInfo: boolean;
    hasCanonicalPages: boolean;
    hasQA: boolean;
    sections: string[];
  };
  structuredData?: {
    itemCount: number;
    schemaTypes: string[];
    hasOrganization: boolean;
    hasWebSite: boolean;
    hasWebPage: boolean;
    hasFAQPage: boolean;
  };
  evidence?: {
    count: number;
    contradictions: number;
    topItems: Array<{
      key: string;
      label: string;
      status: string;
      confidence: number;
    }>;
  };
  pageChecks?: Array<{
    path: string;
    status: string;
    score?: number;
    reason?: string;
  }>;
  selectedTargets?: Array<{
    path: string;
    source: string;
    priority: number;
  }>;
  security?: {
    ok: boolean;
    checks: Record<string, unknown>;
  };
  score?: number;
  scoring_status?: 'pending' | 'partial' | 'completed';
  artifactEvents?: Array<{
    artifact: string;
    value: string;
    source: string;
    confidence: number;
    assessment: string;
  }>;
  retrievalState?: {
    discovery: number;
    extraction: number;
    trust: number;
    entity: number;
    citation: number;
    conflict: number;
    crawlerAccessibility: number;
    llmInterpretability: number;
    citationProbability: number;
  };
  summary?: string[];
};

type StoredJob = {
  id: string;
  state: 'queued' | 'running' | 'retrying' | 'completed' | 'failed' | 'dead';
  progress: number;
  stage: string;
  payload: AuditQueueJobData;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  lockedAt?: string;
  workerId?: string;
  artifacts?: AuditArtifactSnapshot;
  result?: unknown;
  error?: string;
  hints?: string[];
  createdAt: string;
  updatedAt: string;
};

const HIGH_PRIORITY_QUEUE_KEY = 'queue:audit:pending:high';
const NORMAL_PRIORITY_QUEUE_KEY = 'queue:audit:pending:normal';

// ── Deduplication (Redis NX) ──────────────────────────────────────────────────
// Prevents the same user+URL from being enqueued more than once within the TTL
// window. Fails open (allows enqueue) if Redis is unavailable.
const DEDUP_KEY_PREFIX = 'dedup:audit:';
const DEDUP_TTL_SECONDS = Math.max(60, Number(process.env.AUDIT_DEDUP_TTL_SECONDS || 300));

async function tryClaimDedupSlot(
  idempotencyKey: string,
  jobId: string,
): Promise<{ claimed: boolean; existingJobId: string | null }> {
  try {
    const r = getRedis();
    if (!r) return { claimed: true, existingJobId: null };
    const key = `${DEDUP_KEY_PREFIX}${idempotencyKey}`;
    const result = await r.set(key, jobId, 'EX', DEDUP_TTL_SECONDS, 'NX');
    if (result === null) {
      const existing = await r.get(key);
      return { claimed: false, existingJobId: existing };
    }
    return { claimed: true, existingJobId: null };
  } catch {
    return { claimed: true, existingJobId: null }; // fail open — never block a scan due to dedup errors
  }
}

export async function releaseDedupSlot(idempotencyKey: string, jobId: string): Promise<void> {
  try {
    const r = getRedis();
    if (!r) return;
    const key = `${DEDUP_KEY_PREFIX}${idempotencyKey}`;
    // Lua: only delete if the stored value is our jobId — prevents releasing someone else's slot
    await r.eval(
      "local c=redis.call('GET',KEYS[1]);if c==ARGV[1] then return redis.call('DEL',KEYS[1]) end;return 0",
      1, key, jobId,
    );
  } catch { /* non-fatal */ }
}
const JOB_KEY = (id: string) => `queue:audit:job:${id}`;
const JOB_KEY_SCAN_PATTERN = 'queue:audit:job:*';
const JOB_TTL_SECONDS = Math.max(60 * 30, Number(process.env.AUDIT_QUEUE_JOB_TTL_SECONDS || 60 * 60 * 24));
const AUDIT_MAX_ATTEMPTS = Math.max(1, Number(process.env.AUDIT_QUEUE_MAX_ATTEMPTS || 5));
const AUDIT_RETRY_BASE_MS = Math.max(250, Number(process.env.AUDIT_QUEUE_RETRY_BASE_MS || 1000));
const AUDIT_RETRY_MAX_MS = Math.max(5000, Number(process.env.AUDIT_QUEUE_RETRY_MAX_MS || 5 * 60 * 1000));

// ── Throughput counters (drained by the worker heartbeat) ──
const throughput = { claimed: 0, completed: 0, failed: 0, execMsTotal: 0, execCount: 0 };

/** Returns a throughput snapshot since the last drain and resets the counters. */
export function drainAuditThroughput(): {
  claimed: number;
  completed: number;
  failed: number;
  avgExecutionMs: number;
} {
  const avgExecutionMs = throughput.execCount > 0 ? Math.round(throughput.execMsTotal / throughput.execCount) : 0;
  const snapshot = {
    claimed: throughput.claimed,
    completed: throughput.completed,
    failed: throughput.failed,
    avgExecutionMs,
  };
  throughput.claimed = 0;
  throughput.completed = 0;
  throughput.failed = 0;
  throughput.execMsTotal = 0;
  throughput.execCount = 0;
  return snapshot;
}

/** Current pending depth across both priority queues. */
export async function getAuditQueueDepth(): Promise<number> {
  try {
    const r = getRedis();
    if (!r) return -1;
    const [high, normal] = await Promise.all([
      r.llen(HIGH_PRIORITY_QUEUE_KEY),
      r.llen(NORMAL_PRIORITY_QUEUE_KEY),
    ]);
    return Number(high || 0) + Number(normal || 0);
  } catch {
    return -1;
  }
}

function exponentialBackoffMs(attempt: number): number {
  const boundedAttempt = Math.max(1, attempt);
  return Math.min(AUDIT_RETRY_MAX_MS, AUDIT_RETRY_BASE_MS * Math.pow(2, boundedAttempt - 1));
}

async function persistJob(job: StoredJob): Promise<void> {
  await redis().set(JOB_KEY(job.id), JSON.stringify(job), 'EX', JOB_TTL_SECONDS);
}

async function scheduleJob(job: StoredJob): Promise<void> {
  const queueKey = job.payload.priority === 'normal' ? NORMAL_PRIORITY_QUEUE_KEY : HIGH_PRIORITY_QUEUE_KEY;
  await redis().rpush(queueKey, job.id);
}

export async function enqueueAuditJob(data: AuditQueueJobData): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  const payload: AuditQueueJobData = {
    ...data,
    traceId: data.traceId || id,
    idempotencyKey: data.idempotencyKey || `${data.userId}:${data.url}`,
    quotaSource: data.quotaSource || 'internal-system',
    quotaVerifiedAt: data.quotaVerifiedAt || now,
  };

  // ── Dedup: return existing in-flight job rather than creating a duplicate ────
  const dedup = await tryClaimDedupSlot(payload.idempotencyKey!, id);
  if (!dedup.claimed) {
    const existingId = dedup.existingJobId || id;
    console.log(
      '[AuditEnqueue] Dedup hit — returning existing job',
      JSON.stringify({
        existingJobId: existingId,
        url: payload.url,
        userId: payload.userId,
        idempotencyKey: (payload.idempotencyKey || '').slice(0, 12) + '…',
      }),
    );
    return existingId;
  }

  const job: StoredJob = {
    id,
    state: 'queued',
    progress: 0,
    stage: 'queued',
    payload,
    attempts: 0,
    maxAttempts: AUDIT_MAX_ATTEMPTS,
    runAt: now,
    createdAt: now,
    updatedAt: now,
  };
  await persistJob(job);
  await scheduleJob(job);
  // Fire-and-forget live depth signal for the user-facing activity surface.
  void getAuditQueueDepth()
    .then((waiting) => observeQueueDepth(AUDIT_QUEUE_OBS_NAME, { waiting }, true))
    .catch(() => { /* depth is best-effort */ });
  console.log(
    '[AuditEnqueue]',
    JSON.stringify({
      auditId: id,
      traceId: payload.traceId,
      queue: data.priority === 'high' ? HIGH_PRIORITY_QUEUE_KEY : NORMAL_PRIORITY_QUEUE_KEY,
      url: payload.url,
      userId: payload.userId,
      payloadBytes: JSON.stringify(payload).length,
    }),
  );
  return id;
}

export async function claimNextAuditJob(): Promise<StoredJob | null> {
  const fromHigh = await redis().lpop(HIGH_PRIORITY_QUEUE_KEY);
  const id = fromHigh ?? (await redis().lpop(NORMAL_PRIORITY_QUEUE_KEY));
  if (!id) return null;
  const claimQueue = fromHigh ? HIGH_PRIORITY_QUEUE_KEY : NORMAL_PRIORITY_QUEUE_KEY;
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return null;
  const job = JSON.parse(raw) as StoredJob;

  const nowMs = Date.now();
  const runAtMs = Date.parse(String(job.runAt || ''));
  if (Number.isFinite(runAtMs) && runAtMs > nowMs) {
    await scheduleJob(job);
    return null;
  }

  if (job.state !== 'queued' && job.state !== 'retrying') {
    return null;
  }

  job.state = 'running';
  job.stage = 'starting';
  job.lockedAt = new Date().toISOString();
  job.workerId = process.env.WORKER_ID || `pid:${process.pid}`;
  job.updatedAt = new Date().toISOString();
  await persistJob(job);
  throughput.claimed += 1;
  observeQueueJobStart(AUDIT_QUEUE_OBS_NAME, obsWorkerId(job), obsJob(job));
  console.log(
    '[AuditClaimed]',
    JSON.stringify({
      auditId: job.id,
      traceId: job.payload?.traceId,
      workerId: job.workerId,
      queue: claimQueue,
      url: job.payload?.url,
      attempt: job.attempts,
    }),
  );
  return job;
}

export async function requeueAuditJob(id: string, delayMs = 0): Promise<void> {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;
  job.state = 'queued';
  job.stage = 'queued';
  job.runAt = new Date(Date.now() + Math.max(0, delayMs)).toISOString();
  job.lockedAt = undefined;
  job.workerId = undefined;
  job.updatedAt = new Date().toISOString();
  await persistJob(job);
  await scheduleJob(job);
}

export async function updateAuditJobProgress(
  id: string,
  stage: string,
  progress: number,
  hints?: string[],
  artifacts?: Partial<AuditArtifactSnapshot>,
) {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;
  job.stage = stage;
  job.progress = Math.max(0, Math.min(100, progress));
  if (Array.isArray(hints) && hints.length > 0) {
    job.hints = hints.slice(0, 4);
  }
  if (artifacts && Object.keys(artifacts).length > 0) {
    job.artifacts = {
      ...(job.artifacts || {}),
      ...artifacts,
    };
  }
  job.updatedAt = new Date().toISOString();
  await persistJob(job);
}

export async function completeAuditJob(id: string, result: unknown) {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;
  job.state = 'completed';
  job.stage = 'completed';
  job.progress = 100;
  job.result = result;
  job.lockedAt = undefined;
  job.workerId = undefined;
  job.updatedAt = new Date().toISOString();
  await persistJob(job);

  // Persist analysis result to the database so the public API can retrieve it
  const r = (result || {}) as Record<string, unknown>;
  const analysisResult = r.analysis_result;
  const score = r.score;
  if (analysisResult && id) {
    try {
      const pool = getPool();
      // Merge, with the stored keys winning. The worker already wrote this
      // result to the row, and background checks (reused or live citation
      // probe, late answer presence) may have patched it since. A plain
      // `result = $1` erased those patches: aivis.biz 15:49 UTC 15 Dec 2026
      // kept citation_measurement_status "running" with no live-check section.
      // Keys only in the job result (url, timeline_scan_id) are still added.
      await pool.query(
        `UPDATE audits
            SET result = $1::jsonb || COALESCE(result, '{}'::jsonb),
                visibility_score = $2
          WHERE id = $3`,
        [JSON.stringify(analysisResult), score, id],
      );

      // Generate a custom slug for public sharing if not already created
      const slug = generateShareSlug();
      const message = buildShareMessage(job.payload?.url || '', typeof score === 'number' ? score : undefined);

      // Create public_report_link with the custom slug
      const publicToken = randomUUID();
      const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(); // 1 year

      await pool.query(
        `INSERT INTO public_report_links (audit_id, user_id, workspace_id, slug, share_message, public_token, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (audit_id) DO UPDATE SET slug = $4, share_message = $5, updated_at = NOW()`,
        [id, job.payload?.userId, job.payload?.workspaceId || null, slug, message, publicToken, expiresAt],
      );

      // Attach slug and message to result for frontend
      r.slug = slug;
      r.share_message = message;
    } catch (err) {
      console.error('[AuditComplete] Failed to persist result or create share link:', err);
    }
  }

  // Release dedup slot so the same URL can be re-audited after completion
  void releaseDedupSlot(
    job.payload.idempotencyKey || `${job.payload.userId}:${job.payload.url}`,
    id,
  );
  observeQueueJobCompleted(AUDIT_QUEUE_OBS_NAME, obsWorkerId({ workerId: undefined }), obsJob(job));
  throughput.completed += 1;
  const rtMs = Number(r.runtimeMs);
  if (Number.isFinite(rtMs) && rtMs > 0) {
    throughput.execMsTotal += rtMs;
    throughput.execCount += 1;
  }
  console.log(
    '[AuditComplete]',
    JSON.stringify({
      auditId: id,
      traceId: job.payload?.traceId,
      url: job.payload?.url,
      success: r.success,
      reused: r.reused,
      score: r.score,
      runtimeMs: r.runtimeMs,
    }),
  );
}

export async function failAuditJob(
  id: string,
  error: string,
  options?: { retriable?: boolean }
) {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;

  const retriable = options?.retriable !== false;
  const nextAttempt = Number(job.attempts || 0) + 1;
  const maxAttempts = Math.max(1, Number(job.maxAttempts || AUDIT_MAX_ATTEMPTS));
  job.error = error;
  job.attempts = nextAttempt;
  job.lockedAt = undefined;
  job.workerId = undefined;

  observeQueueJobFailed(AUDIT_QUEUE_OBS_NAME, obsWorkerId({ workerId: undefined }), error, obsJob(job));

  if (retriable && nextAttempt < maxAttempts) {
    const delayMs = exponentialBackoffMs(nextAttempt);
    const nextRunAt = new Date(Date.now() + delayMs).toISOString();
    job.state = 'retrying';
    job.stage = 'retrying';
    job.runAt = nextRunAt;
    job.updatedAt = new Date().toISOString();
    await persistJob(job);
    await scheduleJob(job);
    console.warn(
      `[JobRetry] queue=audit job=${job.id} attempt=${nextAttempt}/${maxAttempts} delay=${delayMs}ms reason=${String(error || 'unknown').slice(0, 220)}`,
    );
    return;
  }

  if (retriable && nextAttempt >= maxAttempts) {
    job.state = 'dead';
    job.stage = 'dead';
  } else {
    job.state = 'failed';
    job.stage = 'failed';
  }
  job.updatedAt = new Date().toISOString();
  await persistJob(job);
  throughput.failed += 1;

  if (job.state === 'dead' || job.state === 'failed') {
    // Terminal states: release dedup slot so the URL can be re-queued
    void releaseDedupSlot(
      job.payload.idempotencyKey || `${job.payload.userId}:${job.payload.url}`,
      id,
    );    refundOnFinalFailure(job);
  }

  if (job.state === 'dead') {
    console.error(
      `[JobDead] queue=audit job=${job.id} attempts=${nextAttempt}/${maxAttempts} reason=${String(error || 'unknown').slice(0, 220)}`,
    );
  } else {
    console.warn(
      '[AuditFailed]',
      JSON.stringify({
        auditId: id,
        traceId: job.payload?.traceId,
        url: job.payload?.url,
        retriable,
        attempt: nextAttempt,
        maxAttempts,
        reason: String(error || 'unknown').slice(0, 220),
      }),
    );
  }
}

/** Owner rule (18 Dec): a failed audit gives back the audit or pack credit it used. Once per job. */
function refundOnFinalFailure(job: StoredJob): void {
  const charge = job.payload?.charge;
  if (!charge) return;
  void refundFailedAuditCharge({
    auditId: job.id,
    userId: job.payload.userId,
    charge,
    reason: String(job.error || '').slice(0, 300),
  })
    .then((refunded) => {
      if (refunded) console.log(`[AuditRefund] job=${job.id} via=${charge.via}`);
    })
    .catch((err: unknown) => {
      console.error(`[AuditRefund] job=${job.id} refund failed: ${(err as Error)?.message || err}`);
    });
}

export async function recoverStuckAuditJobs(maxLockAgeMs = Math.max(30_000, Number(process.env.AUDIT_QUEUE_STUCK_LOCK_MS || 3.5 * 60 * 1000))): Promise<number> {
  let cursor = '0';
  let recovered = 0;
  const nowMs = Date.now();

  do {
    const scanResult = await redis().scan(cursor, 'MATCH', JOB_KEY_SCAN_PATTERN, 'COUNT', 200);
    cursor = scanResult[0];
    const keys = scanResult[1] || [];
    if (keys.length === 0) continue;

    const values = await redis().mget(...keys);
    for (const raw of values) {
      if (!raw) continue;
      let job: StoredJob;
      try {
        job = JSON.parse(raw) as StoredJob;
      } catch {
        continue;
      }

      if (job.state !== 'running' || !job.lockedAt) continue;
      const lockedAtMs = Date.parse(job.lockedAt);
      if (!Number.isFinite(lockedAtMs) || nowMs - lockedAtMs < maxLockAgeMs) continue;

      const nextAttempt = Number(job.attempts || 0) + 1;
      const maxAttempts = Math.max(1, Number(job.maxAttempts || AUDIT_MAX_ATTEMPTS));
      job.attempts = nextAttempt;
      job.lockedAt = undefined;
      job.workerId = undefined;
      job.updatedAt = new Date().toISOString();
      job.error = 'Recovered stale running job lock';

      if (nextAttempt >= maxAttempts) {
        job.state = 'dead';
        job.stage = 'dead';
        await persistJob(job);
        console.error(`[JobDead] queue=audit job=${job.id} recovered-stale exhausted attempts=${nextAttempt}/${maxAttempts}`);
        refundOnFinalFailure(job);
        recovered += 1;
        continue;
      }

      job.state = 'retrying';
      job.stage = 'retrying';
      job.runAt = new Date(nowMs + exponentialBackoffMs(nextAttempt)).toISOString();
      await persistJob(job);
      await scheduleJob(job);
      console.warn(`[JobRecovery] queue=audit job=${job.id} recovered stale lock; requeued attempt=${nextAttempt}/${maxAttempts}`);
      recovered += 1;
    }
  } while (cursor !== '0');

  return recovered;
}

export async function getAuditJob(id: string): Promise<StoredJob | null> {
  const raw = await redis().get(JOB_KEY(id));
  return raw ? (JSON.parse(raw) as StoredJob) : null;
}

/**
 * Stale-job cleanup for the Postgres `v1_audits` mirror.
 *
 * IMPORTANT: a `failed` event from BullMQ is a *failed attempt*, not a final
 * outcome. A job may legitimately be in `queued` or `running` state in
 * Postgres while the Redis-backed `StoredJob` is in `retrying` state waiting
 * for its exponential backoff to elapse. Marking such a job as `failed` in
 * Postgres would:
 *   - fire user-facing notifications / incidents on a transient retry
 *   - corrupt the audit ledger (the job may still succeed on its next attempt)
 *   - double-count failures in observability metrics
 *
 * This function only marks a Postgres row as `failed` when the Redis-backed
 * job is either:
 *   1. missing entirely (truly orphaned — Redis lost the job), OR
 *   2. present but has exhausted its retry budget (attempts >= maxAttempts).
 *
 * Jobs that are still legitimately retrying are left untouched so their
 * next attempt can complete normally.
 *
 * Returns counts of { marked, skippedRetrying, missing } for observability.
 */
export async function cleanupStaleAuditJobs(opts?: {
  queuedStaleAfterMs?: number;
  runningStaleAfterMs?: number;
}): Promise<{ marked: number; skippedRetrying: number; missing: number }> {
  const queuedStaleAfterMs = Math.max(
    60_000,
    Number(opts?.queuedStaleAfterMs ?? 15 * 60 * 1000),
  );
  const runningStaleAfterMs = Math.max(
    60_000,
    Number(opts?.runningStaleAfterMs ?? 30 * 60 * 1000),
  );

  const pool = getPool();
  const { rows: candidates } = await pool.query<{ id: string; status: string }>(
    `SELECT id::text, status FROM v1_audits
     WHERE (
       (status = 'queued' AND COALESCE(updated_at, created_at) < NOW() - ($1::int * INTERVAL '1 millisecond'))
       OR
       (status = 'running' AND COALESCE(updated_at, created_at) < NOW() - ($2::int * INTERVAL '1 millisecond'))
     )
     ORDER BY COALESCE(updated_at, created_at) ASC
     LIMIT 200`,
    [queuedStaleAfterMs, runningStaleAfterMs],
  );

  let marked = 0;
  let skippedRetrying = 0;
  let missing = 0;

  for (const row of candidates) {
    const stored = await getAuditJob(row.id);
    if (!stored) {
      // Redis has no record of this job — truly orphaned. Safe to mark failed.
      await pool.query(
        `UPDATE v1_audits
         SET status = 'failed', updated_at = NOW()
         WHERE id = $1::uuid AND status IN ('queued', 'running')`,
        [row.id],
      );
      missing += 1;
      marked += 1;
      console.warn(
        `[StaleCleanup] queue=audit job=${row.id} marked failed (no Redis record — orphaned)`,
      );
      continue;
    }

    const attempts = Number(stored.attempts || 0);
    const maxAttempts = Math.max(1, Number(stored.maxAttempts || AUDIT_MAX_ATTEMPTS));
    const retriesExhausted = attempts >= maxAttempts;

    if (!retriesExhausted) {
      // Job still has retry budget. Leave the Postgres row alone — the next
      // attempt may succeed. This is the critical fix: do NOT treat a stale
      // Postgres mirror as a terminal failure when the job is still retrying.
      skippedRetrying += 1;
      continue;
    }

    // Retries exhausted — safe to mark as failed.
    await pool.query(
      `UPDATE v1_audits
       SET status = 'failed', updated_at = NOW()
       WHERE id = $1::uuid AND status IN ('queued', 'running')`,
      [row.id],
    );
    marked += 1;
    console.warn(
      `[StaleCleanup] queue=audit job=${row.id} marked failed (retries exhausted ${attempts}/${maxAttempts})`,
    );
  }

  if (marked > 0 || skippedRetrying > 0) {
    console.info(
      `[StaleCleanup] queue=audit summary marked=${marked} skippedRetrying=${skippedRetrying} missing=${missing}`,
    );
  }

  return { marked, skippedRetrying, missing };
}
