import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { CompetitorFixJobData, CompetitorFixJobResult } from '../infra/queues/competitorFixQueue.js';
import { createCompetitorFixes } from '../services/competitorFixService.js';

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
            const result = await createCompetitorFixes(
                job.data.url,
                Array.isArray(job.data.gaps) ? job.data.gaps : [],
                job.data.competitorFormat || ''
            );

            return result;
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
        console.error(
            `[CompetitorFixWorker] Failed job ${String(job?.id || 'unknown')}: ${error?.message || 'Unknown error'}`
        );
    });

    competitorFixWorkerStarted = true;
}