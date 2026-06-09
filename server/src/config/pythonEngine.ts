export type PythonEngineConfig = {
  baseUrl: string;
  internalKey: string;
  healthCheckIntervalMs: number;
  requestTimeoutMs: number;
};

const DEFAULT_BASE_URL = 'http://127.0.0.1:3002';

// Emit a single startup warning if we fall back to loopback in production.
// On Railway, PYTHON_SERVICE_URL must point to the internal service hostname
// (e.g. http://python.railway.internal:3002) — loopback will always fail.
if (
  !process.env.PYTHON_SERVICE_URL &&
  (process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT)
) {
  console.warn(
    '[PythonEngine] PYTHON_SERVICE_URL is not set. Falling back to 127.0.0.1:3002 — ' +
    'this will fail on Railway. Set PYTHON_SERVICE_URL to the internal service URL ' +
    '(e.g. http://python.railway.internal:3002). ' +
    'Graph ingestion and BRAG validation will degrade until this is corrected.',
  );
}

function normalizeUrl(url: string): string {
  return String(url || '').trim().replace(/\/+$/, '');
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

export function getPythonEngineConfig(overrides?: Partial<PythonEngineConfig>): PythonEngineConfig {
  const baseUrl = normalizeUrl(String(overrides?.baseUrl || process.env.PYTHON_SERVICE_URL || DEFAULT_BASE_URL));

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
 * This helps recover from mispointed values such as /api/python on the Node API host.
 */
export function getPythonBaseUrlCandidates(overrides?: Partial<PythonEngineConfig>): string[] {
  const cfg = getPythonEngineConfig(overrides);
  const candidates: string[] = [];

  pushCandidate(candidates, cfg.baseUrl);

  const parsedBase = tryParseUrl(cfg.baseUrl);
  if (parsedBase) {
    const origin = parsedBase.origin;
    const path = parsedBase.pathname.replace(/\/+$/, '');

    // If configured as .../api/python, also try same host root and /python.
    if (path.endsWith('/api/python')) {
      pushCandidate(candidates, origin);
      pushCandidate(candidates, `${origin}/python`);
    }
  }

  // Optional explicit fallback URL (e.g., internal service hostname).
  pushCandidate(candidates, String(process.env.PYTHON_SERVICE_FALLBACK_URL || ''));

  // Local sidecar/service fallbacks.
  pushCandidate(candidates, 'http://127.0.0.1:3002');
  pushCandidate(candidates, 'http://localhost:3002');

  return candidates;
}
