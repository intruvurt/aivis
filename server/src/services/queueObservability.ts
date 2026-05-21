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
};

const queueHealth = new Map<string, QueueHealthRecord>();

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
    };
    queueHealth.set(key, next);
    return next;
}

function setHeartbeat(record: QueueHealthRecord): void {
    record.heartbeatAt = new Date().toISOString();
}

export function observeQueueJobStart(queueName: string, workerId: string, job?: Job): void {
    const record = ensureRecord(queueName, workerId);
    record.started += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
    setHeartbeat(record);
    console.info('[QueueObs]', {
        metric: 'queue.job.start',
        queueName,
        workerId,
        jobId: record.lastJobId,
    });
}

export function observeQueueJobCompleted(queueName: string, workerId: string, job?: Job): void {
    const record = ensureRecord(queueName, workerId);
    record.completed += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
    setHeartbeat(record);
    console.info('[QueueObs]', {
        metric: 'queue.job.completed',
        queueName,
        workerId,
        jobId: record.lastJobId,
    });
}

export function observeQueueJobFailed(queueName: string, workerId: string, error: unknown, job?: Job): void {
    const record = ensureRecord(queueName, workerId);
    record.failed += 1;
    if (job?.id !== undefined) record.lastJobId = String(job.id);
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
    setHeartbeat(record);
    console.error('[QueueObs]', {
        metric: 'queue.job.failed',
        queueName,
        workerId,
        jobId: record.lastJobId,
        attemptsMade,
        attemptsConfigured,
        deadLettered: attemptsMade >= attemptsConfigured,
        message: record.lastFailure,
    });
}

export function markQueueHeartbeat(queueName: string, workerId: string): void {
    const record = ensureRecord(queueName, workerId);
    setHeartbeat(record);
}

export function getQueueObservabilitySnapshot(): {
    capturedAt: string;
    queues: QueueHealthRecord[];
} {
    return {
        capturedAt: new Date().toISOString(),
        queues: Array.from(queueHealth.values()).sort((a, b) =>
            a.queueName.localeCompare(b.queueName) || a.workerId.localeCompare(b.workerId)
        ),
    };
}

export function resetQueueObservabilityForTests(): void {
    queueHealth.clear();
}
