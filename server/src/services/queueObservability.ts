// Queue observability — single source of truth for queue-health counters.
//
// Lifecycle contract (enforced by tests in server/src/tests/queueObservability.test.ts):
//
//   ONE BullMQ job lifecycle event  ->  ONE observability mutation  ->  ONE metric increment
//
// Workers MUST observe a job's outcome exactly once, via the BullMQ `failed` /
// `completed` event listeners. Calling `observeQueueJobFailed` / `observeQueueJobCompleted`
// from inside the processor AND registering `worker.on('failed', ...)` / `worker.on('completed', ...)`
// would double-count every lifecycle event and corrupt retry-storm detection.
//
// Counter semantics (each increment corresponds to ONE BullMQ event):
//
//   started    - jobs entering the processor (BullMQ `active` event)
//   completed  - successful completions (BullMQ `completed` event)
//   failed     - failed attempts (BullMQ `failed` event, fires once per attempt)
//   retried    - failed attempts that still have a remaining retry
//   exhausted  - failed attempts with no retry remaining (attemptsMade >= attemptsConfigured)
//
// `exhausted` is NOT the same as "moved to a real dead-letter queue". A job is
// only truly dead-lettered when it is moved to an explicit DLQ; an exhausted
// job may simply remain in BullMQ's `failed` set. We expose `exhausted` as a
// semantic primitive and let the worker explicitly bump `deadLettered` if it
// actually moves the job to a DLQ via `observeQueueJobDeadLettered`.
//
// Snapshot scope:
//
//   All counters are process-local and reset on worker restart. They are
//   ephemeral runtime telemetry, NOT durable operational history. The
//   snapshot returned by `getQueueObservabilitySnapshot` is labelled
//   `scope: 'process'` so consumers cannot mistake it for historical truth.

import type { Job } from 'bullmq';

/** Minimal job-data shape needed for the in-memory record. No `any`. */
type JobDataShape = Record<string, unknown>;

/** Last job context we keep per queue. Deliberately tenant-free: no
 *  workspaceId / auditId / url. The `/api/features/activity` route must
 *  derive a sanitized view from `domain` and aggregate counts. */
type QueueJobContext = {
    jobId?: string;
    domain?: string;
};

type QueueHealthRecord = {
    queueName: string;
    workerId: string;
    heartbeatAt: string;
    lastJobId?: string;
    lastJobContext?: QueueJobContext;
    started: number;
    completed: number;
    failed: number;
    retried: number;
    /** Failed attempts with no remaining retry. NOT a DLQ transition. */
    exhausted: number;
    /** Explicit DLQ transitions (worker moved the job to a real DLQ). */
    deadLettered: number;
    lastFailure?: string;
    retryStorm: boolean;
};

type QueueDepthRecord = {
    queueName: string;
    configured: boolean;
    capturedAt: string;
    waiting: number;
    active: number;
    delayed: number;
    failed: number;
    completed: number;
};

const queueHealth = new Map<string, QueueHealthRecord>();
const queueDepth = new Map<string, QueueDepthRecord>();

function keyFor(queueName: string, workerId: string): string {
    return `${queueName}:${workerId}`;
}

function ensureRecord(queueName: string, workerId: string): QueueHealthRecord {
    const key = keyFor(queueName, workerId);
    const existing = queueHealth.get(key);
    if (existing) return existing;
    const next: QueueHealthRecord = {
        queueName,
        workerId,
        heartbeatAt: new Date().toISOString(),
        started: 0,
        completed: 0,
        failed: 0,
        retried: 0,
        exhausted: 0,
        deadLettered: 0,
        retryStorm: false,
    };
    queueHealth.set(key, next);
    return next;
}

/**
 * Extracts the minimal job context we keep in process memory and emit in
 * console logs. Deliberately tenant-free: no workspaceId / auditId / url.
 * The `domain` is only kept when it can be derived from a public URL, so a
 * passkey or signed identifier never ends up here by accident.
 */
function extractJobContext(job: Job<unknown> | undefined): QueueJobContext | undefined {
    if (!job || typeof job !== 'object') return undefined;
    const rawData = (job as { data?: unknown }).data;
    const data: JobDataShape =
        rawData && typeof rawData === 'object'
            ? (rawData as JobDataShape)
            : {};
    const rawUrl = typeof data.url === 'string' ? data.url : undefined;
    let domain: string | undefined;
    if (rawUrl) {
        try {
            domain = new URL(rawUrl).hostname;
        } catch {
            domain = undefined;
        }
    }
    const jobId = job.id !== undefined ? String(job.id) : undefined;
    return jobId || domain ? { jobId, domain } : undefined;
}

function setHeartbeat(record: QueueHealthRecord): void {
    record.heartbeatAt = new Date().toISOString();
}

function invalidatePublicMetrics(): void {
    void import('./publicMetricsService.js')
        .then((m) => {
            try {
                m.PublicMetricsService.invalidate();
            } catch {
                // best-effort
            }
        })
        .catch(() => {
            // best-effort
        });
}

export function observeQueueJobStart(
    queueName: string,
    workerId: string,
    job?: Job<unknown>,
): void {
    const record = ensureRecord(queueName, workerId);
    record.started += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
    const ctx = extractJobContext(job);
    if (ctx) record.lastJobContext = ctx;
    setHeartbeat(record);
    console.info('[QueueObs]', {
        metric: 'queue.job.start',
        queueName,
        workerId,
        jobId: record.lastJobId,
        domain: record.lastJobContext?.domain,
    });
    invalidatePublicMetrics();
}

export function observeQueueJobCompleted(
    queueName: string,
    workerId: string,
    job?: Job<unknown>,
): void {
    const record = ensureRecord(queueName, workerId);
    record.completed += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
    const ctx = extractJobContext(job);
    if (ctx) record.lastJobContext = ctx;
    setHeartbeat(record);
    console.info('[QueueObs]', {
        metric: 'queue.job.completed',
        queueName,
        workerId,
        jobId: record.lastJobId,
        domain: record.lastJobContext?.domain,
    });
    invalidatePublicMetrics();
}

export function observeQueueJobFailed(
    queueName: string,
    workerId: string,
    error: unknown,
    job?: Job<unknown>,
): void {
    const record = ensureRecord(queueName, workerId);
    record.failed += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
    const ctx = extractJobContext(job);
    if (ctx) record.lastJobContext = ctx;
    const message =
        error instanceof Error
            ? error.message
            : String(error || 'Unknown queue failure');
    record.lastFailure = message.slice(0, 400);
    const attemptsMade = Number(
        (job as { attemptsMade?: unknown })?.attemptsMade ?? 0,
    );
    const attemptsConfigured = Number(
        (job as { opts?: { attempts?: unknown } } | undefined)?.opts?.attempts ?? 1,
    );
    const hasRemainingRetry = attemptsMade > 0 && attemptsMade < attemptsConfigured;
    const isExhausted = attemptsMade >= attemptsConfigured;
    if (hasRemainingRetry) {
        record.retried += 1;
    }
    if (isExhausted) {
        record.exhausted += 1;
    }
    record.retryStorm =
        record.retried >= 10 && record.retried >= Math.ceil(record.failed * 0.6);
    setHeartbeat(record);
    console.error('[QueueObs]', {
        metric: 'queue.job.failed',
        queueName,
        workerId,
        jobId: record.lastJobId,
        attemptsMade,
        attemptsConfigured,
        retried: hasRemainingRetry,
        exhausted: isExhausted,
        retryStorm: record.retryStorm,
        domain: record.lastJobContext?.domain,
        message: record.lastFailure,
    });

    if (record.retryStorm) {
        console.warn('[QueueObs]', {
            metric: 'queue.retry.storm_detected',
            queueName,
            workerId,
            failed: record.failed,
            retried: record.retried,
            exhausted: record.exhausted,
        });
    }
    invalidatePublicMetrics();
}

/** Explicit DLQ transition. Workers call this when they actually move a
 *  job to a real dead-letter queue. Not automatically bumped from the
 *  BullMQ `failed` event — the observability layer cannot tell from the
 *  lifecycle event alone whether the job landed in a DLQ. */
export function observeQueueJobDeadLettered(
    queueName: string,
    workerId: string,
    job: Job<unknown> | undefined,
): void {
    const record = ensureRecord(queueName, workerId);
    record.deadLettered += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
    setHeartbeat(record);
    console.warn('[QueueObs]', {
        metric: 'queue.job.dead_lettered',
        queueName,
        workerId,
        jobId: record.lastJobId,
    });
    invalidatePublicMetrics();
}

export function markQueueHeartbeat(queueName: string, workerId: string): void {
    const record = ensureRecord(queueName, workerId);
    setHeartbeat(record);
    invalidatePublicMetrics();
}

export function observeQueueDepth(
    queueName: string,
    counts: Record<string, number> | null,
    configured: boolean,
): void {
    const payload: QueueDepthRecord = {
        queueName,
        configured,
        capturedAt: new Date().toISOString(),
        waiting: Number(counts?.waiting || 0),
        active: Number(counts?.active || 0),
        delayed: Number(counts?.delayed || 0),
        failed: Number(counts?.failed || 0),
        completed: Number(counts?.completed || 0),
    };
    queueDepth.set(queueName, payload);
    invalidatePublicMetrics();
}

export type QueueObservabilitySnapshot = {
    /** `process` — all counters are process-local and reset on restart.
     *  This is ephemeral runtime telemetry, not durable operational history. */
    scope: 'process';
    capturedAt: string;
    queues: QueueHealthRecord[];
    depth: QueueDepthRecord[];
    retryStormQueues: string[];
};

export function getQueueObservabilitySnapshot(): QueueObservabilitySnapshot {
    const queues = Array.from(queueHealth.values()).sort(
        (a, b) =>
            a.queueName.localeCompare(b.queueName) ||
            a.workerId.localeCompare(b.workerId),
    );
    const depth = Array.from(queueDepth.values()).sort((a, b) =>
        a.queueName.localeCompare(b.queueName),
    );

    return {
        scope: 'process',
        capturedAt: new Date().toISOString(),
        queues,
        depth,
        retryStormQueues: queues
            .filter((item) => item.retryStorm)
            .map((item) => item.queueName),
    };
}

export function resetQueueObservabilityForTests(): void {
    queueHealth.clear();
    queueDepth.clear();
}
