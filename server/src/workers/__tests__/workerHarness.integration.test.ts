/**
 * Integration tests against a real Redis + BullMQ.
 * Skipped unless TEST_REDIS_PORT is set, e.g.:
 *   redis-server --port 6391 --save "" --maxmemory-policy noeviction &
 *   TEST_REDIS_PORT=6391 npx vitest run
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Queue, QueueEvents, UnrecoverableError, type Job } from 'bullmq';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorker } from '../createWorker';
import { createWorkerHarness, type WorkerHarness, type WorkerLogger } from '../workerHarness';
import { runWorkerProcess, type ProcessHandle } from '../workerProcess';

const PORT = Number(process.env.TEST_REDIS_PORT ?? 0);
const connection = { host: '127.0.0.1', port: PORT };

interface Payload {
  secret: string;
  email: string;
}
interface Result {
  ok: boolean;
}
type Processor = (job: Job<Payload, Result, string>) => Promise<Result>;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function captureLogger() {
  const lines: Array<Record<string, unknown>> = [];
  const logger: WorkerLogger = {
    info: (fields) => void lines.push({ level: 'info', ...fields }),
    error: (fields) => void lines.push({ level: 'error', ...fields }),
  };
  return { lines, logger };
}

const payload: Payload = { secret: 'SECRET-PAYLOAD-123', email: 'lead@example.com' };

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup().catch(() => undefined);
  }
});

function newQueue(): { name: string; queue: Queue<Payload, Result> } {
  const name = `it-${randomUUID()}`;
  const queue = new Queue<Payload, Result>(name, { connection });
  cleanups.push(async () => {
    await queue.obliterate({ force: true }).catch(() => undefined);
    await queue.close();
  });
  return { name, queue };
}

function harnessFor(
  queueName: string,
  processor: Processor,
  logger: WorkerLogger,
  role = 'it-worker',
  extra: { connection?: { host: string; port: number }; startTimeoutMs?: number } = {},
): WorkerHarness {
  const harness = createWorkerHarness({
    logger,
    ...(extra.startTimeoutMs !== undefined ? { startTimeoutMs: extra.startTimeoutMs } : {}),
    definitions: [
      {
        role,
        create: () =>
          createWorker<Payload, Result>({
            role,
            queueName,
            connection: extra.connection ?? connection,
            processor,
            logger,
          }),
      },
    ],
  });
  cleanups.push(() => harness.close());
  return harness;
}

async function waitForState(queue: Queue, jobId: string, wanted: string, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = await queue.getJob(jobId);
    const state = job ? await job.getState() : 'missing';
    if (state === wanted) return;
    if (Date.now() > deadline) throw new Error(`job ${jobId} stuck in "${state}", wanted "${wanted}"`);
    await sleep(25);
  }
}

describe.skipIf(!PORT)('worker harness against real BullMQ + Redis', () => {
  it('becomes ready, reports running workers, and processes a job to completion', async () => {
    const { name, queue } = newQueue();
    const { logger, lines } = captureLogger();
    const harness = harnessFor(name, () => Promise.resolve({ ok: true }), logger);

    await harness.start();
    expect(harness.isReady()).toBe(true);
    expect(harness.getStatus().workers).toEqual([{ role: 'it-worker', running: true }]);

    const job = await queue.add('work', payload);
    await waitForState(queue, String(job.id), 'completed');

    const finished = await queue.getJob(String(job.id));
    expect(finished?.returnvalue).toEqual({ ok: true });
    expect(lines.some((line) => line.event === 'worker_completed')).toBe(true);
  });

  it('close() waits for the in-flight job, and the job result is persisted', async () => {
    const { name, queue } = newQueue();
    const { logger } = captureLogger();
    let markActive!: () => void;
    const active = new Promise<void>((resolve) => { markActive = resolve; });
    const harness = harnessFor(
      name,
      async () => {
        markActive();
        await sleep(600);
        return { ok: true };
      },
      logger,
    );
    await harness.start();

    const job = await queue.add('work', payload);
    await active;

    const startedAt = Date.now();
    await harness.close();
    const elapsed = Date.now() - startedAt;

    expect(elapsed).toBeGreaterThanOrEqual(300);
    const finished = await queue.getJob(String(job.id));
    expect(await finished?.getState()).toBe('completed');
    expect(harness.isReady()).toBe(false);
    expect(harness.getState()).toBe('closed');
  });

  it('a closed harness claims no new jobs', async () => {
    const { name, queue } = newQueue();
    const { logger } = captureLogger();
    const processor = vi.fn<Processor>(() => Promise.resolve({ ok: true }));
    const harness = harnessFor(name, processor, logger);
    await harness.start();
    await harness.close();

    const job = await queue.add('late', payload);
    await sleep(600);

    expect(processor).not.toHaveBeenCalled();
    expect(await (await queue.getJob(String(job.id)))?.getState()).toBe('waiting');
  });

  it('retries a retryable failure according to the job policy', async () => {
    const { name, queue } = newQueue();
    const { logger, lines } = captureLogger();
    let calls = 0;
    const harness = harnessFor(
      name,
      () => {
        calls += 1;
        return calls < 3 ? Promise.reject(new Error('transient upstream 503')) : Promise.resolve({ ok: true });
      },
      logger,
    );
    await harness.start();

    const job = await queue.add('work', payload, { attempts: 3, backoff: { type: 'fixed', delay: 50 } });
    await waitForState(queue, String(job.id), 'completed');

    expect(calls).toBe(3);
    expect(lines.filter((line) => line.event === 'worker_failed')).toHaveLength(2);
  });

  it('a permanent (UnrecoverableError) failure is not retried', async () => {
    const { name, queue } = newQueue();
    const { logger } = captureLogger();
    const processor = vi.fn<Processor>(() => Promise.reject(new UnrecoverableError('invalid input')));
    const harness = harnessFor(name, processor, logger);
    await harness.start();

    const job = await queue.add('work', payload, { attempts: 5, backoff: { type: 'fixed', delay: 50 } });
    await waitForState(queue, String(job.id), 'failed');
    await sleep(300);

    expect(processor).toHaveBeenCalledTimes(1);
  });

  it('logs never contain job payloads, credentials or contact details', async () => {
    const { name, queue } = newQueue();
    const { logger, lines } = captureLogger();
    const harness = harnessFor(
      name,
      () => Promise.reject(new Error('POST https://api.example.com/v1?token=SUPERSECRET-TOKEN failed for lead@example.com')),
      logger,
    );
    await harness.start();

    const job = await queue.add('work', payload);
    await waitForState(queue, String(job.id), 'failed');
    await harness.close();

    const everything = JSON.stringify(lines);
    expect(everything).toContain('worker_failed');
    for (const forbidden of ['SECRET-PAYLOAD-123', 'SUPERSECRET-TOKEN', 'lead@example.com']) {
      expect(everything).not.toContain(forbidden);
    }
    const failed = lines.find((line) => line.event === 'worker_failed');
    expect(failed).toMatchObject({ role: 'it-worker', queueName: name, jobId: String(job.id) });
    expect(failed).not.toHaveProperty('stack');
  });

  it('QueueEvents sees jobs handled by separate worker instances on one queue', async () => {
    const { name, queue } = newQueue();
    const { logger } = captureLogger();
    const handledBy = new Set<string>();
    const make = (role: string) =>
      harnessFor(name, async () => { handledBy.add(role); await sleep(60); return { ok: true }; }, logger, role);
    const [one, two] = [make('replica-1'), make('replica-2')];
    await Promise.all([one.start(), two.start()]);

    const events = new QueueEvents(name, { connection });
    cleanups.push(() => events.close());
    await events.waitUntilReady();
    let completed = 0;
    events.on('completed', () => { completed += 1; });

    await queue.addBulk(Array.from({ length: 8 }, () => ({ name: 'work', data: payload })));
    const deadline = Date.now() + 8_000;
    while (completed < 8 && Date.now() < deadline) await sleep(25);

    expect(completed).toBe(8);
    expect(handledBy.size).toBe(2);
  });

  it('SIGTERM end to end: in-flight job finishes, exit code 0, no forced exit', async () => {
    const { name, queue } = newQueue();
    const { logger, lines } = captureLogger();
    let markActive!: () => void;
    const active = new Promise<void>((resolve) => { markActive = resolve; });
    const harness = harnessFor(name, async () => { markActive(); await sleep(400); return { ok: true }; }, logger);

    class FakeProcess extends EventEmitter implements ProcessHandle {
      exitCode: number | string | null | undefined = undefined;
    }
    const proc = new FakeProcess();
    const exit = vi.fn();
    const workerProcess = runWorkerProcess({ harness, logger, proc, exit, shutdownTimeoutMs: 10_000, forceExitGraceMs: 60_000 });
    cleanups.push(async () => workerProcess.dispose());

    expect(await workerProcess.ready).toBe(true);
    const job = await queue.add('work', payload);
    await active;

    proc.emit('SIGTERM');
    expect(await workerProcess.shutdown('SIGTERM')).toBe(0);

    expect(proc.exitCode).toBe(0);
    expect(exit).not.toHaveBeenCalled();
    expect(await (await queue.getJob(String(job.id)))?.getState()).toBe('completed');
    expect(lines.map((line) => line.event)).toEqual(
      expect.arrayContaining(['worker_process_ready', 'worker_shutdown_started', 'worker_shutdown_completed']),
    );
  });

  it('Redis unreachable at startup: start() rejects within the deadline, readiness stays false, cleanup does not hang', async () => {
    const { logger, lines } = captureLogger();
    const harness = harnessFor(`down-${randomUUID()}`, () => Promise.resolve({ ok: true }), logger, 'down-worker', {
      connection: { host: '127.0.0.1', port: 6399 },
      startTimeoutMs: 1_500,
    });

    const startedAt = Date.now();
    await expect(harness.start()).rejects.toThrow(/Worker startup exceeded 1500ms/);
    const elapsed = Date.now() - startedAt;

    expect(elapsed).toBeLessThan(6_000);
    expect(harness.isReady()).toBe(false);
    expect(harness.getState()).toBe('idle');
    expect(lines.some((line) => line.event === 'worker_harness_start_failed')).toBe(true);

    await harness.close();
    expect(harness.getState()).toBe('closed');
  });
});
