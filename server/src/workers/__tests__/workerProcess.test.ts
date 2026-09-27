import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HarnessStatus, WorkerHarness, WorkerLogger } from '../workerHarness';
import { runWorkerProcess, type ProcessHandle } from '../workerProcess';

class FakeProcess extends EventEmitter implements ProcessHandle {
  exitCode: number | string | null | undefined = undefined;
}

function fakeHarness(overrides: Partial<WorkerHarness> = {}): WorkerHarness & {
  start: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
} {
  const status: HarnessStatus = { state: 'ready', ready: true, workers: [{ role: 'a', running: true }] };
  return {
    start: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    isReady: () => true,
    getState: () => 'ready',
    getStatus: () => status,
    ...overrides,
  } as WorkerHarness & { start: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
}

function makeLogger(): WorkerLogger & { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> } {
  return { info: vi.fn(), error: vi.fn() };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe('runWorkerProcess', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts the harness and reports ready', async () => {
    const harness = fakeHarness();
    const logger = makeLogger();
    const worker = runWorkerProcess({ harness, logger, proc: new FakeProcess(), exit: vi.fn() });

    await expect(worker.ready).resolves.toBe(true);
    expect(harness.start).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({ event: 'worker_process_ready', workerCount: 1 });
    worker.dispose();
  });

  it.each(['SIGTERM', 'SIGINT'] as const)('%s closes the harness once and exits 0', async (signal) => {
    const harness = fakeHarness();
    const proc = new FakeProcess();
    const exit = vi.fn();
    const worker = runWorkerProcess({ harness, logger: makeLogger(), proc, exit });
    await worker.ready;

    proc.emit(signal);
    await flush();

    expect(harness.close).toHaveBeenCalledTimes(1);
    expect(proc.exitCode).toBe(0);
    worker.dispose();
  });

  it('shutdown is idempotent: repeated triggers share one close', async () => {
    const harness = fakeHarness();
    const worker = runWorkerProcess({ harness, logger: makeLogger(), proc: new FakeProcess(), exit: vi.fn() });
    await worker.ready;

    const [a, b] = await Promise.all([worker.shutdown('SIGTERM'), worker.shutdown('SIGINT')]);
    expect(a).toBe(0);
    expect(b).toBe(0);
    expect(harness.close).toHaveBeenCalledTimes(1);
    worker.dispose();
  });

  it('uncaughtException logs a sanitized failure, closes, and exits 1', async () => {
    const harness = fakeHarness();
    const logger = makeLogger();
    const proc = new FakeProcess();
    const worker = runWorkerProcess({ harness, logger, proc, exit: vi.fn() });
    await worker.ready;

    proc.emit('uncaughtException', new Error('GET https://api.example.com/x?token=SUPERSECRET failed'));
    await flush();

    expect(harness.close).toHaveBeenCalledTimes(1);
    expect(proc.exitCode).toBe(1);
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).toContain('worker_process_failure');
    expect(logged).not.toContain('SUPERSECRET');
    worker.dispose();
  });

  it('unhandledRejection with no reason still counts as fatal', async () => {
    const harness = fakeHarness();
    const proc = new FakeProcess();
    const worker = runWorkerProcess({ harness, logger: makeLogger(), proc, exit: vi.fn() });
    await worker.ready;

    proc.emit('unhandledRejection', undefined);
    await flush();

    expect(proc.exitCode).toBe(1);
    worker.dispose();
  });

  it('a second fatal error during shutdown is logged and keeps exit code 1', async () => {
    let releaseClose!: () => void;
    const harness = fakeHarness({
      close: vi.fn(() => new Promise<void>((resolve) => { releaseClose = resolve; })),
    });
    const logger = makeLogger();
    const proc = new FakeProcess();
    const worker = runWorkerProcess({ harness, logger, proc, exit: vi.fn() });
    await worker.ready;

    proc.emit('SIGTERM');
    await flush();
    proc.emit('uncaughtException', new Error('late failure'));
    releaseClose();
    await flush();

    expect(harness.close).toHaveBeenCalledTimes(1);
    expect(proc.exitCode).toBe(1);
    expect(JSON.stringify(logger.error.mock.calls)).toContain('late failure');
    worker.dispose();
  });

  it('a hung close hits the deadline: exit code 1 and an explicit forced exit', async () => {
    const harness = fakeHarness({ close: vi.fn(() => new Promise<void>(() => undefined)) });
    const logger = makeLogger();
    const proc = new FakeProcess();
    const exit = vi.fn();
    const worker = runWorkerProcess({
      harness,
      logger,
      proc,
      exit,
      shutdownTimeoutMs: 1_000,
      forceExitGraceMs: 500,
    });
    await worker.ready;

    const shutdown = worker.shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(1_001);
    await expect(shutdown).resolves.toBe(1);

    expect(proc.exitCode).toBe(1);
    expect(JSON.stringify(logger.error.mock.calls)).toContain('worker_shutdown_failed');
    expect(exit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(exit).toHaveBeenCalledWith(1);
    worker.dispose();
  });

  it('a close that rejects exits 1 and reports the underlying causes', async () => {
    const harness = fakeHarness({
      close: vi.fn(() => Promise.reject(new AggregateError([new Error('lock lost')], 'close failed'))),
    });
    const logger = makeLogger();
    const worker = runWorkerProcess({ harness, logger, proc: new FakeProcess(), exit: vi.fn() });
    await worker.ready;

    await expect(worker.shutdown('SIGTERM')).resolves.toBe(1);
    expect(JSON.stringify(logger.error.mock.calls)).toContain('lock lost');
    worker.dispose();
  });

  it('startup failure shuts down and exits 1, and ready resolves false rather than rejecting', async () => {
    const harness = fakeHarness({ start: vi.fn(() => Promise.reject(new Error('redis down'))) });
    const proc = new FakeProcess();
    const worker = runWorkerProcess({ harness, logger: makeLogger(), proc, exit: vi.fn() });

    await expect(worker.ready).resolves.toBe(false);
    await flush();

    expect(harness.close).toHaveBeenCalledTimes(1);
    expect(proc.exitCode).toBe(1);
    worker.dispose();
  });

  it('a signal that arrives during startup still triggers a close', async () => {
    let releaseStart!: () => void;
    const harness = fakeHarness({
      start: vi.fn(() => new Promise<void>((resolve) => { releaseStart = resolve; })),
    });
    const proc = new FakeProcess();
    const worker = runWorkerProcess({ harness, logger: makeLogger(), proc, exit: vi.fn() });

    proc.emit('SIGTERM');
    await flush();
    expect(harness.close).toHaveBeenCalledTimes(1);

    releaseStart();
    await worker.ready;
    worker.dispose();
  });

  it('dispose() removes every listener it installed', async () => {
    const proc = new FakeProcess();
    const worker = runWorkerProcess({ harness: fakeHarness(), logger: makeLogger(), proc, exit: vi.fn() });
    await worker.ready;
    expect(proc.listenerCount('SIGTERM')).toBe(1);

    worker.dispose();
    for (const event of ['SIGTERM', 'SIGINT', 'uncaughtException', 'unhandledRejection']) {
      expect(proc.listenerCount(event)).toBe(0);
    }
  });
});
