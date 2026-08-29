import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { CiteLedgerPipelineJobData } from '../infra/queues/citeLedgerQueue.js';
import { processCiteLedgerPipeline } from '../services/citeLedgerService.js';
import {
  markQueueHeartbeat,
  observeQueueJobCompleted,
  observeQueueJobFailed,
  observeQueueJobStart,
} from '../services/queueObservability.js';

let workerInstance: Worker<CiteLedgerPipelineJobData> | null = null;

export function startCiteLedgerWorker(): void {
  const connection = getBullMQConnection();
  if (!connection) {
    console.log('[CiteLedgerWorker] Redis not configured, worker disabled');
    return;
  }
  if (workerInstance) return;

  workerInstance = new Worker<CiteLedgerPipelineJobData>(
    'cite-ledger',
    async (job) => {
      await processCiteLedgerPipeline(job.data);
    },
    {
      connection,
      concurrency: 8,
    },
  );

  // Single source of truth for queue metrics. Each BullMQ lifecycle event
  // produces exactly one observability mutation; do NOT also observe inside
  // the processor (would double-count `completed` and `failed`).
  workerInstance.on('active', (job) => {
    markQueueHeartbeat('cite-ledger', 'cite-ledger-worker');
    observeQueueJobStart('cite-ledger', 'cite-ledger-worker', job);
  });

  workerInstance.on('completed', (job) => {
    observeQueueJobCompleted('cite-ledger', 'cite-ledger-worker', job);
  });

  workerInstance.on('failed', (job, err) => {
    observeQueueJobFailed('cite-ledger', 'cite-ledger-worker', err, job);
    console.error(
      `[CiteLedgerWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
    );
  });

  console.log('[CiteLedgerWorker] started (queue: cite-ledger)');
}

export function stopCiteLedgerWorker(): Promise<void> {
  return workerInstance?.close() ?? Promise.resolve();
}