/**
 * Dataset Visibility Worker, BullMQ consumer
 *
 * Processes DatasetVisibilityJobData events:
 *   1. Writes observation to dataset_visibility table
 *   2. Backfills dataset_entries visibility fields
 *   3. Optionally records a citation link
 *
 * Concurrency: 16 (lightweight DB writes, no external I/O)
 */

import { Worker, type ConnectionOptions } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { DatasetVisibilityJobData } from '../infra/queues/datasetVisibilityQueue.js';
import {
    recordVisibilityObservation,
    recordCitation,
} from '../services/datasetPipeline.js';
import type { DatasetVertical } from '@aivis/shared-types';
import { supervisorIntercept } from '../services/executionContract.js';
import {
    markQueueHeartbeat,
    observeQueueJobCompleted,
    observeQueueJobFailed,
    observeQueueJobStart,
} from '../services/queueObservability.js';

let workerInstance: Worker<DatasetVisibilityJobData> | null = null;

async function processVisibilityJob(data: DatasetVisibilityJobData): Promise<void> {
    const decision = await supervisorIntercept({
        traceId: String(data.supervisorRunId || `dataset-visibility:${data.entryId}:${Date.now()}`),
        userId: data.userId,
        action: 'worker:dataset-visibility',
        source: 'dataset',
        payload: {
            url: data.url,
            rawLlmOutput: JSON.stringify(data),
            models: [data.modelId || 'dataset-visibility-worker'],
            crawledData: { pageText: '', metaDescription: '', entities: [], citations: [] },
        },
        metadata: {
            workerId: 'dataset_visibility_worker',
            tier: 'signal',
        },
    });

    if (!decision.approved) {
        throw new Error('Dataset visibility job rejected by supervisor policy');
    }

    // 1. Write visibility observation + backfill entry
    await recordVisibilityObservation(data.entryId, data.userId, {
        visibilityScore: data.visibilityScore,
        driftIndex: data.driftIndex,
        adwinWindowSize: data.adwinWindowSize,
        adwinMean: data.adwinMean,
        lastAdwinDriftAt: data.lastAdwinDriftAt,
        driftType: data.driftType,
        semanticDriftIndex: data.semanticDriftIndex,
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

export function createDatasetVisibilityWorker(
    connection: ConnectionOptions,
): Worker<DatasetVisibilityJobData> {
    const worker = new Worker<DatasetVisibilityJobData>(
        'dataset-visibility',
        async (job) => {
            await processVisibilityJob(job.data);
        },
        {
            connection,
            concurrency: 16,
        },
    );

    // Single source of truth for queue metrics. Each BullMQ lifecycle event
    // produces exactly one observability mutation; do NOT also observe inside
    // the processor (would double-count `completed` and `failed`).
    worker.on('active', (job) => {
        markQueueHeartbeat('dataset-visibility', 'dataset-visibility-worker');
        observeQueueJobStart('dataset-visibility', 'dataset-visibility-worker', job);
    });

    worker.on('completed', (job) => {
        observeQueueJobCompleted('dataset-visibility', 'dataset-visibility-worker', job);
    });

    worker.on('failed', (job, err) => {
        observeQueueJobFailed('dataset-visibility', 'dataset-visibility-worker', err, job);
        console.error(
            `[DatasetVisibilityWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
        );
    });

    console.log('[DatasetVisibilityWorker] started (queue: dataset-visibility)');
    return worker;
}

let legacyWorker: Worker<DatasetVisibilityJobData> | null = null;

export async function startDatasetVisibilityWorker(): Promise<Worker<DatasetVisibilityJobData> | null> {
    if (legacyWorker) return legacyWorker;

    const connection = getBullMQConnection();
    if (!connection) {
        console.log('[DatasetVisibilityWorker] Redis not configured, worker disabled');
        return null;
    }

    legacyWorker = createDatasetVisibilityWorker(connection);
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

export async function stopDatasetVisibilityWorker(): Promise<void> {
    const worker = legacyWorker;
    legacyWorker = null;
    if (worker) await worker.close();
}
