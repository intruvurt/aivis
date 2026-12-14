/**
 * api/core.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Centralized fetch engine for AiVIS client → Railway backend.
 *
 * Hardening applied (per AiVIS production review):
 *  • AbortController with tier-based timeouts (dashboard 10s, scans 60s, crawl 120s)
 *  • X-Request-Id injected via crypto.randomUUID() on every request
 *  • Token resolved inside run() closure — not captured before potential async gaps
 *  • Duplicate X-Workspace-Id header delete removed (Headers are case-insensitive)
 *  • Error logging sanitized — never exposes response bodies to console in production
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { API_URL } from '../config.js';
// RequestInit is a global ambient DOM type (lib.dom.d.ts) — no import needed.
// Previous `import type { RequestInit } from 'express'` was wrong: Express has no
// such export, and the broken import caused ApiFetchOptions to lose its
// method/headers/body fields, cascading into ~65 TS2353 errors across the client.

// ── Tier-based timeout map (milliseconds) ─────────────────────────────────────
const TIER_TIMEOUT_MS: Record<string, number> = {
  GET: 10_000, // dashboard, health, listings
  HEAD: 5_000,
  POST: 60_000, // analyze, simulate, crawl start
  PUT: 30_000,
  DELETE: 20_000,
};

const CRAWL_JOB_TIMEOUT_MS = 120_000; // long-running job polling

function getTimeout(method: string, path: string): number {
  if (path.includes('/site-crawl/') && method === 'GET') return CRAWL_JOB_TIMEOUT_MS;
  return TIER_TIMEOUT_MS[method.toUpperCase()] ?? 30_000;
}

// ── Auth store ───────────────────────────────────────────────────────────────
interface AuthStore {
  token?: string | null;
  isAuthenticated: boolean;
  refreshUser: (opts?: { force?: boolean }) => Promise<boolean>;
}

let _AuthStore: () => AuthStore;
export function registerAuthStore(getStore: () => AuthStore) {
  _AuthStore = getStore;
}

function getAuthStore(): AuthStore {
  if (!_AuthStore)
    throw new Error('api/core: auth store not registered — call registerAuthStore first');
  return _AuthStore();
}

// ── Workspace store (optional) ───────────────────────────────────────────────
interface WorkspaceStore {
  setActiveWorkspaceId: (id: string | null) => void;
}

let _WorkspaceStore: () => WorkspaceStore;
export function registerWorkspaceStore(getStore: () => WorkspaceStore) {
  _WorkspaceStore = getStore;
}

function getWorkspaceStore(): WorkspaceStore {
  if (!_WorkspaceStore) throw new Error('api/core: workspace store not registered');
  return _WorkspaceStore();
}

// ── Shared backoff state (per anon-get path) ──────────────────────────────────
const _anonBackoff = new Map<string, number>();
const ANON_BACKOFF_MS = 30_000;

function buildAnonBackoffKey(path: string, method: string) {
  return `${method}:${path}`;
}

function shouldShortCircuitAnon(key: string): boolean {
  const lastDenied = _anonBackoff.get(key);
  if (!lastDenied) return false;
  return Date.now() - lastDenied < ANON_BACKOFF_MS;
}

function recordAnonDenied(key: string) {
  _anonBackoff.set(key, Date.now());
}

function clearAnonDenied(key: string) {
  _anonBackoff.delete(key);
}

// ── In-flight anon GET deduplication ────────────────────────────────────────
const anonInFlightGetByKey = new Map<string, Promise<unknown>>();

function buildAnonInFlightGetKey(path: string): string {
  return path;
}

// ── Refresh hint (cross-tab lock) ───────────────────────────────────────────
const _refreshHint = new Map<string, number>();
export function setRefreshHint(key: string, ts: number) {
  _refreshHint.set(key, ts);
}
export function hasRefreshHint(): boolean {
  const ts = _refreshHint.get('refresh');
  if (!ts) return false;
  return Date.now() - ts < 5_000;
}

// ── Workspace header helper ───────────────────────────────────────────────────
function getWorkspaceHeader(): Record<string, string> {
  try {
    const ws = getWorkspaceStore();
    const id = (ws as any).activeWorkspaceId ?? (ws as any).workspaceId ?? null;
    if (id) return { 'x-workspace-id': String(id) };
  } catch {
    // Workspace store may not be initialized on all pages
  }
  return {};
}

// ── Credentials helper ───────────────────────────────────────────────────────
function shouldIncludeCredentials(path: string, opts?: { includeCredentials?: boolean }): boolean {
  if (opts?.includeCredentials !== undefined) return opts.includeCredentials;
  return /^\/api\/auth/i.test(path);
}

// ── JSON helper ───────────────────────────────────────────────────────────────
function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { error: text?.slice(0, 500) };
  }
}

// ── Refresh (centralized in authStore so retry gating is consistent) ─────────
async function tryRefreshTokenOnce(): Promise<boolean> {
  try {
    const auth = getAuthStore();
    const hasAuthSignal = !!auth.token || hasRefreshHint();
    if (!hasAuthSignal) return false;
    return await auth.refreshUser({ force: true });
  } catch {
    return false;
  }
}

// ── Core fetch ────────────────────────────────────────────────────────────────
export interface ApiError extends Error {
  status?: number;
  code?: string;
}

/**
 * Shape of the JSON error payload returned by the AiVIS backend.
 * The server emits `{ code, error, message }` on most error paths; some legacy
 * routes return `{ errors: [...] }` arrays or plain strings. Callers should
 * treat every field as optional and fall back gracefully.
 */
export interface ApiErrorPayload {
  code?: string;
  error?: string;
  message?: string;
  errors?: unknown[];
  [key: string]: unknown;
}

export interface ApiFetchOptions extends RequestInit {
  /** Override the default credentials logic for this single call */
  includeCredentials?: boolean;
  /** Override timeout for this single call (ms) */
  timeoutMs?: number;
}

export async function apiFetch<T>(
  path: string,
  init: ApiFetchOptions = {},
  opts?: { includeCredentials?: boolean }
): Promise<T> {
  // Resolve token inside run() — close to the actual fetch, minimizing async gaps
  const method = String(init.method || 'GET').toUpperCase();
  const timeoutMs = init.timeoutMs ?? getTimeout(method, path);
  const anonBackoffKey = buildAnonBackoffKey(path, method);
  const anonInFlightGetKey = buildAnonInFlightGetKey(path);
  const wsHeaders = getWorkspaceHeader();
  const hadWorkspaceHeader = Object.keys(wsHeaders).length > 0;

  const isAnon = !getAuthStore().token && !getAuthStore().isAuthenticated;

  if (isAnon && method === 'GET') {
    const inFlight = anonInFlightGetByKey.get(anonInFlightGetKey) as Promise<T> | undefined;
    if (inFlight) return await inFlight;
  }

  const includeCredentials = shouldIncludeCredentials(path, opts);
  const credentialsMode: RequestCredentials = includeCredentials ? 'include' : 'omit';

  const run = (async (): Promise<T> => {
    if (isAnon && shouldShortCircuitAnon(anonBackoffKey)) {
      const err: ApiError = new Error('401_UNAUTHORIZED');
      err.status = 401;
      err.code = 'ANON_REQUEST_BACKOFF';
      throw err;
    }

    // Token retrieved here — after potential async wait, maximizing freshness
    const token = getAuthStore().token;
    const headers = new Headers((init.headers as Record<string, string>) || {});
    if (!headers.has('Content-Type') && init.body) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(wsHeaders)) {
      if (!headers.has(k)) headers.set(k, v);
    }

    // X-Request-Id for distributed tracing
    const requestId = crypto.randomUUID();
    headers.set('X-Request-Id', requestId);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    let res: Response;
    try {
      res = await fetch(`${API_URL}${path}`, {
        ...init,
        headers,
        credentials: credentialsMode,
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeout);
      if ((err as Error).name === 'AbortError') {
        const t = timeoutMs / 1000;
        const terr: ApiError = new Error(`Request timeout after ${t}s`);
        terr.status = 504;
        terr.code = 'REQUEST_TIMEOUT';
        throw terr;
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }

    const text = await res.text();
    const data = safeJson(text) as ApiErrorPayload | undefined;

    if (res.status === 401) {
      if (isAnon) recordAnonDenied(anonBackoffKey);
      // Log minimal info — never expose body content in production
      console.error('[client/api] API unauthorized', { path, status: res.status, requestId });
      const refreshed = await tryRefreshTokenOnce();
      if (refreshed) {
        const token2 = getAuthStore().token;
        const headers2 = new Headers((init.headers as Record<string, string>) || {});
        if (!headers2.has('Content-Type') && init.body)
          headers2.set('Content-Type', 'application/json');
        if (token2) headers2.set('Authorization', `Bearer ${token2}`);
        for (const [k, v] of Object.entries(wsHeaders)) {
          if (!headers2.has(k)) headers2.set(k, v);
        }
        headers2.set('X-Request-Id', crypto.randomUUID());

        const controller2 = new AbortController();
        const timeout2 = setTimeout(() => controller2.abort(), timeoutMs);

        let res2: Response;
        try {
          res2 = await fetch(`${API_URL}${path}`, {
            ...init,
            headers: headers2,
            credentials: credentialsMode,
            signal: controller2.signal,
          });
        } catch (err2) {
          clearTimeout(timeout2);
          if ((err2 as Error).name === 'AbortError') {
            const terr: ApiError = new Error(`Request timeout after ${timeoutMs / 1000} s`);
            terr.status = 504;
            terr.code = 'REQUEST_TIMEOUT';
            throw terr;
          }
          throw err2;
        } finally {
          clearTimeout(timeout2);
        }

        const text2 = await res2.text();
        const data2 = safeJson(text2) as ApiErrorPayload | undefined;

        if (res2.status === 401) {
          console.error('[client/api] API retry unauthorized', {
            path,
            status: res2.status,
            requestId,
          });
          const err3: ApiError = new Error('401_UNAUTHORIZED');
          err3.status = 401;
          err3.code = data2?.code;
          throw err3;
        }
        if (!res2.ok) {
          console.error('[client/api] API retry failed', { path, status: res2.status, requestId });
          const err3: ApiError = new Error(
            data2?.error || data2?.message || `Request failed(${res2.status})`
          );
          err3.status = res2.status;
          err3.code = data2?.code;
          throw err3;
        }
        return data2 as T;
      }
      const err: ApiError = new Error('401_UNAUTHORIZED');
      err.status = 401;
      err.code = data?.code;
      throw err;
    }

    if (!res.ok) {
      if (isAnon && (res.status === 401 || res.status === 403)) {
        recordAnonDenied(anonBackoffKey);
      }
      let errorPayload = data;
      if (res.status === 403 && hadWorkspaceHeader) {
        const code = String(data?.code || '').toUpperCase();
        if (code === 'WORKSPACE_ACCESS_DENIED') {
          try {
            getWorkspaceStore().setActiveWorkspaceId(null);
          } catch {
            // Continue with original failure if workspace store update fails
          }
          const retryHeaders = new Headers((init.headers as Record<string, string>) || {});
          if (!retryHeaders.has('Content-Type') && init.body)
            retryHeaders.set('Content-Type', 'application/json');
          const retryToken = getAuthStore().token;
          if (retryToken) retryHeaders.set('Authorization', `Bearer ${retryToken} `);
          // Headers are case-insensitive in Fetch API — single delete covers all casings
          retryHeaders.delete('x-workspace-id');
          retryHeaders.set('X-Request-Id', crypto.randomUUID());

          const controller3 = new AbortController();
          const timeout3 = setTimeout(() => controller3.abort(), timeoutMs);

          let res3: Response;
          try {
            res3 = await fetch(`${API_URL}${path} `, {
              ...init,
              headers: retryHeaders,
              credentials: credentialsMode,
              signal: controller3.signal,
            });
          } catch (err3) {
            clearTimeout(timeout3);
            if ((err3 as Error).name === 'AbortError') {
              const terr: ApiError = new Error(`Request timeout after ${timeoutMs / 1000} s`);
              terr.status = 504;
              terr.code = 'REQUEST_TIMEOUT';
              throw terr;
            }
            throw err3;
          } finally {
            clearTimeout(timeout3);
          }

          if (res3.ok) {
            const retryText = await res3.text();
            const retryData = safeJson(retryText);
            return retryData as T;
          }
          const retryText = await res3.text();
          errorPayload = safeJson(retryText) as ApiErrorPayload | undefined;
        }
      }
      // Log minimal info only — never expose body in production
      console.error('[client/api] API request failed', {
        path,
        status: res.status,
        code: errorPayload?.code,
        requestId,
      });
      const err: ApiError = new Error(
        errorPayload?.error || errorPayload?.message || `Request failed(${res.status})`
      );
      err.status = res.status;
      err.code = errorPayload?.code;
      throw err;
    }

    if (isAnon) clearAnonDenied(anonBackoffKey);
    return data as T;
  })();

  if (isAnon && method === 'GET') {
    anonInFlightGetByKey.set(anonInFlightGetKey, run as Promise<unknown>);
    try {
      return await run;
    } finally {
      anonInFlightGetByKey.delete(anonInFlightGetKey);
    }
  }

  return await run;
}

export default apiFetch;
