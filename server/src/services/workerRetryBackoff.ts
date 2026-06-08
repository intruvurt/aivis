/**
 * Worker Retry Backoff Manager
 *
 * Provides exponential backoff for background worker loops that encounter
 * connection failures or transient errors. Prevents connection storms by
 * applying increasing delays between retry attempts.
 *
 * Features:
 * - Per-worker backoff tracking (separate state for each worker)
 * - Exponential backoff with configurable base and max delays
 * - Automatic reset on successful operations
 * - Jitter to prevent thundering herd
 */

interface BackoffConfig {
  initialDelayMs?: number;  // Starting delay (default: 1000ms)
  maxDelayMs?: number;      // Maximum delay cap (default: 60000ms)
  multiplier?: number;      // Exponential growth factor (default: 2)
  jitterFactor?: number;    // Randomization 0-1 (default: 0.1 = 10%)
}

interface WorkerBackoffState {
  failureCount: number;
  lastFailureTime: number;
  nextRetryTime: number;
}

const DEFAULT_CONFIG: Required<BackoffConfig> = {
  initialDelayMs: 1000,
  maxDelayMs: 60000,
  multiplier: 2,
  jitterFactor: 0.1,
};

class WorkerRetryBackoffManager {
  private workerStates = new Map<string, WorkerBackoffState>();
  private configs = new Map<string, Required<BackoffConfig>>();

  /**
   * Register a worker with optional custom backoff config
   */
  registerWorker(workerId: string, config?: BackoffConfig): void {
    this.configs.set(workerId, {
      ...DEFAULT_CONFIG,
      ...config,
    });
    this.reset(workerId);
  }

  /**
   * Check if worker should retry now or wait longer
   * Returns true if safe to retry, false if still in backoff
   */
  canRetry(workerId: string): boolean {
    const state = this.workerStates.get(workerId);
    if (!state) {
      this.registerWorker(workerId);
      return true;
    }
    return Date.now() >= state.nextRetryTime;
  }

  /**
   * Get milliseconds to wait before next retry
   */
  getWaitTimeMs(workerId: string): number {
    const state = this.workerStates.get(workerId);
    if (!state) return 0;
    const waitMs = Math.max(0, state.nextRetryTime - Date.now());
    return waitMs;
  }

  /**
   * Record a failed attempt and calculate next retry time
   */
  recordFailure(workerId: string): number {
    let state = this.workerStates.get(workerId);
    if (!state) {
      this.registerWorker(workerId);
      state = this.workerStates.get(workerId)!;
    }

    const config = this.configs.get(workerId) || DEFAULT_CONFIG;
    state.failureCount++;
    state.lastFailureTime = Date.now();

    // Calculate delay with exponential backoff
    const baseDelay = Math.min(
      config.initialDelayMs * Math.pow(config.multiplier, state.failureCount - 1),
      config.maxDelayMs
    );

    // Add jitter to prevent thundering herd
    const jitter = baseDelay * config.jitterFactor * Math.random();
    const totalDelay = baseDelay + jitter;

    state.nextRetryTime = Date.now() + totalDelay;

    return totalDelay;
  }

  /**
   * Record successful operation and reset backoff state
   */
  recordSuccess(workerId: string): void {
    this.reset(workerId);
  }

  /**
   * Reset worker backoff state
   */
  reset(workerId: string): void {
    this.workerStates.set(workerId, {
      failureCount: 0,
      lastFailureTime: 0,
      nextRetryTime: 0,
    });
  }

  /**
   * Get current backoff state for monitoring/debugging
   */
  getState(workerId: string): WorkerBackoffState | undefined {
    return this.workerStates.get(workerId);
  }

  /**
   * Get all worker states (for diagnostics)
   */
  getAllStates(): Record<string, WorkerBackoffState> {
    const result: Record<string, WorkerBackoffState> = {};
    for (const [id, state] of this.workerStates) {
      result[id] = state;
    }
    return result;
  }
}

/**
 * Global singleton instance
 */
export const workerRetryBackoff = new WorkerRetryBackoffManager();

/**
 * Convenience wrapper for loop-style workers
 * Usage:
 *   const delayMs = await workerRetryBackoff.waitForRetry('my-worker', async () => {
 *     // your work here
 *   });
 */
export async function executeWithBackoff(
  workerId: string,
  operation: () => Promise<void>,
  config?: BackoffConfig
): Promise<void> {
  if (!workerRetryBackoff.getState(workerId)) {
    workerRetryBackoff.registerWorker(workerId, config);
  }

  if (!workerRetryBackoff.canRetry(workerId)) {
    const waitMs = workerRetryBackoff.getWaitTimeMs(workerId);
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  try {
    await operation();
    workerRetryBackoff.recordSuccess(workerId);
  } catch (error: unknown) {
    const delayMs = workerRetryBackoff.recordFailure(workerId);
    const state = workerRetryBackoff.getState(workerId);
    console.warn(
      `[${workerId}] Error (attempt #${state?.failureCount || 1}): ${
        error instanceof Error ? error.message : String(error)
      }. Backing off for ${Math.round(delayMs)}ms`
    );
    throw error;
  }
}

/**
 * Async sleep helper
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
