import { useAuthStore } from '../stores/authStore';
import { API_URL } from '../config';
import { buildBearerHeader } from './authToken';
import { getWorkspaceHeader, useWorkspaceStore } from '../stores/workspaceStore';

const DEFAULT_TIMEOUT_MS = 60_000;
const OUTAGE_BASE_BACKOFF_MS = 5_000;
const OUTAGE_MAX_BACKOFF_MS = 120_000;
const ANON_BACKOFF_BASE_MS = 3_000;
const ANON_BACKOFF_MAX_MS = 60_000;
const AUTH_REFRESH_HINT_KEY = 'aivis_auth_refresh_hint';

type OutageState = {
  failures: number;
  blockedUntilMs: number;
};

const outageByOrigin = new Map<string, OutageState>();
const sameOriginFallbackByOrigin = new Map<string, OutageState>();
const anonBackoffByKey = new Map<string, OutageState>();
const anonInFlightGetByKey = new Map<string, Promise<Response>>();

interface ApiFetchOptions extends RequestInit {
  retries?: number;
  timeoutMs?: number;
}

function toRequestMethod(init?: RequestInit): string {
  return String(init?.method || 'GET').toUpperCase();
}

function isIdempotentMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
}

function resolveOrigin(input: RequestInfo): string | null {
  if (typeof input !== 'string') return null;
  try {
    const url = new URL(input, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return url.origin;
  } catch {
    return null;
  }
}

function shouldShortCircuit(origin: string, method: string): boolean {
  if (!isIdempotentMethod(method)) return false;
  const state = outageByOrigin.get(origin);
  if (!state) return false;
  return state.blockedUntilMs > new Date().getTime();
}

function recordTransientFailure(origin: string): void {
  const now = new Date().getTime();
  const prev = outageByOrigin.get(origin) || { failures: 0, blockedUntilMs: 0 };
  const failures = Math.min(prev.failures + 1, 8);
  const delayMs = Math.min(OUTAGE_BASE_BACKOFF_MS * Math.pow(2, failures - 1), OUTAGE_MAX_BACKOFF_MS);
  outageByOrigin.set(origin, {
    failures,
    blockedUntilMs: now + delayMs,
  });
}

function clearTransientFailure(origin: string): void {
  outageByOrigin.delete(origin);
  sameOriginFallbackByOrigin.delete(origin);
}

function shouldPreferSameOriginFallback(origin: string, method: string): boolean {
  if (!isIdempotentMethod(method)) return false;
  const state = sameOriginFallbackByOrigin.get(origin);
  if (!state) return false;
  return state.blockedUntilMs > Date.now();
}

function recordSameOriginFallback(origin: string): void {
  const now = Date.now();
  const prev = sameOriginFallbackByOrigin.get(origin) || { failures: 0, blockedUntilMs: 0 };
  const failures = Math.min(prev.failures + 1, 8);
  const delayMs = Math.min(OUTAGE_BASE_BACKOFF_MS * Math.pow(2, failures - 1), OUTAGE_MAX_BACKOFF_MS);
  sameOriginFallbackByOrigin.set(origin, {
    failures,
    blockedUntilMs: now + delayMs,
  });
}

function isTransientGatewayStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504 || status === 522 || status === 524;
}

function isAnonymousSession(token: string | null | undefined, isAuthenticated: boolean): boolean {
  return !token && !isAuthenticated;
}

function hasLocalRefreshSignal(token: string | null | undefined): boolean {
  if (token) return true;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTH_REFRESH_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function resolvePathname(input: RequestInfo): string {
  if (typeof input !== 'string') return '';
  try {
    const url = new URL(input, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return url.pathname || '';
  } catch {
    return '';
  }
}

function buildAnonBackoffKey(input: RequestInfo, method: string): string {
  return `${method}:${resolvePathname(input)}`;
}

function buildAnonInFlightGetKey(input: RequestInfo): string {
  if (typeof input !== 'string') return 'GET:';
  try {
    const url = new URL(input, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return `GET:${url.pathname}${url.search}`;
  } catch {
    return `GET:${input}`;
  }
}

function shouldShortCircuitAnon(key: string): boolean {
  const state = anonBackoffByKey.get(key);
  if (!state) return false;
  return state.blockedUntilMs > Date.now();
}

function recordAnonDenied(key: string): void {
  const now = Date.now();
  const prev = anonBackoffByKey.get(key) || { failures: 0, blockedUntilMs: 0 };
  const failures = Math.min(prev.failures + 1, 8);
  const delayMs = Math.min(ANON_BACKOFF_BASE_MS * Math.pow(2, failures - 1), ANON_BACKOFF_MAX_MS);
  anonBackoffByKey.set(key, {
    failures,
    blockedUntilMs: now + delayMs,
  });
}

function clearAnonDenied(key: string): void {
  anonBackoffByKey.delete(key);
}

function clearAuthStateAfterDenied(): void {
  try {
    const state = useAuthStore.getState();
    state.setToken(null);
    state.setUser(null);
  } catch {
    // Keep response handling deterministic if the auth store is unavailable.
  }
}

function buildAnonBackoffResponse(key: string): Response {
  const state = anonBackoffByKey.get(key);
  const retryAfterMs = Math.max(0, (state?.blockedUntilMs || 0) - Date.now());
  const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
  return new Response(
    JSON.stringify({
      success: false,
      error: 'Authentication required',
      code: 'ANON_REQUEST_BACKOFF',
      retryAfterSeconds,
    }),
    {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(Math.max(1, retryAfterSeconds || 1)),
      },
    },
  );
}

function buildOutageResponse(origin: string): Response {
  const state = outageByOrigin.get(origin);
  const retryAfterMs = Math.max(0, (state?.blockedUntilMs || 0) - new Date().getTime());
  const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
  return new Response(
    JSON.stringify({
      success: false,
      error: 'API temporarily unavailable',
      code: 'API_TRANSIENT_OUTAGE',
      retryAfterSeconds,
    }),
    {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(Math.max(1, retryAfterSeconds || 1)),
      },
    },
  );
}

function resolveSameOriginFallback(input: RequestInfo): string | null {
  if (typeof window === 'undefined' || typeof input !== 'string') return null;
  if (!/^https?:\/\//i.test(input)) return null;

  try {
    const target = new URL(input);
    const configured = new URL(API_URL);
    if (target.origin !== configured.origin) return null;
    const localOrigin = window.location.origin.replace(/\/$/, '');
    if (target.origin === localOrigin) return null;
    return `${localOrigin}${target.pathname}${target.search}${target.hash}`;
  } catch {
    return null;
  }
}

export async function apiFetch(input: RequestInfo, init: ApiFetchOptions = {}) {
  // Resolve relative paths (e.g. "/api/audits/share-link") against the configured
  // API_URL so requests reach the backend in production where the frontend and API
  // are on different origins.
  if (typeof input === 'string' && input.startsWith('/') && API_URL) {
    const base = API_URL.replace(/\/+$/, '');
    input = `${base}${input}`;
  }

  const state = useAuthStore.getState();
  const token = state.token;
  const setToken = state.setToken;
  const refreshUser = state.refreshUser;
  const isAnon = isAnonymousSession(token, state.isAuthenticated);

  const headers = new Headers(init.headers || {});
  const authHeader = buildBearerHeader(token);
  if (authHeader) {
    headers.set('Authorization', authHeader);
  } else if (token && typeof setToken === 'function') {
    setToken(null);
  }

  // Inject workspace header so server-side workspaceRequired resolves correctly
  const wsHeaders = getWorkspaceHeader();
  const hadWorkspaceHeader = Object.keys(wsHeaders).length > 0;
  for (const [k, v] of Object.entries(wsHeaders)) {
    if (!headers.has(k)) headers.set(k, v);
  }

  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const method = toRequestMethod(init);
  const targetOrigin = resolveOrigin(input);
  const anonBackoffKey = buildAnonBackoffKey(input, method);
  const anonInFlightGetKey = buildAnonInFlightGetKey(input);

  if (isAnon && method === 'GET') {
    const inFlight = anonInFlightGetByKey.get(anonInFlightGetKey);
    if (inFlight) {
      const shared = await inFlight;
      return shared.clone();
    }
  }

  const run = (async (): Promise<Response> => {
    if (targetOrigin && shouldShortCircuit(targetOrigin, method)) {
      return buildOutageResponse(targetOrigin);
    }

    if (isAnon && shouldShortCircuitAnon(anonBackoffKey)) {
      return buildAnonBackoffResponse(anonBackoffKey);
    }

    const controller = new AbortController();
    const credentials = init.credentials ?? 'include';
    // Merge caller's signal with our timeout
    if (init.signal) {
      init.signal.addEventListener('abort', () => controller.abort(init.signal!.reason));
    }
    const timer = setTimeout(() => controller.abort('Request timeout'), timeoutMs);

    try {
      let requestInput = input;
      let response: Response;
      const fallback = resolveSameOriginFallback(input);
      const preferSameOrigin = targetOrigin && fallback ? shouldPreferSameOriginFallback(targetOrigin, method) : false;
      if (preferSameOrigin && fallback) {
        requestInput = fallback;
      }
      try {
        response = await fetch(requestInput, { ...init, headers, credentials, signal: controller.signal });
      } catch (error) {
        if (!fallback) {
          if (targetOrigin) recordTransientFailure(targetOrigin);
          throw error;
        }
        if (!preferSameOrigin) {
          console.warn('[apiFetch] Primary API host unreachable, retrying same-origin', { from: String(input), to: fallback });
        }
        requestInput = fallback;
        if (targetOrigin) {
          recordSameOriginFallback(targetOrigin);
        }
        try {
          response = await fetch(requestInput, { ...init, headers, credentials, signal: controller.signal });
        } catch (fallbackError) {
          if (targetOrigin) recordTransientFailure(targetOrigin);
          throw fallbackError;
        }
        // If the fallback returns HTML (e.g. the React SPA index.html) or a 405/404
        // (static host can't route the request), the API is unreachable.
        // Throw immediately so callers get a clear network error instead of a JSON parse failure.
        const ct = response.headers.get('content-type') || '';
        if (ct.includes('text/html') || response.status === 405 || response.status === 404) {
          const err = new Error('Could not reach the API server. Check your connection and try again.') as any;
          err.status = 503;
          err.code = 'API_UNREACHABLE';
          if (targetOrigin) recordTransientFailure(targetOrigin);
          throw err;
        }
      }

      if (targetOrigin) {
        if (response.ok) {
          clearTransientFailure(targetOrigin);
          sameOriginFallbackByOrigin.delete(targetOrigin);
        } else if (isTransientGatewayStatus(response.status) && isIdempotentMethod(method)) {
          recordTransientFailure(targetOrigin);
        }
      }

      if (isAnon) {
        if (response.status === 401 || response.status === 403) {
          recordAnonDenied(anonBackoffKey);
        } else if (response.ok) {
          clearAnonDenied(anonBackoffKey);
        }
      }

      // If the token expired, try refreshing once and retry. When refresh fails,
      // clear the local auth state so background feature pollers stop producing repeated
      // protected-endpoint 401s with stale credentials.
      if (response.status === 401 && hasLocalRefreshSignal(token)) {
        let refreshed = false;
        if (typeof refreshUser === 'function') {
          refreshed = await refreshUser({ force: true });
          if (refreshed) {
            const newToken = useAuthStore.getState().token;
            const nextAuthHeader = buildBearerHeader(newToken);
            if (nextAuthHeader) {
              headers.set('Authorization', nextAuthHeader);
            }
            response = await fetch(requestInput, { ...init, headers, credentials, signal: controller.signal });
          }
        }

        if (!refreshed && response.status === 401) {
          clearAuthStateAfterDenied();
        }
      }

      // Recover once from stale workspace context cached in the browser.
      if (response.status === 403 && hadWorkspaceHeader) {
        let code = '';
        try {
          const body = await response.clone().json();
          code = String((body as any)?.code || '').toUpperCase();
        } catch {
          code = '';
        }

        if (code === 'WORKSPACE_ACCESS_DENIED') {
          try {
            useWorkspaceStore.getState().setActiveWorkspaceId(null);
          } catch {
            // Keep request failure behavior deterministic if store update fails.
          }

          const retryHeaders = new Headers(init.headers || {});
          const retryAuth = buildBearerHeader(useAuthStore.getState().token);
          if (retryAuth) retryHeaders.set('Authorization', retryAuth);
          retryHeaders.delete('X-Workspace-Id');
          retryHeaders.delete('x-workspace-id');

          response = await fetch(requestInput, {
            ...init,
            headers: retryHeaders,
            credentials,
            signal: controller.signal,
          });

          if (targetOrigin) {
            if (response.ok) clearTransientFailure(targetOrigin);
            else if (isTransientGatewayStatus(response.status) && isIdempotentMethod(method)) {
              recordTransientFailure(targetOrigin);
            }
          }

          if (isAnon) {
            if (response.status === 401 || response.status === 403) {
              recordAnonDenied(anonBackoffKey);
            } else if (response.ok) {
              clearAnonDenied(anonBackoffKey);
            }
          }
        }
      }

      return response;
    } finally {
      clearTimeout(timer);
    }
  })();

  if (isAnon && method === 'GET') {
    anonInFlightGetByKey.set(anonInFlightGetKey, run);
    try {
      const shared = await run;
      return shared.clone();
    } finally {
      anonInFlightGetByKey.delete(anonInFlightGetKey);
    }
  }

  return await run;
}

export default apiFetch;
