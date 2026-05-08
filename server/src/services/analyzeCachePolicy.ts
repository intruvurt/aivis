import type { CanonicalTier } from '../../../shared/types.js';

export type AnalyzeCacheDecision = {
  shouldServe: boolean;
  reason:
    | 'live_analysis_required'
    | 'eligible'
    | 'missing'
    | 'tier_mismatch'
    | 'stale'
    | 'zero_or_missing_score'
    | 'thin_warning'
    | 'scrape_warning'
    | 'partial_failure_or_fallback';
};

type CacheLikePayload = {
  visibility_score?: unknown;
  thin_content_warning?: unknown;
  scrape_warning?: unknown;
  fallback_mode?: unknown;
  cache_tier?: unknown;
  cache_status?: unknown;
  analyzed_at?: unknown;
};

const CACHE_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function decideAnalyzeCacheUsage(
  cached: CacheLikePayload | null | undefined,
  requestedTier: CanonicalTier | string,
): AnalyzeCacheDecision {
  if (!cached) {
    return { shouldServe: false, reason: 'missing' };
  }

  const cachedScore = Number(cached.visibility_score);
  const hasThinWarning = Boolean(cached.thin_content_warning);
  const hasScrapeWarning = Boolean(cached.scrape_warning);
  const hasFallbackMode =
    typeof cached.fallback_mode === 'string' && cached.fallback_mode.trim().length > 0;
  const cacheStatus = String(cached.cache_status || '').trim().toLowerCase();
  const analyzedAtMs = new Date(String(cached.analyzed_at || '')).getTime();

  const cacheTier = String(cached.cache_tier || '').trim().toLowerCase();
  const normalizedRequestedTier = String(requestedTier || '').trim().toLowerCase();
  const tierMatches = cacheTier === normalizedRequestedTier;

  if (normalizedRequestedTier !== 'observer') {
    return { shouldServe: false, reason: 'live_analysis_required' };
  }

  if (!tierMatches) {
    return { shouldServe: false, reason: 'tier_mismatch' };
  }
  if (cacheStatus === 'stale' || cacheStatus === 'expired') {
    return { shouldServe: false, reason: 'stale' };
  }
  if (Number.isFinite(analyzedAtMs) && analyzedAtMs <= new Date().getTime() - CACHE_STALE_AFTER_MS) {
    return { shouldServe: false, reason: 'stale' };
  }
  if (!Number.isFinite(cachedScore) || cachedScore === 0) {
    return { shouldServe: false, reason: 'zero_or_missing_score' };
  }
  if (hasThinWarning) {
    return { shouldServe: false, reason: 'thin_warning' };
  }
  if (hasScrapeWarning) {
    return { shouldServe: false, reason: 'scrape_warning' };
  }
  if (hasFallbackMode) {
    return { shouldServe: false, reason: 'partial_failure_or_fallback' };
  }

  return { shouldServe: true, reason: 'eligible' };
}
