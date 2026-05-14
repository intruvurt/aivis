export type PythonEngineConfig = {
  baseUrl: string;
  internalKey: string;
  healthCheckIntervalMs: number;
  requestTimeoutMs: number;
};

const DEFAULT_BASE_URL = 'http://127.0.0.1:3002';

export function getPythonEngineConfig(overrides?: Partial<PythonEngineConfig>): PythonEngineConfig {
  const baseUrl = String(overrides?.baseUrl || process.env.PYTHON_SERVICE_URL || DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, '');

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
