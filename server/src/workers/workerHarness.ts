import { withTimeout } from './withTimeout.js';

/** Minimal logger contract. A pino/winston-style logger with (obj) signature satisfies it. */
export interface WorkerLogger {
  info(fields: Record<string, unknown>): void;
  error(fields: Record<string, unknown>): void;
}

/** The exact lifecycle contract owned by the harness. */
export interface LifecycleResource {
  waitUntilReady(): Promise<unknown>;
  close(): Promise<void>;
}

export interface WorkerDefinition {
  /** Stable unique name used in logs and health output. */
  role: string;
  /** Called exactly once per successful start. Must construct the lifecycle resource synchronously. */
  create: () => LifecycleResource;
}

export type HarnessState = 'idle' | 'starting' | 'ready' | 'closing' | 'closed';

export interface HarnessStatus {
  state: HarnessState;
  ready: boolean;
  workers: ReadonlyArray<{ role: string; running: boolean }>;
}

export interface WorkerHarness {
  /** Idempotent. Concurrent calls share one startup. Rejects if startup fails or times out. */
  start(): Promise<void>;
  /** Idempotent. Every caller receives the same promise and awaits real completion. */
  close(): Promise<void>;
  /** True only after every retained resource has completed readiness. */
  isReady(): boolean;
  getState(): HarnessState;
  getStatus(): HarnessStatus;
}

export interface WorkerHarnessOptions {
  definitions: readonly WorkerDefinition[];
  logger: WorkerLogger;
  /**
   * How long start() waits for every resource to become ready. BullMQ retries Redis
   * connections indefinitely, so without a deadline start() would hang when Redis is down.
   */
  startTimeoutMs?: number;
}

const DEFAULT_START_TIMEOUT_MS = 30_000;

interface RunningWorker {
  role: string;
  worker: LifecycleResource;
}

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * A harness is single-use: idle -> starting -> ready -> closing -> closed.
 * A failed start returns it to idle so a supervisor-less caller may retry;
 * once close() has been requested it can never start again.
 */
export function createWorkerHarness(options: WorkerHarnessOptions): WorkerHarness {
  const { definitions, logger } = options;
  const startTimeoutMs = options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;

  if (definitions.length === 0) {
    throw new Error('createWorkerHarness requires at least one worker definition');
  }
  const roles = new Set<string>();
  for (const definition of definitions) {
    if (roles.has(definition.role)) {
      throw new Error(`Duplicate worker role: ${definition.role}`);
    }
    roles.add(definition.role);
  }

  let state: HarnessState = 'idle';
  let running: RunningWorker[] = [];
  let startPromise: Promise<void> | null = null;
  let closePromise: Promise<void> | null = null;

  async function closeAll(): Promise<Error[]> {
    const toClose = running;
    running = [];

    const results = await Promise.allSettled(toClose.map(({ worker }) => worker.close()));
    const failures: Error[] = [];

    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const role = toClose[index]?.role ?? 'unknown';
        const cause: unknown = result.reason;
        failures.push(new Error(`Worker "${role}" failed to close: ${describeError(cause)}`, { cause }));
      }
    });

    return failures;
  }

  async function doStart(): Promise<void> {
    // Worker construction is synchronous, so every worker exists before the first await.
    // That lets close() during startup reliably see and close all retained resources.
    const created: RunningWorker[] = [];
    try {
      for (const definition of definitions) {
        created.push({ role: definition.role, worker: definition.create() });
      }
    } catch (error) {
      running = created;
      await closeAll();
      state = 'idle';
      logger.error({ event: 'worker_harness_start_failed', phase: 'create', error: describeError(error) });
      throw error;
    }

    running = created;

    try {
      await withTimeout(
        Promise.all(created.map(({ worker }) => worker.waitUntilReady())),
        startTimeoutMs,
        'Worker startup',
      );
    } catch (error) {
      // If shutdown began meanwhile, close() owns cleanup; otherwise clean up here.
      if (state === 'starting') {
        await closeAll();
        state = 'idle';
      }
      logger.error({ event: 'worker_harness_start_failed', phase: 'ready', error: describeError(error) });
      throw error;
    }

    if (state !== 'starting') {
      throw new Error('Worker startup aborted because shutdown began');
    }

    state = 'ready';
    logger.info({ event: 'worker_harness_ready', workerCount: created.length });
  }

  async function doClose(): Promise<void> {
    state = 'closing';

    const pendingStart = startPromise;
    if (pendingStart) {
      // Let startup settle first so we close exactly the resources it created.
      await pendingStart.catch(() => undefined);
    }

    const workerCount = running.length;
    const failures = await closeAll();
    state = 'closed';

    if (failures.length > 0) {
      logger.error({
        event: 'worker_harness_close_failed',
        workerCount,
        failures: failures.map((failure) => failure.message),
      });
      throw new AggregateError(failures, 'One or more workers failed to close');
    }

    logger.info({ event: 'worker_harness_closed', workerCount });
  }

  function isReady(): boolean {
    return state === 'ready';
  }

  return {
    start(): Promise<void> {
      if (state === 'ready') return Promise.resolve();
      if (state === 'starting' && startPromise) return startPromise;
      if (state === 'closing' || state === 'closed') {
        return Promise.reject(new Error('Cannot start workers after shutdown has begun'));
      }

      state = 'starting';
      const attempt = doStart().finally(() => {
        if (startPromise === attempt) startPromise = null;
      });
      startPromise = attempt;
      return attempt;
    },

    close(): Promise<void> {
      if (!closePromise) closePromise = doClose();
      return closePromise;
    },

    isReady,

    getState(): HarnessState {
      return state;
    },

    getStatus(): HarnessStatus {
      return {
        state,
        ready: isReady(),
        workers: running.map(({ role }) => ({ role, running: state === 'ready' })),
      };
    },
  };
}
