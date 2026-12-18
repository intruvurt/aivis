// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useNotifications from './useNotifications.js';
import { apiFetch } from '../utils/api.js';

let authState: { isAuthenticated: boolean; token: string | null };

vi.mock('../stores/authStore', () => {
  const store: any = (selector?: (s: unknown) => unknown) =>
    selector ? selector(store.getState()) : store.getState();
  store.getState = () => authState;
  return { useAuthStore: store };
});

vi.mock('../stores/settingsStore', () => ({
  useSettingsStore: (selector: (s: unknown) => unknown) =>
    selector({ notificationSound: false, browserNotifications: false }),
}));

vi.mock('../utils/api', () => ({
  apiFetch: vi.fn(),
}));

const mockedApiFetch = vi.mocked(apiFetch);

describe('useNotifications polling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState = { isAuthenticated: false, token: null };
  });

  it('does not request notifications when signed out', async () => {
    renderHook(() => useNotifications());
    await new Promise((r) => setTimeout(r, 20));
    expect(mockedApiFetch).not.toHaveBeenCalled();
  });

  it('does not request notifications when flagged authenticated but token is missing', async () => {
    authState = { isAuthenticated: true, token: null };
    renderHook(() => useNotifications());
    await new Promise((r) => setTimeout(r, 20));
    expect(mockedApiFetch).not.toHaveBeenCalled();
  });

  it('requests notifications once when signed in with a token', async () => {
    authState = { isAuthenticated: true, token: 'tok_abc' };
    mockedApiFetch.mockResolvedValue(
      new Response(JSON.stringify({ data: { notifications: [], unreadCount: 0 } }), { status: 200 })
    );
    renderHook(() => useNotifications());
    await new Promise((r) => setTimeout(r, 20));
    expect(mockedApiFetch).toHaveBeenCalledWith(
      '/api/features/notifications?limit=25',
      expect.anything()
    );
  });

  it('stops probing after a 401 until the token changes', async () => {
    authState = { isAuthenticated: true, token: 'tok_expired' };
    mockedApiFetch.mockResolvedValue(new Response('{}', { status: 401 }));
    const { result } = renderHook(() => useNotifications());
    await new Promise((r) => setTimeout(r, 20));
    const callsAfter401 = mockedApiFetch.mock.calls.length;
    await result.current.refresh();
    await result.current.refresh();
    expect(mockedApiFetch.mock.calls.length).toBe(callsAfter401);
  });

  it('backs off when freshly refreshed tokens keep getting 401', async () => {
    let now = 1_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      authState = { isAuthenticated: true, token: 'tok_1' };
      mockedApiFetch.mockImplementation(async () => new Response('{}', { status: 401 }));
      const { result } = renderHook(() => useNotifications());
      await new Promise((r) => setTimeout(r, 20));

      // A refresh hands out a new token: one immediate retry is allowed.
      now += 10_000;
      authState = { isAuthenticated: true, token: 'tok_2' };
      await result.current.refresh();
      const callsAfterSecond401 = mockedApiFetch.mock.calls.length;
      expect(callsAfterSecond401).toBeGreaterThanOrEqual(2);

      // Two rejections in a row: another new token must not retry right away.
      now += 10_000;
      authState = { isAuthenticated: true, token: 'tok_3' };
      await result.current.refresh();
      expect(mockedApiFetch.mock.calls.length).toBe(callsAfterSecond401);

      // After the back-off window it may try again.
      now += 61_000;
      await result.current.refresh();
      expect(mockedApiFetch.mock.calls.length).toBe(callsAfterSecond401 + 1);
    } finally {
      nowSpy.mockRestore();
    }
  });
});
