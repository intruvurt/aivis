import { Worker, type ConnectionOptions, type Job, type WorkerOptions } from 'bullmq';
import { sanitizeReason } from './sanitizeReason.js';
import type { WorkerLogger } from './workerHarness.js';

export type JobProcessor<TData, TResult> = (job: Job<TData, TResult, string>) => Promise<TResult>;

export interface CreateWorkerOptions<TData, TResult> {
  role: string;
  queueName: string;
  connection: ConnectionOptions;
  processor: JobProcessor<TData, TResult>;
  logger: WorkerLogger;
  concurrency?: number;
  /** Extra BullMQ options (lockDuration, limiter, ...). connection and concurrency are set above. */
  workerOptions?: Omit<WorkerOptions, 'connection' | 'concurrency'>;
  /** Stack traces are sanitized but off by default because they repeat the error message. */
  includeStack?: boolean;
}

const MAX_STACK_LENGTH = 2_000;

function durationMs(job: Job | undefined): number | undefined {
  if (!job?.processedOn || !job.finishedOn) return undefined;
  return job.finishedOn - job.processedOn;
}

/**
 * Builds one configured BullMQ worker. Job payloads (job.data / returnvalue) are never logged.
 */
export function createWorker<TData, TResult>({
  role,
  queueName,
  connection,
  processor,
  logger,
  concurrency = 1,
  workerOptions,
  includeStack = false,
}: CreateWorkerOptions<TData, TResult>): Worker<TData, TResult, string> {
  const worker = new Worker<TData, TResult, string>(queueName, processor, {
    ...workerOptions,
    connection,
    concurrency,
  });

  worker.on('ready', () => {
    logger.info({ event: 'worker_ready', role, queueName, concurrency });
  });

  worker.on('active', (job) => {
    logger.info({ event: 'worker_active', role, queueName, jobId: job.id, jobName: job.name });
  });

  worker.on('completed', (job) => {
    logger.info({
      event: 'worker_completed',
      role,
      queueName,
      jobId: job.id,
      jobName: job.name,
      durationMs: durationMs(job),
    });
  });

  worker.on('failed', (job, error) => {
    logger.error({
      event: 'worker_failed',
      role,
      queueName,
      jobId: job?.id,
      jobName: job?.name,
      attemptsMade: job?.attemptsMade,
      durationMs: durationMs(job),
      errorName: error.name,
      reason: sanitizeReason(error),
      ...(includeStack && error.stack ? { stack: sanitizeReason(error.stack, MAX_STACK_LENGTH) } : {}),
    });
  });

  worker.on('stalled', (jobId) => {
    logger.error({ event: 'worker_stalled', role, queueName, jobId });
  });

  // An unhandled 'error' event on an EventEmitter throws, so this listener is mandatory.
  worker.on('error', (error) => {
    logger.error({
      event: 'worker_error',
      role,
      queueName,
      errorName: error.name,
      reason: sanitizeReason(error),
    });
  });

  return worker;
}
