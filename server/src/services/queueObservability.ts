import type { Job } from 'bullmq';

type QueueHealthRecord = {
    queueName: string;
    workerId: string;
    heartbeatAt: string;
    lastJobId?: string;
    started: number;
    completed: number;
    failed: number;
    retried: number;
    deadLettered: number;
    lastFailure?: string;
    lastJobContext?: {
        workspaceId?: string;
        auditId?: string;
        domain?: string;
        url?: string;
    };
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
        deadLettered: 0,
        retryStorm: false,
    };
    queueHealth.set(key, next);
    return next;
}

function extractJobContext(job?: Job): QueueHealthRecord['lastJobContext'] {
    if (!job || typeof job !== 'object') return undefined;
    const data = (job as any).data || {};
    const rawUrl = typeof data.url === 'string' ? data.url : undefined;
    let domain: string | undefined;
    if (rawUrl) {
        try {
            domain = new URL(rawUrl).hostname;
        } catch {
            domain = undefined;
        }
    }
    return {
        workspaceId: typeof data.workspaceId === 'string' ? data.workspaceId : undefined,
        auditId: typeof data.auditId === 'string' ? data.auditId : typeof data.id === 'string' ? data.id : undefined,
        domain,
        url: rawUrl,
    };
}

function setHeartbeat(record: QueueHealthRecord): void {
    record.heartbeatAt = new Date().toISOString();
}

export function observeQueueJobStart(queueName: string, workerId: string, job?: Job): void {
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
        workspaceId: record.lastJobContext?.workspaceId,
        auditId: record.lastJobContext?.auditId,
        domain: record.lastJobContext?.domain,
    });
    // Invalidate public metrics cache (best-effort, non-blocking)
    void import('./publicMetricsService.js').then((m) => { try { m.PublicMetricsService.invalidate(); } catch {} }).catch(() => {});
}

export function observeQueueJobCompleted(queueName: string, workerId: string, job?: Job): void {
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
        workspaceId: record.lastJobContext?.workspaceId,
        auditId: record.lastJobContext?.auditId,
        domain: record.lastJobContext?.domain,
    });
    // Invalidate public metrics cache (best-effort, non-blocking)
    void import('./publicMetricsService.js').then((m) => { try { m.PublicMetricsService.invalidate(); } catch {} }).catch(() => {});
}

export function observeQueueJobFailed(queueName: string, workerId: string, error: unknown, job?: Job): void {
    const record = ensureRecord(queueName, workerId);
    record.failed += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
    const ctx = extractJobContext(job);
    if (ctx) record.lastJobContext = ctx;
    const message = error instanceof Error ? error.message : String(error || 'Unknown queue failure');
    record.lastFailure = message.slice(0, 400);
    const attemptsMade = Number(job?.attemptsMade || 0);
    const attemptsConfigured = Number(job?.opts?.attempts || 1);
    if (attemptsMade > 0 && attemptsMade < attemptsConfigured) {
        record.retried += 1;
    }
    if (attemptsMade >= attemptsConfigured) {
        record.deadLettered += 1;
    }
    record.retryStorm = record.retried >= 10 && record.retried >= Math.ceil(record.failed * 0.6);
    setHeartbeat(record);
    console.error('[QueueObs]', {
        metric: 'queue.job.failed',
        queueName,
        workerId,
        jobId: record.lastJobId,
        attemptsMade,
        attemptsConfigured,
        deadLettered: attemptsMade >= attemptsConfigured,
        retryStorm: record.retryStorm,
        workspaceId: record.lastJobContext?.workspaceId,
        auditId: record.lastJobContext?.auditId,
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
            deadLettered: record.deadLettered,
        });
    }
    // Invalidate public metrics cache (best-effort)
    void import('./publicMetricsService.js').then((m) => { try { m.PublicMetricsService.invalidate(); } catch {} }).catch(() => {});
}

export function markQueueHeartbeat(queueName: string, workerId: string): void {
    const record = ensureRecord(queueName, workerId);
    setHeartbeat(record);
    // Invalidate public metrics cache when heartbeat indicates liveness
    void import('./publicMetricsService.js').then((m) => { try { m.PublicMetricsService.invalidate(); } catch {} }).catch(() => {});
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
    // Depth changes can imply public queued counts changed
    void import('./publicMetricsService.js').then((m) => { try { m.PublicMetricsService.invalidate(); } catch {} }).catch(() => {});
}

export function getQueueObservabilitySnapshot(): {
    capturedAt: string;
    queues: QueueHealthRecord[];
    depth: QueueDepthRecord[];
    retryStormQueues: string[];
} {
    const queues = Array.from(queueHealth.values()).sort((a, b) =>
        a.queueName.localeCompare(b.queueName) || a.workerId.localeCompare(b.workerId)
    );
    const depth = Array.from(queueDepth.values()).sort((a, b) =>
        a.queueName.localeCompare(b.queueName)
    );

    return {
        capturedAt: new Date().toISOString(),
        queues,
        depth,
        retryStormQueues: queues.filter((item) => item.retryStorm).map((item) => item.queueName),
    };
}

export function resetQueueObservabilityForTests(): void {
    queueHealth.clear();
    queueDepth.clear();
}
