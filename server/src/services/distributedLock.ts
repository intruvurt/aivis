import crypto from 'node:crypto';
import { getRedis } from '../infra/redis.js';

const DEFAULT_TTL_MS = 60_000;

function lockToken(): string {
  return crypto.randomUUID();
}

export async function tryAcquireLock(key: string, ttlMs: number = DEFAULT_TTL_MS): Promise<string | null> {
  const redis = getRedis();
  if (!redis) return null;
  const token = lockToken();
  const acquired = await redis.set(key, token, 'PX', ttlMs, 'NX');
  return acquired === 'OK' ? token : null;
}

export async function releaseLock(key: string, token: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  // Release only if token matches to avoid deleting someone else's lock.
  await redis.eval(
    "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
    1,
    key,
    token,
  );
}

export async function runWithDistributedLock<T>(
  key: string,
  fn: () => Promise<T>,
  opts?: { ttlMs?: number; onSkipped?: () => void },
): Promise<T | null> {
  const token = await tryAcquireLock(key, opts?.ttlMs);
  if (!token) {
    opts?.onSkipped?.();
    return null;
  }

  try {
    return await fn();
  } finally {
    await releaseLock(key, token).catch(() => undefined);
  }
}
