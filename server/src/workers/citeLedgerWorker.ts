import { Worker } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { CiteLedgerPipelineJobData } from '../infra/queues/citeLedgerQueue.js';
import { processCiteLedgerPipeline } from '../services/citeLedgerService.js';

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
      await processCiteLedgerPipeline(job.data);
    },
    {
      connection,
      concurrency: 8,
    },
  );

  workerInstance.on('failed', (job, err) => {
    console.error(
      `[CiteLedgerWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
    );
  });

  console.log('[CiteLedgerWorker] started (queue: cite-ledger)');
}

export function stopCiteLedgerWorker(): Promise<void> {
  return workerInstance?.close() ?? Promise.resolve();
}