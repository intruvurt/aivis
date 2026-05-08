import { describe, expect, it } from 'vitest';
import { decideAnalyzeCacheUsage } from '../services/analyzeCachePolicy.js';

describe('decideAnalyzeCacheUsage', () => {
  it('accepts healthy cache payload for observer tier', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'observer',
      },
      'observer',
    );

    expect(result.shouldServe).toBe(true);
    expect(result.reason).toBe('eligible');
  });

  it('rejects cache for paid tiers so they always run live analysis', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'alignment',
      },
      'alignment',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('live_analysis_required');
  });

  it('rejects cache when a prior partial-analysis failure marker is present', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'observer',
        fallback_mode: 'partial-analysis-failure',
      },
      'observer',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('partial_failure_or_fallback');
  });

  it('rejects cache when legacy deterministic-timeout marker is present', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'observer',
        fallback_mode: 'deterministic-timeout',
      },
      'observer',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('partial_failure_or_fallback');
  });

  it('rejects cache when scrape warning exists', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'observer',
        scrape_warning: 'crawl partial',
      },
      'observer',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('scrape_warning');
  });

  it('rejects cache when the payload is stale', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'observer',
        analyzed_at: new Date(new Date().getTime() - 25 * 60 * 60 * 1000).toISOString(),
      },
      'observer',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('stale');
  });
});
