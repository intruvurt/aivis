import { describe, expect, it, vi } from 'vitest';
import {
  createWorkerHarness,
  type LifecycleResource,
  type WorkerDefinition,
  type WorkerLogger,
} from '../workerHarness';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeWorker extends LifecycleResource {
  ready: Deferred<void>;
  closeCalls: number;
  closeImpl: () => Promise<void>;
}

function fakeWorker(): FakeWorker {
  const worker: FakeWorker = {
    ready: deferred(),
    closeCalls: 0,
    closeImpl: () => Promise.resolve(),
    waitUntilReady() {
      return worker.ready.promise;
    },
    close() {
      worker.closeCalls += 1;
      return worker.closeImpl();
    },
  };
  return worker;
}

function makeLogger(): WorkerLogger & { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> } {
  return { info: vi.fn(), error: vi.fn() };
}

function setup(roles: string[] = ['a', 'b', 'c'], startTimeoutMs?: number) {
  const workers = new Map<string, FakeWorker>();
  const createCounts = new Map<string, number>();
  const definitions: WorkerDefinition[] = roles.map((role) => ({
    role,
    create: () => {
      createCounts.set(role, (createCounts.get(role) ?? 0) + 1);
      const worker = fakeWorker();
      workers.set(role, worker);
      return worker;
    },
  }));
  const logger = makeLogger();
  const harness = createWorkerHarness({
    definitions,
    logger,
    ...(startTimeoutMs !== undefined ? { startTimeoutMs } : {}),
  });
  const get = (role: string): FakeWorker => {
    const worker = workers.get(role);
    if (!worker) throw new Error(`worker ${role} was never created`);
    return worker;
  };
  const readyAll = (): void => roles.forEach((role) => get(role).ready.resolve());
  return { harness, logger, get, createCounts, readyAll };
}

describe('construction', () => {
  it('fails closed with zero definitions', () => {
    expect(() => createWorkerHarness({ definitions: [], logger: makeLogger() })).toThrow(/at least one/);
  });

  it('rejects duplicate roles', () => {
    const definition: WorkerDefinition = { role: 'dup', create: () => fakeWorker() };
    expect(() =>
      createWorkerHarness({ definitions: [definition, definition], logger: makeLogger() }),
    ).toThrow(/Duplicate worker role: dup/);
  });

  it('creates nothing until start()', () => {
    const { harness, createCounts } = setup();
    expect(createCounts.size).toBe(0);
    expect(harness.getState()).toBe('idle');
    expect(harness.isReady()).toBe(false);
  });
});

describe('start', () => {
  it('creates every worker exactly once and is ready only after all report ready', async () => {
    const { harness, get, createCounts } = setup();
    const started = harness.start();

    expect([...createCounts.values()]).toEqual([1, 1, 1]);
    expect(harness.getState()).toBe('starting');

    get('a').ready.resolve();
    get('b').ready.resolve();
    await Promise.resolve();
    expect(harness.isReady()).toBe(false);

    get('c').ready.resolve();
    await started;

    expect(harness.isReady()).toBe(true);
    expect(harness.getState()).toBe('ready');
  });

  it('concurrent start() calls share one startup and never double-create', async () => {
    const { harness, readyAll, createCounts } = setup();
    const first = harness.start();
    const second = harness.start();
    const third = harness.start();
    readyAll();
    await Promise.all([first, second, third]);

    expect([...createCounts.values()]).toEqual([1, 1, 1]);
  });

  it('start() after ready is a no-op', async () => {
    const { harness, readyAll, createCounts } = setup();
    const started = harness.start();
    readyAll();
    await started;
    await harness.start();

    expect([...createCounts.values()]).toEqual([1, 1, 1]);
  });

  it('one worker failing readiness closes every worker and allows a retry', async () => {
    const { harness, get, logger, createCounts } = setup();
    const started = harness.start();
    get('a').ready.resolve();
    get('b').ready.reject(new Error('redis refused'));
    get('c').ready.resolve();

    await expect(started).rejects.toThrow('redis refused');

    for (const role of ['a', 'b', 'c']) {
      expect(get(role).closeCalls).toBe(1);
    }
    expect(harness.getState()).toBe('idle');
    expect(harness.isReady()).toBe(false);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'worker_harness_start_failed', phase: 'ready' }),
    );

    const retry = harness.start();
    expect([...createCounts.values()]).toEqual([2, 2, 2]);
    get('a').ready.resolve();
    get('b').ready.resolve();
    get('c').ready.resolve();
    await retry;
    expect(harness.isReady()).toBe(true);
  });

  it('closes already-created workers when a later create() throws', async () => {
    const created: FakeWorker[] = [];
    const definitions: WorkerDefinition[] = [
      { role: 'one', create: () => { const w = fakeWorker(); created.push(w); return w; } },
      { role: 'two', create: () => { const w = fakeWorker(); created.push(w); return w; } },
      { role: 'three', create: () => { throw new Error('bad config'); } },
    ];
    const harness = createWorkerHarness({ definitions, logger: makeLogger() });

    await expect(harness.start()).rejects.toThrow('bad config');
    expect(created.map((w) => w.closeCalls)).toEqual([1, 1]);
    expect(harness.getState()).toBe('idle');
  });

  it('fails with a timeout instead of hanging when a worker never becomes ready', async () => {
    vi.useFakeTimers();
    try {
      const { harness, get } = setup(['a', 'b'], 1_000);
      const started = harness.start();
      const assertion = expect(started).rejects.toThrow(/Worker startup exceeded 1000ms/);
      get('a').ready.resolve();

      await vi.advanceTimersByTimeAsync(1_001);
      await assertion;

      expect(get('a').closeCalls).toBe(1);
      expect(get('b').closeCalls).toBe(1);
      expect(harness.getState()).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('close', () => {
  async function ready(roles?: string[]) {
    const ctx = setup(roles);
    const started = ctx.harness.start();
    ctx.readyAll();
    await started;
    return ctx;
  }

  it('closes every worker exactly once, gracefully (not forced)', async () => {
    const { harness, get } = await ready();
    await harness.close();

    for (const role of ['a', 'b', 'c']) {
      expect(get(role).closeCalls).toBe(1);
    }
    expect(harness.getState()).toBe('closed');
    expect(harness.isReady()).toBe(false);
  });

  it('is idempotent: concurrent callers share one promise and all wait for real completion', async () => {
    const { harness, get } = await ready();
    const gate = deferred();
    get('a').closeImpl = () => gate.promise;

    const first = harness.close();
    const second = harness.close();
    expect(second).toBe(first);

    let secondSettled = false;
    void second.then(() => { secondSettled = true; });
    await Promise.resolve();
    await Promise.resolve();
    expect(secondSettled).toBe(false);
    expect(harness.isReady()).toBe(false);

    gate.resolve();
    await Promise.all([first, second]);

    for (const role of ['a', 'b', 'c']) {
      expect(get(role).closeCalls).toBe(1);
    }
  });

  it('a failing worker close does not stop the others and surfaces an AggregateError', async () => {
    const { harness, get, logger } = await ready();
    get('b').closeImpl = () => Promise.reject(new Error('lock lost'));

    await expect(harness.close()).rejects.toBeInstanceOf(AggregateError);

    expect(get('a').closeCalls).toBe(1);
    expect(get('c').closeCalls).toBe(1);
    expect(harness.getState()).toBe('closed');
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'worker_harness_close_failed' }),
    );
  });

  it('cannot start after close, and creates nothing', async () => {
    const { harness, createCounts } = await ready();
    await harness.close();
    await expect(harness.start()).rejects.toThrow(/after shutdown/);
    expect([...createCounts.values()]).toEqual([1, 1, 1]);
  });

  it('close() on a never-started harness is a clean no-op that still blocks later starts', async () => {
    const { harness, createCounts } = setup();
    await harness.close();
    expect(harness.getState()).toBe('closed');
    await expect(harness.start()).rejects.toThrow(/after shutdown/);
    expect(createCounts.size).toBe(0);
  });

  it('close() during startup waits for startup to settle, then closes every worker once', async () => {
    const { harness, get } = setup();
    const started = harness.start();
    const startOutcome = started.then(() => 'resolved', (error: Error) => error.message);

    const closing = harness.close();
    expect(harness.isReady()).toBe(false);

    get('a').ready.resolve();
    get('b').ready.resolve();
    get('c').ready.resolve();

    await closing;
    expect(await startOutcome).toMatch(/aborted because shutdown began/);
    for (const role of ['a', 'b', 'c']) {
      expect(get(role).closeCalls).toBe(1);
    }
    expect(harness.getState()).toBe('closed');
  });

  it('close() during a failing startup still closes each worker exactly once', async () => {
    const { harness, get } = setup();
    const started = harness.start();
    const startOutcome = started.catch((error: Error) => error.message);
    const closing = harness.close();

    get('a').ready.resolve();
    get('b').ready.reject(new Error('boom'));
    get('c').ready.resolve();

    await closing;
    expect(await startOutcome).toBe('boom');
    for (const role of ['a', 'b', 'c']) {
      expect(get(role).closeCalls).toBe(1);
    }
  });
});

describe('readiness and status', () => {
  it('reports all workers as running only while harness is ready', async () => {
    const { harness, readyAll } = setup();
    const started = harness.start();
    readyAll();
    await started;
    expect(harness.isReady()).toBe(true);
    expect(harness.getStatus()).toEqual({
      state: 'ready',
      ready: true,
      workers: [
        { role: 'a', running: true },
        { role: 'b', running: true },
        { role: 'c', running: true },
      ],
    });

    await harness.close();
    expect(harness.getStatus()).toEqual({
      state: 'closed',
      ready: false,
      workers: [],
    });
  });
});
