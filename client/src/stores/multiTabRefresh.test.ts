// @vitest-environment happy-dom
/**
 * Several open tabs used to sign the user out. Tabs raced on the shared,
 * rotating refresh cookie: the loser got 429 (lock) or a replay 401, and a
 * failed refresh was treated as a sign-out. These tests pin the fixed flow.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/core.js', () => ({ apiFetch: vi.fn() }));

const coordinator = await import('./authRefreshCoordinator.js');
const { useAuthStore } = await import('./authStore.js');

const USER = { id: 'u_1', email: 'owner@example.com', tier: 'agency' };

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function resetStore(token: string | null) {
  useAuthStore.setState({
    user: token ? (USER as any) : null,
    token,
    isAuthenticated: !!token,
    isHydrated: true,
  });
  localStorage.setItem('aivis_auth_refresh_hint', '1');
  if (token) localStorage.setItem('aivis_auth_session_token', token);
}

describe('shouldAdoptPeerResult', () => {
  const now = 100_000;
  const peer = { at: now - 1000, token: 'new', userId: 'u_1', user: USER };
  it('adopts a fresh result with a different token', () => {
    expect(coordinator.shouldAdoptPeerResult(peer, 'old', now)).toBe(true);
    expect(coordinator.shouldAdoptPeerResult(peer, null, now)).toBe(true);
  });
  it('ignores stale results and the token we already have', () => {
    expect(coordinator.shouldAdoptPeerResult({ ...peer, at: now - 60_000 }, 'old', now)).toBe(
      false
    );
    expect(coordinator.shouldAdoptPeerResult(peer, 'new', now)).toBe(false);
    expect(coordinator.shouldAdoptPeerResult(null, 'old', now)).toBe(false);
  });
  it('rejects malformed stored values', () => {
    expect(coordinator.parseSharedRefreshResult('{"at":1}')).toBeNull();
    expect(coordinator.parseSharedRefreshResult('not json')).toBeNull();
  });
});

describe('refreshUser across tabs', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reuses a fresh result from another tab without calling the server', async () => {
    resetStore('old');
    coordinator.writeSharedRefreshResult({
      at: Date.now(),
      token: 'peer-token',
      userId: 'u_1',
      user: USER,
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(useAuthStore.getState().refreshUser({ force: true })).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuthStore.getState().token).toBe('peer-token');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('retries after 409 REFRESH_SUPERSEDED instead of signing out', async () => {
    resetStore('old');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(409, { code: 'REFRESH_SUPERSEDED' }, { 'Retry-After': '0' }))
      .mockResolvedValueOnce(json(200, { success: true, token: 'fresh', user: USER }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(useAuthStore.getState().refreshUser({ force: true })).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState().token).toBe('fresh');
    expect(coordinator.readSharedRefreshResult()?.token).toBe('fresh');
  });

  it('keeps the session when refresh is rate limited', async () => {
    resetStore('old');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(json(429, { code: 'REFRESH_TOO_FREQUENT' }, { 'Retry-After': '20' }))
    );

    await expect(useAuthStore.getState().refreshUser({ force: true })).resolves.toBe(false);
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.token).toBe('old');
    expect(localStorage.getItem('aivis_auth_refresh_hint')).toBe('1');
  });

  it('keeps the session when the server is temporarily unavailable', async () => {
    resetStore('old');
    // Clear failure cooldown left by the previous test.
    await new Promise((r) => setTimeout(r, 0));
    localStorage.removeItem('aivis_auth_refresh_rate_limit_until');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(503, { code: 'REFRESH_UNAVAILABLE' })));
    await useAuthStore.getState().refreshUser({ force: true });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().token).toBe('old');
  });
});

describe('runWithWebLock', () => {
  it('serialises tasks that share the lock', async () => {
    const order: string[] = [];
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    let queue = Promise.resolve();
    vi.stubGlobal('navigator', {
      locks: {
        request: (_n: string, _o: unknown, cb: () => Promise<unknown>) => {
          const run = queue.then(cb);
          queue = run.then(
            () => undefined,
            () => undefined
          );
          return run;
        },
      },
    });
    const a = coordinator.runWithWebLock(async () => {
      order.push('a:start');
      await held;
      order.push('a:end');
    });
    const b = coordinator.runWithWebLock(async () => {
      order.push('b');
    });
    await Promise.resolve();
    release();
    await Promise.all([a, b]);
    expect(order).toEqual(['a:start', 'a:end', 'b']);
    vi.unstubAllGlobals();
  });

  it('runs the task anyway when the lock is not available in time', async () => {
    vi.stubGlobal('navigator', {
      locks: {
        request: (_n: string, o: { signal?: AbortSignal }) =>
          new Promise((_res, rej) =>
            o.signal?.addEventListener('abort', () => rej(new Error('aborted')))
          ),
      },
    });
    await expect(coordinator.runWithWebLock(async () => 'ran', 10)).resolves.toBe('ran');
    vi.unstubAllGlobals();
  });
});
