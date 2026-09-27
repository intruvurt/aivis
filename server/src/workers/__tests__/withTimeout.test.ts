import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimeoutError, withTimeout } from '../withTimeout';

describe('withTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves with the value and leaves no timer behind', async () => {
    await expect(withTimeout(Promise.resolve('done'), 5_000)).resolves.toBe('done');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('propagates the original rejection and leaves no timer behind', async () => {
    await expect(withTimeout(Promise.reject(new Error('nope')), 5_000)).rejects.toThrow('nope');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with a labelled TimeoutError at the deadline', async () => {
    const pending = withTimeout(new Promise<never>(() => undefined), 1_000, 'Thing');
    const assertion = expect(pending).rejects.toSatisfy(
      (error: unknown) => error instanceof TimeoutError && error.message === 'Thing exceeded 1000ms deadline',
    );
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });
});
