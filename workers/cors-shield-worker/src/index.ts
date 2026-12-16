/**
 * cors-shield-worker
 *
 * Cloudflare reverse-proxy for api.aivis.biz → Railway backend.
 *
 * Purpose: Railway's load balancer drops Access-Control-Allow-Origin headers
 * from 5xx responses during deploy windows (cold-start, rolling restart).
 * This worker ensures every response, including upstream errors, carries the
 * correct CORS headers so the browser never blocks on a CORS policy failure
 * while Railway is spinning up a new instance.
 *
 * Route: api.aivis.biz/* → this worker → RAILWAY_BACKEND_URL (secret)
 */

export interface Env {
  /** Full Railway backend origin, e.g. https://aivis.up.railway.app */
  RAILWAY_BACKEND_URL: string;
  /**
   * Upstream timeout in ms (default 120000). The API itself allows up to 300 s
   * (server.requestTimeout) and BIX chat can take ~40 s, so a short cap here
   * turns slow-but-healthy responses into gateway 504s.
   */
  UPSTREAM_TIMEOUT_MS?: string;
  /**
   * Comma-separated extra allowed origins beyond the hardcoded aivis.biz set.
   * Mirrors server EXTRA_CORS_ORIGINS env var.
   */
  EXTRA_CORS_ORIGINS?: string;
  /**
   * Cloudflare Pages preview prefix (default: "aivis-").
   * Set ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS=false to disable.
   */
  CLOUDFLARE_PAGES_PREVIEW_PREFIX?: string;
  ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS?: string;
  /**
   * Toggle local dev origins (http://localhost:5173, http://localhost:3000).
   * Must be explicitly "true" to trust them. Defaults to "false".
   */
  ALLOW_LOCAL_DEV_ORIGINS?: string;
}

// ---------------------------------------------------------------------------
// Origin trust helpers
// ---------------------------------------------------------------------------

const HARDCODED_TRUSTED = new Set([
  'https://aivis.biz',
  'https://www.aivis.biz',
  'https://api.aivis.biz',
]);

/**
 * Localhost origins — only trusted when ALLOW_LOCAL_DEV_ORIGINS env var is "true".
 * This prevents production deployments from accidentally trusting local dev servers.
 */
const LOCAL_DEV_ORIGINS = new Set([
  'http://localhost:5173',
  'http://localhost:3000',
]);

function sanitizeOriginInput(raw: string): string {
  return String(raw || '').trim().replace(/^['"]+|['"]+$/g, '');
}

function normalizeOrigin(raw: string): string {
  const s = sanitizeOriginInput(raw).replace(/\/+$/, '');
  try {
    return new URL(s).origin.toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

function readEnvOrigins(rawEnvValue: string | undefined): string[] {
  return String(rawEnvValue || '')
    .split(',')
    .map((value) => sanitizeOriginInput(value))
    .filter(Boolean);
}

function getAllowedOriginsNormalized(env: Env): string[] {
  return [
    ...new Set([
      ...Array.from(HARDCODED_TRUSTED),
      ...readEnvOrigins(env.EXTRA_CORS_ORIGINS).map((value) => normalizeOrigin(value)).filter(Boolean),
    ]),
  ];
}

function buildCorsStartupDiagnostics(env: Env) {
  const envOriginsSanitized = readEnvOrigins(env.EXTRA_CORS_ORIGINS);
  const envOriginsNormalized = [...new Set(envOriginsSanitized.map((value) => normalizeOrigin(value)).filter(Boolean))];
  const allowedOriginsNormalized = getAllowedOriginsNormalized(env);
  const rawTrailingSlashEntries = envOriginsSanitized.filter((origin) => /\/$/.test(origin));
  const normalizedTrailingSlashEntries = allowedOriginsNormalized.filter((origin) => /\/$/.test(origin));

  return {
    frontend_url_env_raw: null,
    extra_cors_origins_env_raw: String(env.EXTRA_CORS_ORIGINS || ''),
    env_origins_sanitized: envOriginsSanitized,
    env_origins_normalized: envOriginsNormalized,
    allowed_origins_normalized: allowedOriginsNormalized,
    raw_has_trailing_slash: rawTrailingSlashEntries.length > 0,
    raw_trailing_slash_entries: rawTrailingSlashEntries,
    normalized_has_trailing_slash: normalizedTrailingSlashEntries.length > 0,
    normalized_trailing_slash_entries: normalizedTrailingSlashEntries,
  };
}

let corsStartupDiagnosticsLogged = false;

function isTrustedOrigin(origin: string, env: Env): boolean {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;

  const allowedOriginsNormalized = getAllowedOriginsNormalized(env);

  // Hardcoded set
  if (HARDCODED_TRUSTED.has(normalized)) return true;

  // Any *.aivis.biz subdomain
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    if (host === 'aivis.biz' || host.endsWith('.aivis.biz')) return true;
  } catch {
    // fall through
  }

  // Cloudflare Pages previews
  const allowPreviews =
    String(env.ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS ?? 'true').trim().toLowerCase() !== 'false';
  const prefix = (env.CLOUDFLARE_PAGES_PREVIEW_PREFIX ?? 'aivis-').trim().toLowerCase();
  if (allowPreviews && prefix) {
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol === 'https:' && host.endsWith('.pages.dev') && host.startsWith(prefix)) {
        return true;
      }
    } catch {
      // fall through
    }
  }

  // Extra origins from env
  if (allowedOriginsNormalized.includes(normalized)) return true;

  // Local dev origins — only trusted when explicitly enabled in env
  const allowLocalDev =
    String(env.ALLOW_LOCAL_DEV_ORIGINS ?? 'false').trim().toLowerCase() !== 'false';
  if (allowLocalDev && LOCAL_DEV_ORIGINS.has(normalized)) return true;

  return false;
}

// ---------------------------------------------------------------------------
// CORS header helpers
// ---------------------------------------------------------------------------

const ALLOW_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOW_HEADERS =
  'Content-Type, Authorization, X-Admin-Key, X-CSRF-Token, X-Requested-With, X-Request-Id, X-Client-Version, X-Environment, X-Workspace-Id, Cache-Control, Pragma';
const MAX_AGE = '86400';
const EXPOSE_HEADERS = 'X-Request-Id, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset';

/**
 * Returns the CORS response headers to inject.
 * Returns null if the origin is not trusted (no headers injected).
 */
function buildCorsHeaders(origin: string | null, env: Env): Headers | null {
  if (!origin) return null;
  if (!isTrustedOrigin(origin, env)) return null;

  const h = new Headers();
  h.set('Access-Control-Allow-Origin', origin);
  h.set('Access-Control-Allow-Credentials', 'true');
  h.set('Access-Control-Allow-Methods', ALLOW_METHODS);
  h.set('Access-Control-Allow-Headers', ALLOW_HEADERS);
  h.set('Access-Control-Expose-Headers', EXPOSE_HEADERS);
  h.set('Access-Control-Max-Age', MAX_AGE);
  h.set('Vary', 'Origin');
  return h;
}

/**
 * Merge corsHeaders onto an existing response, preserving all other headers.
 * If corsHeaders is null (untrusted origin), return the response unmodified.
 */
function injectCors(response: Response, corsHeaders: Headers | null): Response {
  if (!corsHeaders) return response;

  // Rebuild the response with merged headers
  const merged = new Headers(response.headers);
  for (const [key, value] of corsHeaders.entries()) {
    merged.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: merged,
  });
}

// ---------------------------------------------------------------------------
// Worker entry point
// ---------------------------------------------------------------------------

const DEFAULT_UPSTREAM_TIMEOUT_MS = 120_000;

function resolveUpstreamTimeoutMs(env: Pick<Env, 'UPSTREAM_TIMEOUT_MS'>): number {
  const parsed = Number.parseInt(String(env.UPSTREAM_TIMEOUT_MS ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 5_000) return DEFAULT_UPSTREAM_TIMEOUT_MS;
  return Math.min(parsed, 300_000);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!corsStartupDiagnosticsLogged) {
      const diagnostics = buildCorsStartupDiagnostics(env);
      console.log('[CORS] Startup diagnostics:', JSON.stringify(diagnostics));
      if (diagnostics.raw_has_trailing_slash) {
        console.warn(
          '[CORS] Startup warning: env origin inputs contain trailing slash entries; normalization will trim them at runtime:',
          diagnostics.raw_trailing_slash_entries,
        );
      }
      if (diagnostics.normalized_has_trailing_slash) {
        console.warn(
          '[CORS] Startup warning: normalized allowlist still contains trailing slash entries after normalization; inspect origin builder for runtime drift:',
          diagnostics.normalized_trailing_slash_entries,
        );
      }
      corsStartupDiagnosticsLogged = true;
    }

    const origin = request.headers.get('Origin');
    const corsHeaders = buildCorsHeaders(origin, env);

    if (origin && !corsHeaders) {
      const normalizedOrigin = normalizeOrigin(origin);
      console.warn(
        `[CORS] ✗ Rejected origin: ${origin} (normalized: ${normalizedOrigin}). Allowed: ${getAllowedOriginsNormalized(env).join(', ')}`,
      );
    }

    // Handle OPTIONS preflight immediately, no need to hit Railway
    if (request.method === 'OPTIONS') {
      if (!corsHeaders) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Resolve backend URL — normalize and validate
    let backendBase = (env.RAILWAY_BACKEND_URL ?? '').trim().replace(/\/+$/, '');
    // Auto-fix missing scheme (common misconfiguration)
    if (backendBase && !backendBase.startsWith('http://') && !backendBase.startsWith('https://')) {
      backendBase = `https://${backendBase}`;
    }
    if (!backendBase) {
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set('Content-Type', 'application/json');
      return new Response(
        JSON.stringify({ error: 'Gateway misconfigured: RAILWAY_BACKEND_URL not set' }),
        { status: 502, headers: errHeaders },
      );
    }

    // Validate the resolved backend URL before constructing the proxy request
    try {
      new URL(backendBase);
    } catch {
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set('Content-Type', 'application/json');
      return new Response(
        JSON.stringify({ error: 'Gateway misconfigured: RAILWAY_BACKEND_URL is not a valid URL', value: backendBase }),
        { status: 502, headers: errHeaders },
      );
    }

    // Rewrite URL to backend
    const url = new URL(request.url);
    const backendUrl = `${backendBase}${url.pathname}${url.search}`;

    // Forward request, stripping the incoming Host so Railway uses its own
    let proxyRequest: Request;
    try {
      proxyRequest = new Request(backendUrl, {
        method: request.method,
        headers: (() => {
          const h = new Headers(request.headers);
          h.delete('host');
          h.set('X-Forwarded-Host', url.hostname);
          h.set('X-Forwarded-Proto', url.protocol.replace(':', ''));
          h.set(
            'X-Real-IP',
            request.headers.get('CF-Connecting-IP') ?? '',
          );
          return h;
        })(),
        body: ['GET', 'HEAD'].includes(request.method) ? null : request.body,
        redirect: 'manual',
        // Never serve the API from Cloudflare's cache. On 16 Dec 2026
        // api.aivis.biz/api/health returned one stored response (cf-cache-status
        // HIT, age 65+ min, an old commit) while the origin was already on a
        // newer build. Responses here are per-user or live status; a cached
        // copy is wrong at best and another user's data at worst. A negative
        // TTL for every status overrides any zone Cache Rule for this
        // subrequest (GET/HEAD; other methods are never cached).
        cf: { cacheTtlByStatus: { '100-599': -1 } },
      });
    } catch (err) {
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set('Content-Type', 'application/json');
      return new Response(
        JSON.stringify({
          error: 'Gateway: failed to construct proxy request',
          detail: err instanceof Error ? err.message : String(err),
          backendUrl,
        }),
        { status: 502, headers: errHeaders },
      );
    }

    // Timeout: prevent Worker from hanging indefinitely when Railway is unresponsive.
    const upstreamTimeoutMs = resolveUpstreamTimeoutMs(env);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), upstreamTimeoutMs);

    let upstream: Response;
    try {
      upstream = await fetch(proxyRequest, { signal: controller.signal });
    } catch (err: unknown) {
      clearTimeout(timeout);
      // Distinguish abort (timeout) from other network errors
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set('Content-Type', 'application/json');
      return new Response(
        JSON.stringify({
          error: isTimeout
            ? `API gateway: upstream timed out after ${Math.round(upstreamTimeoutMs / 1000)} seconds`
            : 'API gateway: upstream unreachable',
          detail: err instanceof Error ? err.message : String(err),
        }),
        { status: isTimeout ? 504 : 503, headers: errHeaders },
      );
    }
    clearTimeout(timeout);

    // Always inject CORS headers, this is the core purpose of this worker.
    // On 5xx responses during Railway deploy windows, the upstream response
    // will not carry CORS headers, which would cause the browser to block the
    // error response entirely. By injecting here we ensure the client sees the
    // actual status code rather than a CORS policy failure.
    return injectCors(upstream, corsHeaders);
  },
} satisfies ExportedHandler<Env>;
