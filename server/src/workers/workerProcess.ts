import { sanitizeReason } from './sanitizeReason.js';
import { withTimeout } from './withTimeout.js';
import type { WorkerHarness, WorkerLogger } from './workerHarness.js';

export type ShutdownReason =
  | 'SIGTERM'
  | 'SIGINT'
  | 'uncaughtException'
  | 'unhandledRejection'
  | 'startup_failure';

/** The slice of `process` this module touches, so tests can pass an EventEmitter. */
export interface ProcessHandle {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  once(event: string, listener: (...args: unknown[]) => void): unknown;
  off(event: string, listener: (...args: unknown[]) => void): unknown;
  exitCode?: number | string | null | undefined;
}

export interface RunWorkerProcessOptions {
  harness: WorkerHarness;
  logger: WorkerLogger;
  /** Upper bound on harness.close(). Keep below your platform's termination grace period. */
  shutdownTimeoutMs?: number;
  /** After shutdown, if the event loop is still alive this long, exit explicitly. */
  forceExitGraceMs?: number;
  proc?: ProcessHandle;
  exit?: (code: number) => void;
}

export interface WorkerProcess {
  /** Resolves true when every worker is ready, false if startup failed. Never rejects. */
  ready: Promise<boolean>;
  /** Idempotent. Resolves with the exit code that was set. */
  shutdown(reason: ShutdownReason, error?: unknown): Promise<number>;
  /** Removes the listeners this module installed. */
  dispose(): void;
}

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 25_000;
const DEFAULT_FORCE_EXIT_GRACE_MS = 5_000;

export function runWorkerProcess(options: RunWorkerProcessOptions): WorkerProcess {
  const { harness, logger } = options;
  const shutdownTimeoutMs = options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const forceExitGraceMs = options.forceExitGraceMs ?? DEFAULT_FORCE_EXIT_GRACE_MS;
  const proc: ProcessHandle = options.proc ?? process;
  const exit = options.exit ?? ((code: number) => process.exit(code));

  let shutdownPromise: Promise<number> | null = null;
  let fatal = false;

  async function doShutdown(reason: ShutdownReason): Promise<number> {
    logger.info({ event: 'worker_shutdown_started', reason });

    let closeFailed = false;
    try {
      await withTimeout(harness.close(), shutdownTimeoutMs, 'Worker shutdown');
      logger.info({ event: 'worker_shutdown_completed', reason });
    } catch (error) {
      closeFailed = true;
      logger.error({
        event: 'worker_shutdown_failed',
        reason,
        error: sanitizeReason(error),
        causes:
          error instanceof AggregateError ? error.errors.map((cause) => sanitizeReason(cause)) : undefined,
      });
    }

    const code = fatal || closeFailed ? 1 : 0;
    proc.exitCode = code;

    // Let the loop drain naturally so logs flush; only force exit if something keeps it alive.
    const timer = setTimeout(() => exit(code), forceExitGraceMs);
    timer.unref();

    return code;
  }

  function shutdown(reason: ShutdownReason, error?: unknown): Promise<number> {
    if (error !== undefined) {
      fatal = true;
      logger.error({ event: 'worker_process_failure', reason, error: sanitizeReason(error) });
    }
    if (!shutdownPromise) shutdownPromise = doShutdown(reason);
    return shutdownPromise;
  }

  const onSigterm = (): void => void shutdown('SIGTERM');
  const onSigint = (): void => void shutdown('SIGINT');
  const onUncaught = (error: unknown): void =>
    void shutdown('uncaughtException', error ?? new Error('uncaughtException without an error'));
  const onUnhandled = (reason: unknown): void =>
    void shutdown('unhandledRejection', reason ?? new Error('unhandledRejection without a reason'));

  // Signals use once() so a second Ctrl+C falls back to Node's default and kills the process.
  proc.once('SIGTERM', onSigterm);
  proc.once('SIGINT', onSigint);
  // Fatal events use on() so a second error during shutdown is logged, not a crash mid-cleanup.
  proc.on('uncaughtException', onUncaught);
  proc.on('unhandledRejection', onUnhandled);

  const ready = harness.start().then(
    () => {
      logger.info({ event: 'worker_process_ready', workerCount: harness.getStatus().workers.length });
      return true;
    },
    (error: unknown) => {
      void shutdown('startup_failure', error);
      return false;
    },
  );

  return {
    ready,
    shutdown,
    dispose(): void {
      proc.off('SIGTERM', onSigterm);
      proc.off('SIGINT', onSigint);
      proc.off('uncaughtException', onUncaught);
      proc.off('unhandledRejection', onUnhandled);
    },
  };
}
