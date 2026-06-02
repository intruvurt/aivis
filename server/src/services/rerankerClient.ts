/**
 * Reranker client — calls the cross-encoder sidecar (python/reranker, :8001).
 *
 * Reorders already-retrieved candidates by query relevance. STRICTLY a surfacing
 * concern: callers use it to order UI-facing lists only. It must never be folded
 * into the deterministic CITE LEDGER score (see MEMORY: no-drift constraint).
 *
 * Every failure path degrades gracefully — if the service is disabled, down,
 * slow, or returns garbage, callers get `null` and keep their original order.
 */

import { getRerankerConfig, type RerankerConfig } from '../config/rerankerEngine.js';

export interface RerankDocument {
  id: string;
  content: string;
  /** Original retrieval score (0–1), if any — blended into combined_score. */
  score?: number;
}

export interface RerankedDocument {
  id: string;
  content: string;
  rerank_score: number;
  combined_score: number | null;
  original_score: number | null;
}

const CONFIG: RerankerConfig = getRerankerConfig();

let _available: boolean | null = null;
let _lastHealthCheck = 0;

function withTimeout(ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (CONFIG.internalKey) h['X-Internal-Key'] = CONFIG.internalKey;
  return h;
}

/** Returns false fast when disabled; otherwise health-checks at most once/interval. */
export async function isRerankerAvailable(): Promise<boolean> {
  if (!CONFIG.enabled) return false;
  const now = Date.now();
  if (_available !== null && now - _lastHealthCheck < CONFIG.healthCheckIntervalMs) {
    return _available;
  }
  const probe = withTimeout(2_500);
  try {
    const res = await fetch(`${CONFIG.baseUrl}/health`, { signal: probe.signal });
    _available = res.ok;
  } catch {
    _available = false;
  } finally {
    probe.clear();
    _lastHealthCheck = now;
  }
  return _available;
}

/**
 * Rerank `documents` by relevance to `query`. Returns reordered results, or
 * `null` on any failure (caller should keep its original ordering).
 *
 * `topK` defaults to the full input length so nothing is silently dropped when
 * the caller just wants a reordering.
 */
export async function rerankDocuments(
  query: string,
  documents: RerankDocument[],
  opts: { topK?: number; model?: string; useCombinedScore?: boolean } = {},
): Promise<RerankedDocument[] | null> {
  if (!query.trim() || documents.length === 0) return null;
  if (!(await isRerankerAvailable())) return null;

  const req = withTimeout(CONFIG.requestTimeoutMs);
  try {
    const res = await fetch(`${CONFIG.baseUrl}/rerank`, {
      method: 'POST',
      headers: headers(),
      signal: req.signal,
      body: JSON.stringify({
        query,
        documents,
        top_k: opts.topK ?? documents.length,
        model: opts.model ?? CONFIG.defaultModel,
        use_combined_score: opts.useCombinedScore ?? true,
      }),
    });
    if (!res.ok) {
      console.warn(`[reranker] /rerank returned ${res.status} (base=${CONFIG.baseUrl})`);
      return null;
    }
    const data = (await res.json()) as { results?: RerankedDocument[] };
    return Array.isArray(data.results) ? data.results : null;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[reranker] /rerank failed: ${msg}`);
    return null;
  } finally {
    req.clear();
  }
}
