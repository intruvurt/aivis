/**
 * Reranker service config — the FastAPI cross-encoder sidecar (python/reranker)
 * on port 8001. Separate from the deep-analysis Python service (3002): different
 * port, and auth is the `X-Internal-Key` HEADER (not a body field).
 *
 * Disabled by default. The reranker only reorders UI-surfaced candidates and
 * never feeds the deterministic CITE LEDGER score, so the pipeline runs
 * identically whether or not it is enabled.
 */

export type RerankerConfig = {
  enabled: boolean;
  baseUrl: string;
  internalKey: string;
  requestTimeoutMs: number;
  healthCheckIntervalMs: number;
  defaultModel: string;
};

const DEFAULT_BASE_URL = 'http://127.0.0.1:8001';

function normalizeUrl(url: string): string {
  return String(url || '').trim().replace(/\/+$/, '');
}

export function getRerankerConfig(overrides?: Partial<RerankerConfig>): RerankerConfig {
  const baseUrl = normalizeUrl(
    String(overrides?.baseUrl || process.env.RERANKER_SERVICE_URL || DEFAULT_BASE_URL),
  );
  // Enabled when explicitly turned on, OR when a service URL is configured.
  const explicit = String(process.env.RERANKER_ENABLED || '').trim().toLowerCase();
  const enabled =
    overrides?.enabled ??
    (explicit === 'true' || explicit === '1' ||
      (explicit !== 'false' && explicit !== '0' && Boolean(process.env.RERANKER_SERVICE_URL)));

  return {
    enabled,
    baseUrl,
    internalKey: String(overrides?.internalKey || process.env.RERANKER_INTERNAL_KEY || '').trim(),
    requestTimeoutMs: Number(overrides?.requestTimeoutMs || process.env.RERANKER_REQUEST_TIMEOUT_MS || 8_000),
    healthCheckIntervalMs: Number(
      overrides?.healthCheckIntervalMs || process.env.RERANKER_HEALTH_CHECK_INTERVAL_MS || 60_000,
    ),
    defaultModel: String(
      overrides?.defaultModel ||
        process.env.RERANKER_DEFAULT_MODEL ||
        'cross-encoder/ms-marco-MiniLM-L-6-v2',
    ),
  };
}
