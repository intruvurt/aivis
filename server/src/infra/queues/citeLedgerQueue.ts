import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export interface CiteLedgerPipelineJobData {
  userId: string | null;
  domain: string;
  url: string;
  auditRunId: string;
  score: number;
  evidenceCount: number;
  scoreSource: string;
  brandName?: string;
  // Law 1/2 enforcement flags — when false, the pipeline records a
  // skipped_non_forensic status and does NOT write a drift_score row.
  // Default (undefined) preserves prior behavior: included.
  includedInLedger?: boolean;
  suitableForScoring?: boolean;
  forensicStatus?: 'FORENSIC' | 'NON_FORENSIC';
  provenance?: 'PRODUCTION' | 'SYNTHETIC';
  syntheticReason?: string;
  // Law 6 — trace propagation across the queue boundary.
  traceId?: string;
  spanId?: string;
  tenantId?: string | null;
}

let instance: Queue<CiteLedgerPipelineJobData> | null = null;
registerQueueReset(() => {
  instance = null;
});

export function getCiteLedgerQueue(): Queue<CiteLedgerPipelineJobData> | null {
  if (instance) return instance;
  const connection = getBullMQConnection();
  if (!connection) return null;

  instance = new Queue<CiteLedgerPipelineJobData>('cite-ledger', {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1500 },
      removeOnComplete: { count: 2000, age: 172800 },
      removeOnFail: { count: 1000, age: 604800 },
    },
  });

  return instance;
}

export async function enqueueCiteLedgerPipelineJob(
  data: CiteLedgerPipelineJobData,
): Promise<boolean> {
  const queue = getCiteLedgerQueue();
  if (!queue) return false;

  const jobId = buildSafeBullJobId(['cite-ledger', data.auditRunId]);
  await queue.add('run-cite-ledger-pipeline', data, { jobId });
  return true;
}