import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { CompetitorFixJobData, CompetitorFixJobResult } from '../infra/queues/competitorFixQueue.js';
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
        console.warn('[CompetitorFixWorker] Redis unavailable, worker not started');
        return;
    }

    const worker = new Worker<CompetitorFixJobData, CompetitorFixJobResult>(
        'competitor-fix',
        async (job) => {
            observeQueueJobStart('competitor-fix', 'competitor-fix-worker', job);
            try {
                const result = await createCompetitorFixes(
                    job.data.url,
                    Array.isArray(job.data.gaps) ? job.data.gaps : [],
                    job.data.competitorFormat || ''
                );
                observeQueueJobCompleted('competitor-fix', 'competitor-fix-worker', job);
                return result;
            } catch (error) {
                observeQueueJobFailed('competitor-fix', 'competitor-fix-worker', error, job);
                throw error;
            }
        },
        {
            connection,
            concurrency: 4,
        }
    );

    worker.on('completed', (job) => {
        console.log(`[CompetitorFixWorker] Completed job ${String(job.id)}`);
    });

    worker.on('failed', (job, error) => {
        observeQueueJobFailed('competitor-fix', 'competitor-fix-worker', error, job as any);
        console.error(
            `[CompetitorFixWorker] Failed job ${String(job?.id || 'unknown')}: ${error?.message || 'Unknown error'}`
        );
    });

    worker.on('active', () => {
        markQueueHeartbeat('competitor-fix', 'competitor-fix-worker');
    });

    competitorFixWorkerStarted = true;
}