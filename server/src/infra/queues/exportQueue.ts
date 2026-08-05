/**
 * Export Queue, BullMQ
 *
 * Schedules and executes audit export jobs (download / webhook delivery).
 * The `audit_export_jobs` / `audit_export_events` tables remain the source of
 * truth for UI history and observability; BullMQ owns scheduling, retries with
 * exponential backoff, concurrency, and the dead-letter lifecycle.
 */

import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export type AuditExportFormat = 'json' | 'csv' | 'md' | 'txt' | 'pdf';

export interface ExportJobPayload {
    /** = audit_export_jobs.id (DB row id) */
    jobId: string;
    userId: string;
    workspaceId: string | null;
    auditId: string;
    destination: 'download' | 'webhook';
    webhookUrl: string | null;
    formats: AuditExportFormat[];
    schemaVersion: number;
}

export const EXPORT_QUEUE_NAME = 'audit-export';

let instance: Queue<ExportJobPayload> | null = null;
// Reset singleton if Redis drops so the next call recreates the connection
registerQueueReset(() => { instance = null; });

export function getExportQueue(): Queue<ExportJobPayload> | null {
    if (instance) return instance;
    const connection = getBullMQConnection();
    if (!connection) return null;

    instance = new Queue<ExportJobPayload>(EXPORT_QUEUE_NAME, {
        connection,
        defaultJobOptions: {
            // 1 original + 3 retries (matches the old MAX_RETRY_ATTEMPTS = 3)
            attempts: 4,
            backoff: { type: 'exponential', delay: 30_000 }, // 30s → 60s → 120s
            removeOnComplete: { count: 100, age: 604_800 },
            removeOnFail: { count: 200, age: 604_800 },
        },
    });

    return instance;
}

/**
 * Enqueue an export job. Uses the DB row id as the BullMQ job id so the queue
 * and the `audit_export_jobs` row stay aligned. Returns false when Redis is
 * not configured (graceful degradation).
 */
export async function enqueueExportJob(
    data: ExportJobPayload,
): Promise<boolean> {
    const queue = getExportQueue();
    if (!queue) return false; // Redis not configured, degrade gracefully
    await queue.add('export', data, { jobId: data.jobId });
    return true;
}

/**
 * Re-enqueue a dead-lettered export job for immediate retry. Uses a fresh
 * BullMQ job id (the original DB row id may still exist in the failed set),
 * while keeping the DB row id in the payload.
 */
export async function reenqueueExportJob(
    data: ExportJobPayload,
): Promise<boolean> {
    const queue = getExportQueue();
    if (!queue) return false;
    const bullJobId = buildSafeBullJobId(['export', data.jobId, Date.now()]);
    await queue.add('export', data, { jobId: bullJobId });
    return true;
}
