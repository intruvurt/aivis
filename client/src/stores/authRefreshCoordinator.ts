/**
 * Cross-tab coordination for session refresh.
 *
 * All tabs of a browser share one refresh cookie, and the server rotates that
 * cookie on every refresh. If two tabs refresh at once, one of them sends a
 * cookie the other has just retired. These helpers make sure only one tab
 * talks to /api/user/refresh at a time, and let the other tabs reuse its
 * result instead of rotating the cookie again.
 */

export const REFRESH_WEB_LOCK_NAME = 'aivis-auth-refresh';
export const REFRESH_RESULT_KEY = 'aivis_auth_refresh_result';
/** A peer's refresh result is reused for this long. */
export const PEER_RESULT_FRESH_MS = 20_000;
/** Longest a tab waits for another tab's refresh before going ahead anyway. */
export const WEB_LOCK_WAIT_MS = 20_000;

export type SharedRefreshResult = {
  at: number;
  token: string;
  userId: string;
  user: unknown;
};

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readSharedRefreshResult(): SharedRefreshResult | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(REFRESH_RESULT_KEY);
    if (!raw) return null;
    return parseSharedRefreshResult(raw);
  } catch {
    return null;
  }
}

export function parseSharedRefreshResult(raw: string | null): SharedRefreshResult | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SharedRefreshResult>;
    if (
      !parsed ||
      typeof parsed.at !== 'number' ||
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      typeof parsed.userId !== 'string' ||
      !parsed.userId
    ) {
      return null;
    }
    return { at: parsed.at, token: parsed.token, userId: parsed.userId, user: parsed.user ?? null };
  } catch {
    return null;
  }
}

export function writeSharedRefreshResult(result: SharedRefreshResult): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(REFRESH_RESULT_KEY, JSON.stringify(result));
  } catch {
    // storage full or blocked: peers will simply refresh on their own
  }
}

export function clearSharedRefreshResult(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(REFRESH_RESULT_KEY);
  } catch {
    // ignore
  }
}

/**
 * A peer's result is worth reusing when it is recent and carries a token this
 * tab was not already using (if the server just rejected our token, getting
 * the same one back would not help).
 */
export function shouldAdoptPeerResult(
  result: SharedRefreshResult | null,
  currentToken: string | null,
  now: number,
  freshMs = PEER_RESULT_FRESH_MS
): result is SharedRefreshResult {
  if (!result) return false;
  const age = now - result.at;
  if (age < 0 || age > freshMs) return false;
  return result.token !== currentToken;
}

type LockManagerLike = {
  request: (
    name: string,
    options: { mode?: 'exclusive' | 'shared'; signal?: AbortSignal },
    callback: () => Promise<unknown>
  ) => Promise<unknown>;
};

function getLockManager(): LockManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks && typeof locks.request === 'function' ? locks : null;
}

export function hasWebLocks(): boolean {
  return getLockManager() !== null;
}

/**
 * Run `task` while holding a browser-wide exclusive lock (Web Locks API). The
 * lock is atomic across tabs, unlike a localStorage flag. If the lock cannot
 * be obtained in time, the task runs anyway: the server tolerates a short
 * overlap, and a stuck tab must never keep the others signed out.
 */
export async function runWithWebLock<T>(
  task: () => Promise<T>,
  waitMs = WEB_LOCK_WAIT_MS
): Promise<T> {
  const locks = getLockManager();
  if (!locks) return task();

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), waitMs) : null;
  let ran = false;
  let result: T | undefined;
  try {
    await locks.request(
      REFRESH_WEB_LOCK_NAME,
      controller ? { mode: 'exclusive', signal: controller.signal } : { mode: 'exclusive' },
      async () => {
        if (timer) clearTimeout(timer);
        ran = true;
        result = await task();
      }
    );
  } catch (err) {
    if (ran) throw err;
    // Lock wait aborted or the lock manager failed: go ahead without it.
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!ran) return task();
  return result as T;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
