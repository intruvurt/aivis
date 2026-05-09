/**
 * Dataset Visibility Worker — BullMQ consumer
 *
 * Processes DatasetVisibilityJobData events:
 *   1. Writes observation to dataset_visibility table
 *   2. Backfills dataset_entries visibility fields
 *   3. Optionally records a citation link
 *
 * Concurrency: 16 (lightweight DB writes, no external I/O)
 */

import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { DatasetVisibilityJobData } from '../infra/queues/datasetVisibilityQueue.js';
import {
    recordVisibilityObservation,
    recordCitation,
} from '../services/datasetPipeline.js';
import type { DatasetVertical } from '../../../shared/types.js';

let workerInstance: Worker<DatasetVisibilityJobData> | null = null;

async function processVisibilityJob(data: DatasetVisibilityJobData): Promise<void> {
    // 1. Write visibility observation + backfill entry
    await recordVisibilityObservation(data.entryId, data.userId, {
        visibilityScore: data.visibilityScore,
        driftIndex: data.driftIndex,
        bragConfidence: data.bragConfidence,
        querySource: data.querySource,
        url: data.url,
        modelId: data.modelId,
        supervisorRunId: data.supervisorRunId,
    });

    // 2. Record citation if provided
    if (data.citation) {
        await recordCitation(data.entryId, data.userId, {
            retrievalEventId: data.citation.retrievalEventId,
            sourceUrl: data.url,
            query: data.querySource,
            authorityWeight: data.citation.authorityWeight,
            modelId: data.modelId,
            vertical: data.citation.vertical as DatasetVertical | undefined,
        });
    }
}

export function startDatasetVisibilityWorker(): void {
    const connection = getBullMQConnection();
    if (!connection) {
        console.log('[DatasetVisibilityWorker] Redis not configured — worker disabled');
        return;
    }
    if (workerInstance) return;

    workerInstance = new Worker<DatasetVisibilityJobData>(
        'dataset-visibility',
        async (job) => {
            await processVisibilityJob(job.data);
        },
        {
            connection,
            concurrency: 16,
        },
    );

    workerInstance.on('failed', (job, err) => {
        console.error(
            `[DatasetVisibilityWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
        );
    });

    console.log('[DatasetVisibilityWorker] started (queue: dataset-visibility)');
}

export function stopDatasetVisibilityWorker(): Promise<void> {
    return workerInstance?.close() ?? Promise.resolve();
}
