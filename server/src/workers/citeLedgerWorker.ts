import { Worker, type ConnectionOptions } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import type { CiteLedgerPipelineJobData } from '../infra/queues/citeLedgerQueue.js';
import { processCiteLedgerPipeline } from '../services/citeLedgerService.js';
import {
  markQueueHeartbeat,
  observeQueueJobCompleted,
  observeQueueJobFailed,
  observeQueueJobStart,
} from '../services/queueObservability.js';

export function createCiteLedgerWorker(connection: ConnectionOptions): Worker<CiteLedgerPipelineJobData> {
  const worker = new Worker<CiteLedgerPipelineJobData>(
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
  worker.on('active', (job) => {
    markQueueHeartbeat('cite-ledger', 'cite-ledger-worker');
    observeQueueJobStart('cite-ledger', 'cite-ledger-worker', job);
  });

  worker.on('completed', (job) => {
    observeQueueJobCompleted('cite-ledger', 'cite-ledger-worker', job);
  });

  worker.on('failed', (job, err) => {
    observeQueueJobFailed('cite-ledger', 'cite-ledger-worker', err, job);
    console.error(
      `[CiteLedgerWorker] Job ${job?.id ?? 'unknown'} failed: ${(err as Error)?.message ?? String(err)}`,
    );
  });

  console.log('[CiteLedgerWorker] started (queue: cite-ledger)');
  return worker;
}

let legacyWorker: Worker<CiteLedgerPipelineJobData> | null = null;

export async function startCiteLedgerWorker(): Promise<Worker<CiteLedgerPipelineJobData> | null> {
  if (legacyWorker) return legacyWorker;

  const connection = getBullMQConnection();
  if (!connection) {
    console.log('[CiteLedgerWorker] Redis not configured, worker disabled');
    return null;
  }

  legacyWorker = createCiteLedgerWorker(connection);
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

export async function stopCiteLedgerWorker(): Promise<void> {
  const worker = legacyWorker;
  legacyWorker = null;
  if (worker) await worker.close();
}