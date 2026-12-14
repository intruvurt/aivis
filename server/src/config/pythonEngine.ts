export type PythonEngineConfig = {
  baseUrl: string;
  internalKey: string;
  healthCheckIntervalMs: number;
  requestTimeoutMs: number;
};

const DEFAULT_BASE_URL = 'http://127.0.0.1:3002';

/**
 * Returns true if running in production (including Railway).
 */
function isProduction(): boolean {
  return process.env.NODE_ENV === 'production' || !!process.env.RAILWAY_ENVIRONMENT;
}

// Emit a startup warning if falling back to localhost in production environments.
// On Railway, PYTHON_SERVICE_URL must be set to the internal service hostname.
if (!process.env.PYTHON_SERVICE_URL && isProduction()) {
  console.warn(
    '[PythonEngine] PYTHON_SERVICE_URL is not set. ' +
    'Falling back to 127.0.0.1:3002 — this will fail on Railway. ' +
    'Set PYTHON_SERVICE_URL to the internal service URL ' +
    '(e.g. http://python.railway.internal:3002). ' +
    'Graph ingestion and BRAG validation will degrade until this is corrected.',
  );
}

function normalizeUrl(url: string): string {
  const raw = String(url || '').trim().replace(/\/+$/, '');
  if (!raw) return '';

  // Railway internal hostnames are often configured without a scheme.
  // Normalize to an absolute HTTP URL so downstream fetch calls never fail
  // with "Only absolute URLs are supported".
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return `http:${raw}`;
  return `http://${raw}`;
}

function pushCandidate(target: string[], candidate: string): void {
  const normalized = normalizeUrl(candidate);
  if (!normalized) return;
  if (!target.includes(normalized)) target.push(normalized);
}

function tryParseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Railway private networking has no default port: http://svc.railway.internal
 * resolves but nothing listens on :80. The Python service listens on 3002
 * (PYTHON_SERVICE_PORT to override), so add it when the URL names none.
 */
export function withRailwayInternalPort(url: string): string {
  const parsed = tryParseUrl(url);
  if (!parsed || parsed.port || !parsed.hostname.endsWith('.railway.internal')) return url;
  parsed.port = String(process.env.PYTHON_SERVICE_PORT || '3002');
  return normalizeUrl(parsed.toString());
}

export function getPythonEngineConfig(overrides?: Partial<PythonEngineConfig>): PythonEngineConfig {
  const baseUrl = withRailwayInternalPort(normalizeUrl(
    String(overrides?.baseUrl || process.env.PYTHON_SERVICE_URL || DEFAULT_BASE_URL),
  ));

  return {
    baseUrl,
    internalKey: String(overrides?.internalKey || process.env.PYTHON_INTERNAL_KEY || '').trim(),
    healthCheckIntervalMs: Number(overrides?.healthCheckIntervalMs || process.env.PYTHON_HEALTH_CHECK_INTERVAL_MS || 60_000),
    requestTimeoutMs: Number(overrides?.requestTimeoutMs || process.env.PYTHON_REQUEST_TIMEOUT_MS || 15_000),
  };
}

export function buildPythonEndpoint(pathname: string, config?: PythonEngineConfig): string {
  const cfg = config || getPythonEngineConfig();
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${cfg.baseUrl}${path}`;
}

/**
 * Build fallback candidates for Python service URL resolution.
 * Helps recover from common misconfigurations.
 */
export function getPythonBaseUrlCandidates(overrides?: Partial<PythonEngineConfig>): string[] {
  const cfg = getPythonEngineConfig(overrides);
  const candidates: string[] = [];

  // Primary configured URL
  pushCandidate(candidates, cfg.baseUrl);

  // Try to recover from common misconfigurations (e.g. /api/python)
  const parsedBase = tryParseUrl(cfg.baseUrl);
  if (parsedBase) {
    const origin = parsedBase.origin;
    const path = parsedBase.pathname.replace(/\/+$/, '');

    if (path.endsWith('/api/python')) {
      pushCandidate(candidates, origin);
      pushCandidate(candidates, `${origin}/python`);
    }
  }

  // Explicit fallback from environment (useful in production)
  pushCandidate(candidates, String(process.env.PYTHON_SERVICE_FALLBACK_URL || ''));

  // Only add localhost fallbacks in development
  if (!isProduction()) {
    pushCandidate(candidates, 'http://127.0.0.1:3002');
    pushCandidate(candidates, 'http://localhost:3002');
  }

  return candidates;
}