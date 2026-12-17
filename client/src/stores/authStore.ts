/// <reference types="vite/client" />
import { create } from 'zustand';
import config from '../config.js';
import { buildBearerHeader, normalizeAuthToken } from '../utils/authToken.js';
import { secureRandomToken } from '../lib/secureRandom.js';
import {
  REFRESH_RESULT_KEY,
  clearSharedRefreshResult,
  delay,
  hasWebLocks,
  parseSharedRefreshResult,
  readSharedRefreshResult,
  runWithWebLock,
  shouldAdoptPeerResult,
  writeSharedRefreshResult,
} from './authRefreshCoordinator.js';

/**
 * Per-account client state must not survive a logout: the next account in the
 * same tab or browser would otherwise see the previous user's report, audit
 * history and workspace. Stores register their reset here (avoids importing
 * them into the auth store), and their persisted localStorage keys are purged
 * even if the store module was never loaded in this session.
 */
const logoutCleanups = new Set<() => void>();
export const PER_ACCOUNT_STORAGE_KEYS = [
  'aivis-analysis',
  'aivis-workspace',
  'aivis.lastAnalyzedUrl',
] as const;

export function registerLogoutCleanup(fn: () => void): () => void {
  logoutCleanups.add(fn);
  return () => logoutCleanups.delete(fn);
}

function clearPerAccountState(): void {
  for (const fn of logoutCleanups) {
    try {
      fn();
    } catch {
      /* one store failing to reset must not block logout */
    }
  }
  if (typeof window === 'undefined') return;
  for (const key of PER_ACCOUNT_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  }
}

export type AuthTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

export type AuthUser = {
  id: string;
  email: string;
  name?: string;
  role?: string;
  full_name?: string;
  display_name?: string;
  tier?: AuthTier;
  trial_ends_at?: string | null;
  trial_active?: boolean;
  trial_used?: boolean;
  created_at?: string;
  avatar_url?: string;
  org_logo_url?: string;
  org_favicon_url?: string;
  company?: string;
  website?: string;
  is_verified?: boolean;
  verification_grace_active?: boolean;
  verification_grace_until?: string | null;
  onboarding_step?: string | null;
};

export type AuthState = {
  isHydrated: boolean;
  isAuthenticated: boolean;
  user: AuthUser | null;
  token: string | null;
  setUser: (user: AuthUser | null) => void;
  setToken: (token: string | null) => void;
  login: (user: AuthUser, token?: string | null) => void;
  logout: () => void;
  refreshUser: (options?: { force?: boolean }) => Promise<boolean>;
  hydrate: () => void;
  getAuthHeader: () => Record<string, string>;
};

const LEGACY_KEYS = ['aivis_auth_v2', 'auth-storage', 'aivis_auth_v1'];
const AUTH_TOKEN_STORAGE_KEY = 'aivis_auth_session_token';
const AUTH_REFRESH_HINT_KEY = 'aivis_auth_refresh_hint';

// ── NEW WIRING ADDED (Safe) ──
// Original auth flow untouched. Exported for client modules that need session-signal checks.
export const AUTH_REFRESH_HINT_STORAGE_KEY = AUTH_REFRESH_HINT_KEY;

function canUseStorage() {
  return typeof window !== 'undefined' && !!window.sessionStorage;
}

function canUseSessionStorage() {
  if (typeof window === 'undefined') return false;
  try {
    return !!window.sessionStorage;
  } catch {
    return false;
  }
}

function canUseLocalStorage() {
  if (typeof window === 'undefined') return false;
  try {
    return !!window.localStorage;
  } catch {
    return false;
  }
}

function clearLegacyAuthStorage() {
  if (!canUseStorage()) return;
  try {
    for (const key of LEGACY_KEYS) {
      window.sessionStorage.removeItem(key);
      window.localStorage.removeItem(key);
    }
    window.sessionStorage.removeItem('aivis-analysis');
    window.localStorage.removeItem('aivis-analysis');
  } catch {
    // ignore storage cleanup failures
  }
}

function readPersistedToken() {
  if (!canUseLocalStorage()) return null;
  try {
    // Migrate any legacy sessionStorage token to localStorage on first read
    const legacy = window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    if (legacy) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, legacy);
      window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
    return normalizeAuthToken(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writePersistedToken(token: string | null) {
  if (!canUseLocalStorage()) return;
  try {
    const normalized = normalizeAuthToken(token);
    if (normalized) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

function readRefreshHint() {
  if (!canUseLocalStorage()) return false;
  try {
    return window.localStorage.getItem(AUTH_REFRESH_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function readAuthRefreshHintSafe(): boolean {
  return readRefreshHint();
}

function writeRefreshHint(enabled: boolean) {
  if (!canUseLocalStorage()) return;
  try {
    if (enabled) {
      window.localStorage.setItem(AUTH_REFRESH_HINT_KEY, '1');
    } else {
      window.localStorage.removeItem(AUTH_REFRESH_HINT_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

async function fetchWithTimeout(
  input: string | URL | Request,
  init: RequestInit,
  timeoutMs = 15000
) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}

function normalizeAuthUser(raw: unknown): AuthUser | null {
  if (!raw || typeof raw !== 'object') return null;

  const source = raw as Record<string, unknown>;

  const user: AuthUser = {
    id: String(source.id ?? ''),
    email: String(source.email ?? ''),
    name: typeof source.name === 'string' ? source.name : undefined,
    role: typeof source.role === 'string' ? source.role : undefined,
    tier: (source.tier as AuthTier) ?? 'observer',
    trial_ends_at:
      typeof source.trial_ends_at === 'string' || source.trial_ends_at === null
        ? (source.trial_ends_at as string | null)
        : null,
    trial_active: source.trial_active === true,
    trial_used: source.trial_used === true,
    full_name:
      (source.full_name as string | undefined) ?? (source.name as string | undefined) ?? undefined,
    display_name:
      (source.display_name as string | undefined) ??
      (source.name as string | undefined) ??
      undefined,
    created_at: source.created_at as string | undefined,
    avatar_url: source.avatar_url as string | undefined,
    org_logo_url: source.org_logo_url as string | undefined,
    org_favicon_url: source.org_favicon_url as string | undefined,
    company: source.company as string | undefined,
    website: source.website as string | undefined,
    is_verified: source.is_verified === true,
    verification_grace_active: source.verification_grace_active === true,
    verification_grace_until:
      typeof source.verification_grace_until === 'string' ||
      source.verification_grace_until === null
        ? (source.verification_grace_until as string | null)
        : null,
    onboarding_step:
      typeof source.onboarding_step === 'string' ? (source.onboarding_step as string) : null,
  };

  if (!user.id || !user.email) return null;
  return user;
}

let refreshUserInFlight: Promise<boolean> | null = null;
const REFRESH_LOCK_KEY = 'aivis_auth_refresh_lock';
const REFRESH_DONE_KEY = 'aivis_auth_refresh_done';
const REFRESH_RATE_LIMIT_UNTIL_KEY = 'aivis_auth_refresh_rate_limit_until';
const REFRESH_MIN_FAILURE_COOLDOWN_MS = 5000;
const REFRESH_LOCK_TTL_MS = 15000;
const REFRESH_DEFAULT_RATE_LIMIT_BACKOFF_MS = 30_000;
const REFRESH_MAX_RATE_LIMIT_BACKOFF_MS = 5 * 60_000;
const TAB_ID = secureRandomToken(12);
let lastRefreshFailureAt = 0;
let refreshBlockedAfter401 = false;
let refreshBlockedAfter401Until = 0;
let refreshRateLimitedUntilAt = 0;
const REFRESH_401_BLOCK_MS = 45_000;

function nowMs() {
  return Date.now();
}

function readSharedRefreshRateLimitUntil(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem(REFRESH_RATE_LIMIT_UNTIL_KEY);
    const parsed = Number(raw || 0);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeSharedRefreshRateLimitUntil(untilMs: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (untilMs > 0) {
      window.localStorage.setItem(REFRESH_RATE_LIMIT_UNTIL_KEY, String(untilMs));
    } else {
      window.localStorage.removeItem(REFRESH_RATE_LIMIT_UNTIL_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

function parseRetryAfterMs(value: string | null): number {
  if (!value) return REFRESH_DEFAULT_RATE_LIMIT_BACKOFF_MS;

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, REFRESH_MAX_RATE_LIMIT_BACKOFF_MS);
  }

  const retryAt = Date.parse(value);
  if (Number.isFinite(retryAt)) {
    const delta = Math.max(0, retryAt - nowMs());
    if (delta > 0) return Math.min(delta, REFRESH_MAX_RATE_LIMIT_BACKOFF_MS);
  }

  return REFRESH_DEFAULT_RATE_LIMIT_BACKOFF_MS;
}

function setRefreshRateLimitedFor(durationMs: number): void {
  const bounded = Math.max(1000, Math.min(durationMs, REFRESH_MAX_RATE_LIMIT_BACKOFF_MS));
  const untilMs = nowMs() + bounded;
  refreshRateLimitedUntilAt = untilMs;
  writeSharedRefreshRateLimitUntil(untilMs);
}

function clearRefreshRateLimit(): void {
  refreshRateLimitedUntilAt = 0;
  writeSharedRefreshRateLimitUntil(0);
}

function tryAcquireCrossTabRefreshLock(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    const raw = window.localStorage.getItem(REFRESH_LOCK_KEY);
    const now = nowMs();
    if (raw) {
      const parsed = JSON.parse(raw) as { owner: string; expiresAt: number };
      if (parsed?.expiresAt > now && parsed.owner !== TAB_ID) {
        return false;
      }
    }
    window.localStorage.setItem(
      REFRESH_LOCK_KEY,
      JSON.stringify({ owner: TAB_ID, expiresAt: now + REFRESH_LOCK_TTL_MS })
    );
    return true;
  } catch {
    return true;
  }
}

function releaseCrossTabRefreshLock(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(REFRESH_LOCK_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { owner: string; expiresAt: number };
    if (parsed?.owner === TAB_ID) {
      window.localStorage.removeItem(REFRESH_LOCK_KEY);
      window.localStorage.setItem(REFRESH_DONE_KEY, JSON.stringify({ owner: TAB_ID, at: nowMs() }));
    }
  } catch {
    // ignore
  }
}

async function waitForPeerRefreshCompletion(timeoutMs = 5000): Promise<void> {
  if (typeof window === 'undefined') return;
  await new Promise<void>((resolve) => {
    let done = false;
    const startedAt = nowMs();

    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener('storage', onStorage);
      resolve();
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === REFRESH_DONE_KEY || event.key === REFRESH_LOCK_KEY) {
        finish();
      }
    };

    window.addEventListener('storage', onStorage);

    const timer = window.setInterval(() => {
      if (nowMs() - startedAt >= timeoutMs) {
        window.clearInterval(timer);
        finish();
      }
      try {
        const raw = window.localStorage.getItem(REFRESH_LOCK_KEY);
        if (!raw) {
          window.clearInterval(timer);
          finish();
          return;
        }
        const parsed = JSON.parse(raw) as { expiresAt?: number };
        if (!parsed?.expiresAt || parsed.expiresAt <= nowMs()) {
          window.clearInterval(timer);
          finish();
        }
      } catch {
        window.clearInterval(timer);
        finish();
      }
    }, 250);
  });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  isHydrated: false,
  isAuthenticated: false,
  user: null,
  token: null,

  setUser: (user) => {
    set({ user, isAuthenticated: !!user || !!get().token });
  },

  setToken: (token) => {
    const normalizedToken = normalizeAuthToken(token);
    writePersistedToken(normalizedToken);
    if (normalizedToken) {
      writeRefreshHint(true);
      refreshBlockedAfter401 = false;
      refreshBlockedAfter401Until = 0;
      clearRefreshRateLimit();
    } else {
      writeRefreshHint(false);
    }
    set({ token: normalizedToken, isAuthenticated: !!normalizedToken || !!get().user });
  },

  login: (user, token) => {
    clearLegacyAuthStorage();
    const normalizedToken = normalizeAuthToken(token);
    writePersistedToken(normalizedToken);
    writeRefreshHint(true);
    refreshBlockedAfter401 = false;
    refreshBlockedAfter401Until = 0;
    clearRefreshRateLimit();
    set({
      user,
      token: normalizedToken,
      isAuthenticated: true,
      isHydrated: true,
    });
  },

  logout: () => {
    writePersistedToken(null);
    clearSharedRefreshResult();
    writeRefreshHint(false);
    refreshBlockedAfter401 = false;
    refreshBlockedAfter401Until = 0;
    clearRefreshRateLimit();
    set({ user: null, token: null, isAuthenticated: false, isHydrated: true });
    clearLegacyAuthStorage();
    clearPerAccountState();

    if (typeof window !== 'undefined') {
      void fetch(`${config.API_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      }).catch(() => undefined);
    }
  },

  refreshUser: async (options) => {
    const forceRefresh = options?.force === true;
    if (refreshUserInFlight) return refreshUserInFlight;

    const snapshot = get();
    const hasTokenSignal = !!snapshot.token || !!readPersistedToken();
    const hasCookieSignal = readRefreshHint();

    // No local auth signal: skip network refresh entirely.
    // Applies even to forced refresh attempts to prevent anonymous refresh storms
    // that can trigger /api/user/refresh 429 responses.
    if (!hasTokenSignal && !hasCookieSignal) {
      set({ isHydrated: true, isAuthenticated: !!snapshot.user || !!snapshot.token });
      return false;
    }

    // After a hard 401, do not retry refresh until a new login/token event resets the flag.
    // This applies even to force refresh attempts to prevent repeated 401 loops.
    if (
      refreshBlockedAfter401 &&
      !hasTokenSignal &&
      !forceRefresh &&
      refreshBlockedAfter401Until > nowMs()
    ) {
      set({ isHydrated: true, isAuthenticated: !!snapshot.user || !!snapshot.token });
      return false;
    }

    if (refreshBlockedAfter401 && refreshBlockedAfter401Until <= nowMs()) {
      refreshBlockedAfter401 = false;
      refreshBlockedAfter401Until = 0;
    }

    const sharedRateLimitUntil = readSharedRefreshRateLimitUntil();
    refreshRateLimitedUntilAt = Math.max(refreshRateLimitedUntilAt, sharedRateLimitUntil);
    if (refreshRateLimitedUntilAt > nowMs()) {
      set({ isHydrated: true, isAuthenticated: !!snapshot.user || !!snapshot.token });
      return false;
    }

    if (
      lastRefreshFailureAt > 0 &&
      nowMs() - lastRefreshFailureAt < REFRESH_MIN_FAILURE_COOLDOWN_MS
    ) {
      set({
        isHydrated: true,
        isAuthenticated: !!snapshot.user || !!snapshot.token,
      });
      return false;
    }

    const tokenAtStart = snapshot.token;

    // Take a peer tab's fresh result if there is one, so this tab does not
    // rotate the shared refresh cookie a second time.
    const adoptPeerResult = (): boolean => {
      const peer = readSharedRefreshResult();
      if (!shouldAdoptPeerResult(peer, tokenAtStart, nowMs())) return false;
      const peerUser = normalizeAuthUser(peer.user);
      const current = get();
      if (current.user && current.user.id !== peer.userId) return false;
      writePersistedToken(peer.token);
      writeRefreshHint(true);
      set({
        user: peerUser ?? current.user,
        token: peer.token,
        isAuthenticated: true,
        isHydrated: true,
      });
      refreshBlockedAfter401 = false;
      refreshBlockedAfter401Until = 0;
      lastRefreshFailureAt = 0;
      return true;
    };

    const keepSessionAfterTransientFailure = (): false => {
      const current = get();
      set({
        isHydrated: true,
        isAuthenticated: !!current.user || !!current.token,
      });
      lastRefreshFailureAt = nowMs();
      return false;
    };

    const performRefresh = async (): Promise<boolean> => {
      if (adoptPeerResult()) return true;

      // Up to 3 attempts: a 409 (another tab rotated the cookie first) or a
      // lock-contention 429 is resolved by retrying with the new cookie.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const currentToken = get().token;
        const headers: Record<string, string> = {};
        if (currentToken) headers['Authorization'] = `Bearer ${currentToken}`;

        // Do not fall back to the current site origin for refresh.
        // In production split-domain deployments (aivis.biz + api.aivis.biz),
        // same-origin fallback can hit static hosting (/api/* => 405/HTML)
        // and create duplicate auth failures/noise loops.
        const response = await fetchWithTimeout(`${config.API_URL}/api/user/refresh`, {
          method: 'POST',
          headers,
          credentials: 'include',
        });

        if (response.ok) {
          const data = await response.json().catch(() => null);
          const nextUser = normalizeAuthUser(data?.user ?? data?.data?.user ?? null);
          const nextToken =
            normalizeAuthToken(data?.token ?? data?.data?.token ?? null) ?? currentToken;

          if (!data?.success || !nextUser) {
            // A 2xx without a usable user is a server fault, not a sign-out.
            return keepSessionAfterTransientFailure();
          }

          writePersistedToken(nextToken);
          set({
            user: nextUser,
            token: nextToken,
            isAuthenticated: true,
            isHydrated: true,
          });
          writeRefreshHint(true);
          refreshBlockedAfter401 = false;
          refreshBlockedAfter401Until = 0;
          clearRefreshRateLimit();
          lastRefreshFailureAt = 0;
          if (nextToken) {
            writeSharedRefreshResult({
              at: nowMs(),
              token: nextToken,
              userId: nextUser.id,
              user: nextUser,
            });
          }
          return true;
        }

        const body = (await response.json().catch(() => null)) as { code?: string } | null;
        const code = String(body?.code || '');

        if (response.status === 401) {
          writePersistedToken(null);
          writeRefreshHint(false);
          clearSharedRefreshResult();
          refreshBlockedAfter401 = true;
          refreshBlockedAfter401Until = nowMs() + REFRESH_401_BLOCK_MS;
          clearRefreshRateLimit();
          set({ user: null, token: null, isAuthenticated: false, isHydrated: true });
          lastRefreshFailureAt = nowMs();
          // Redirect to login so the user sees a clear "please sign in again"
          // state instead of a frozen dashboard with broken API calls.
          // Use window.location (not router) because the auth store
          // doesn't have access to the React Router context.
          // Guard against redirect loops: only redirect if we're not
          // already on the login page.
          if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
            const returnTo = encodeURIComponent(window.location.pathname + window.location.search);
            window.location.href = `/login?returnTo=${returnTo}`;
          }
          return false;
        }

        const isRace =
          (response.status === 409 && code === 'REFRESH_SUPERSEDED') ||
          (response.status === 429 && code === 'REFRESH_LOCKED');
        if (isRace && attempt < 2) {
          // Another tab rotated (or is rotating) the cookie. Its result is
          // usually already shared; otherwise retry with the new cookie.
          await delay(
            Math.min(2000, parseRetryAfterMs(response.headers.get('Retry-After'))) + attempt * 250
          );
          if (adoptPeerResult()) return true;
          continue;
        }

        if (response.status === 429 && !isRace) {
          setRefreshRateLimitedFor(parseRetryAfterMs(response.headers.get('Retry-After')));
        }
        return keepSessionAfterTransientFailure();
      }
      return keepSessionAfterTransientFailure();
    };

    refreshUserInFlight = (async () => {
      try {
        if (hasWebLocks()) {
          return await runWithWebLock(performRefresh);
        }

        // Fallback for browsers without the Web Locks API.
        let lockOwned = false;
        try {
          lockOwned = tryAcquireCrossTabRefreshLock();
          if (!lockOwned) {
            await waitForPeerRefreshCompletion();
            if (adoptPeerResult()) return true;
            lockOwned = tryAcquireCrossTabRefreshLock();
          }
          return await performRefresh();
        } finally {
          if (lockOwned) releaseCrossTabRefreshLock();
        }
      } catch {
        return keepSessionAfterTransientFailure();
      } finally {
        refreshUserInFlight = null;
      }
    })();

    return refreshUserInFlight;
  },

  hydrate: () => {
    clearLegacyAuthStorage();
    const savedToken = get().token ?? readPersistedToken();
    const hasRefreshHint = readRefreshHint();

    // Only perform refresh when we have a plausible auth signal.
    // This suppresses noisy refresh 401/403 traffic for clearly anonymous sessions.
    if (!savedToken && !hasRefreshHint) {
      set({
        isHydrated: true,
        user: null,
        token: null,
        isAuthenticated: false,
      });
      return;
    }

    // Always attempt a refresh so cookie-backed sessions survive new tabs,
    // browser restarts, and OAuth returns even when sessionStorage is empty.
    set({
      isHydrated: false,
      user: null,
      token: savedToken,
      isAuthenticated: !!savedToken,
    });
    void get().refreshUser();
  },

  getAuthHeader: (): Record<string, string> => {
    const authHeader = buildBearerHeader(get().token);
    return authHeader ? { Authorization: authHeader } : {};
  },
}));

export default useAuthStore;

export const selectUser = (s: AuthState) => s.user;
export const selectIsAuthed = (s: AuthState) => s.isAuthenticated;
export const selectLogout = (s: AuthState) => s.logout;

// When another tab refreshes the session, pick up its new access token here
// too, so this tab does not hit 401 and rotate the refresh cookie again.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key !== REFRESH_RESULT_KEY || !event.newValue) return;
    const peer = parseSharedRefreshResult(event.newValue);
    if (!peer) return;
    const current = useAuthStore.getState();
    if (!current.user || current.user.id !== peer.userId || current.token === peer.token) return;
    useAuthStore.setState({ token: peer.token, isAuthenticated: true });
  });
}
