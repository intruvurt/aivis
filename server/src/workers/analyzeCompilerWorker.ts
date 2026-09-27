import { Worker, type ConnectionOptions } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import { enqueueAnalyzeCompilerJob, type AnalyzeCompilerJobData } from '../infra/queues/analyzeCompilerQueue.js';
import {
    failAnalyzeCompilerJob,
    runStageCommand,
} from '../services/pageCompiler/compilerService.js';
import type { AnalyzeStageCommand } from '../services/pageCompiler/types.js';
import {
    markQueueHeartbeat,
    observeQueueJobCompleted,
    observeQueueJobFailed,
    observeQueueJobStart,
} from '../services/queueObservability.js';
import { commitUsage, releaseUsage } from '../services/usageLedger.js';

const NEXT_STAGE: Record<AnalyzeStageCommand, AnalyzeStageCommand | null> = {
    scan: 'entities',
    entities: 'gaps',
    gaps: 'pagespec',
    pagespec: 'compile',
    compile: 'schema',
    schema: 'graph',
    graph: null,
};

/**
 * Settle a usage reservation: commit on success, release on failure.
 * Best-effort — settlement failures are logged but never crash the worker.
 */
async function settleReservation(
    reservationId: string | undefined,
    outcome: 'committed' | 'released',
    reason?: string,
): Promise<void> {
    if (!reservationId) return;
    try {
        if (outcome === 'committed') {
            await commitUsage(reservationId);
            console.log(`[AnalyzeCompilerWorker] Reservation ${reservationId} committed`);
        } else {
            await releaseUsage(reservationId, { reason: reason || 'pipeline_failure' });
            console.log(`[AnalyzeCompilerWorker] Reservation ${reservationId} released: ${reason}`);
        }
    } catch (err: unknown) {
        // Settlement failure is logged but never crashes the worker.
        // The stale reservation cleanup task will catch orphaned reservations.
        console.error(
            `[AnalyzeCompilerWorker] Reservation ${reservationId} settlement failed (${outcome}):`,
            err instanceof Error ? err.message : String(err),
        );
    }
}

export function createAnalyzeCompilerWorker(connection: ConnectionOptions): Worker<AnalyzeCompilerJobData> {
    const worker = new Worker<AnalyzeCompilerJobData>(
        'analyze-compiler',
        async (job) => {
            const reservationId = job.data.usageReservationId;
            try {
                await runStageCommand(job.data.jobId, job.data.stage);
                const next = NEXT_STAGE[job.data.stage];
                if (next) {
                    await enqueueAnalyzeCompilerJob({
                        jobId: job.data.jobId,
                        stage: next,
                        // Pass reservation ID forward so the final stage can commit.
                        usageReservationId: reservationId,
                    });
                } else {
                    // Terminal stage (graph -> READY) - commit the reservation.
                    await settleReservation(reservationId, 'committed');
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : String(err);
                await failAnalyzeCompilerJob(job.data.jobId, message);
                // Release the reservation on any failure.
                await settleReservation(reservationId, 'released', message);
                throw err;
            }
        },
        {
            connection,
            concurrency: 4,
            limiter: { max: 20, duration: 60_000 },
        },
    );

    // Single source of truth for queue metrics. Each BullMQ lifecycle event
    // produces exactly one observability mutation; do NOT also observe inside
    // the processor (would double-count `completed` and `failed`).
    worker.on('active', (job) => {
        markQueueHeartbeat('analyze-compiler', 'analyze-compiler-worker');
        observeQueueJobStart('analyze-compiler', 'analyze-compiler-worker', job);
    });

    worker.on('completed', (job) => {
        observeQueueJobCompleted('analyze-compiler', 'analyze-compiler-worker', job);
    });

    worker.on('failed', (job, err) => {
        console.error(`[AnalyzeCompilerWorker] Job ${job?.id ?? 'unknown'} failed: ${err?.message || String(err)}`);
        observeQueueJobFailed('analyze-compiler', 'analyze-compiler-worker', err, job);
    });

    console.log('[AnalyzeCompilerWorker] started');
    return worker;
}

let legacyWorker: Worker<AnalyzeCompilerJobData> | null = null;

export async function startAnalyzeCompilerWorker(): Promise<Worker<AnalyzeCompilerJobData> | null> {
    if (legacyWorker) return legacyWorker;

    const connection = getBullMQConnection();
    if (!connection) {
        console.log('[AnalyzeCompilerWorker] Redis not configured - worker disabled');
        return null;
    }

    legacyWorker = createAnalyzeCompilerWorker(connection);
    try {
        await legacyWorker.waitUntilReady();
        return legacyWorker;
    } catch (error) {
        const failedWorker = legacyWorker;
        legacyWorker = null;
        await failedWorker.close().catch(() => undefined);
        throw error;
    }
}

export async function stopAnalyzeCompilerWorker(): Promise<void> {
    const worker = legacyWorker;
    legacyWorker = null;
    if (worker) await worker.close();
}
