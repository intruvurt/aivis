/**
 * Law 2 (Synthetic Must Never Masquerade As Production), client side.
 *
 * The server stamps every audit with `provenance` (see
 * server/src/services/audit/forensicProvenance.ts). When a result is a
 * fallback (AI providers unavailable, preview, template queries) it carries
 * the verbatim SYNTHETIC_LABELS. This helper decides which labels a surface
 * must show, including for legacy cached payloads that predate `provenance`
 * and only carry `score_source` / `analysis_integrity.mode`.
 *
 * Keep SYNTHETIC_LABELS identical to shared/types/index.ts. The client alias
 * for @aivis/shared-types points at shared/types/client, which does not ship
 * runtime constants, so the strings are mirrored here and pinned by a test.
 */
export const SYNTHETIC_LABELS = [
  'SYNTHETIC',
  'NOT SUITABLE FOR SCORING',
  'NOT INCLUDED IN LEDGER',
] as const;

/** score_source values that denote a non-captured result (mirror of forensicProvenance). */
export const SYNTHETIC_SCORE_SOURCES = new Set([
  'preview',
  'ai_fallback',
  'deterministic_fallback',
]);

export interface SyntheticLabelInfo {
  labels: string[];
  reason: string | null;
}

type MaybeResult =
  | {
      provenance?: { labels?: unknown; synthetic_reason?: unknown; provenance?: unknown } | null;
      score_source?: unknown;
      analysis_integrity?: { mode?: unknown } | null;
      fallback?: unknown;
    }
  | null
  | undefined;

/**
 * Returns the labels to render for a result, or null when it is a clean
 * production result. Never paraphrases: labels are passed through verbatim.
 */
export function resolveSyntheticLabels(result: MaybeResult): SyntheticLabelInfo | null {
  if (!result || typeof result !== 'object') return null;

  const prov = result.provenance;
  if (prov && typeof prov === 'object') {
    const labels = Array.isArray(prov.labels)
      ? prov.labels.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
      : [];
    const reason = typeof prov.synthetic_reason === 'string' ? prov.synthetic_reason : null;
    if (labels.length > 0) return { labels, reason };
    if (prov.provenance === 'SYNTHETIC') return { labels: [...SYNTHETIC_LABELS], reason };
    return null;
  }

  // Legacy payloads without a provenance stamp.
  const source = typeof result.score_source === 'string' ? result.score_source : '';
  const mode =
    typeof result.analysis_integrity?.mode === 'string' ? result.analysis_integrity.mode : '';
  if (
    SYNTHETIC_SCORE_SOURCES.has(source) ||
    mode === 'deterministic-fallback' ||
    result.fallback === true
  ) {
    return {
      labels: [...SYNTHETIC_LABELS],
      reason: source
        ? `synthetic score_source: ${source}`
        : 'AI providers unavailable; fallback result',
    };
  }
  return null;
}
