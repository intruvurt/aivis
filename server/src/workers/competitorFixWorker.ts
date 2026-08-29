import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type {
    CompetitorFixJobData,
    CompetitorFixJobResult,
} from '../infra/queues/competitorFixQueue.js';
import { createCompetitorFixes } from '../services/competitorFixService.js';
import {
    markQueueHeartbeat,
    observeQueueJobStart,
    observeQueueJobCompleted,
    observeQueueJobFailed,
} from '../services/queueObservability.js';

let competitorFixWorkerStarted = false;

export function startCompetitorFixWorker(): void {
    if (competitorFixWorkerStarted) return;

    const connection = getBullMQConnection();

    if (!connection) {
        console.warn(
            '[CompetitorFixWorker] Redis unavailable, worker not started',
        );
        return;
    }

    const worker = new Worker<
        CompetitorFixJobData,
        CompetitorFixJobResult
    >(
        'competitor-fix',
        async (job) => {
            try {
                return await createCompetitorFixes(
                    job.data.url,
                    Array.isArray(job.data.gaps) ? job.data.gaps : [],
                    job.data.competitorFormat || '',
                );
            } catch (error) {
                console.error(
                    `[CompetitorFixWorker] Job ${String(job.id)} failed: ${error instanceof Error
                        ? error.message
                        : String(error)
                    }`,
                );

                throw error;
            }
        },
        {
            connection,
            concurrency: 4,
        },
    );

    // Single source of truth for queue metrics. Each BullMQ lifecycle event
    // produces exactly one observability mutation; do NOT also observe inside
    // the processor (would double-count `completed` and `failed`).
    worker.on('active', (job) => {
        markQueueHeartbeat(
            'competitor-fix',
            'competitor-fix-worker',
        );
        observeQueueJobStart(
            'competitor-fix',
            'competitor-fix-worker',
            job,
        );
    });

    worker.on('completed', (job) => {
        observeQueueJobCompleted(
            'competitor-fix',
            'competitor-fix-worker',
            job,
        );

        console.log(
            `[CompetitorFixWorker] Completed job ${String(job.id)}`,
        );
    });

    worker.on('failed', (job, error) => {
        observeQueueJobFailed(
            'competitor-fix',
            'competitor-fix-worker',
            error,
            job,
        );

        console.error(
            `[CompetitorFixWorker] Failed job ${String(job?.id ?? 'unknown')}: ${error instanceof Error
                ? error.message
                : String(error)
            }`,
        );
    });

    worker.on('error', (error) => {
        console.error(
            '[CompetitorFixWorker] Worker runtime error:',
            error,
        );
    });

    competitorFixWorkerStarted = true;
}