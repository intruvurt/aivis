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
    console.log('[CiteLedgerWorker] Redis not configured — worker disabled');
    return;
  }
  if (workerInstance) return;

  workerInstance = new Worker<CiteLedgerPipelineJobData>(
    'cite-ledger',
    async (job) => {
      observeQueueJobStart('cite-ledger', 'cite-ledger-worker', job);
      try {
        await processCiteLedgerPipeline(job.data);
        observeQueueJobCompleted('cite-ledger', 'cite-ledger-worker', job);
      } catch (error) {
        observeQueueJobFailed('cite-ledger', 'cite-ledger-worker', error, job);
        throw error;
      }
    },
    {
      connection,
      concurrency: 8,
    },
  );

  workerInstance.on('failed', (job, err) => {
    observeQueueJobFailed('cite-ledger', 'cite-ledger-worker', err, job as any);
    console.error(
      `[CiteLedgerWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
    );
  });

  workerInstance.on('active', () => {
    markQueueHeartbeat('cite-ledger', 'cite-ledger-worker');
  });

  console.log('[CiteLedgerWorker] started (queue: cite-ledger)');
}

export function stopCiteLedgerWorker(): Promise<void> {
  return workerInstance?.close() ?? Promise.resolve();
}