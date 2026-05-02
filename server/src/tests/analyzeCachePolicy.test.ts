import { describe, expect, it } from 'vitest';
import { decideAnalyzeCacheUsage } from '../services/analyzeCachePolicy.js';

describe('decideAnalyzeCacheUsage', () => {
  it('accepts healthy cache payload for matching tier', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'alignment',
      },
      'alignment',
    );

    expect(result.shouldServe).toBe(true);
    expect(result.reason).toBe('eligible');
  });

  it('rejects cache when a prior partial-analysis failure marker is present', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'alignment',
        fallback_mode: 'partial-analysis-failure',
      },
      'alignment',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('partial_failure_or_fallback');
  });

  it('rejects cache when legacy deterministic-timeout marker is present', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'alignment',
        fallback_mode: 'deterministic-timeout',
      },
      'alignment',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('partial_failure_or_fallback');
  });

  it('rejects cache when scrape warning exists', () => {
    const result = decideAnalyzeCacheUsage(
      {
        visibility_score: 64,
        cache_tier: 'alignment',
        scrape_warning: 'crawl partial',
      },
      'alignment',
    );

    expect(result.shouldServe).toBe(false);
    expect(result.reason).toBe('scrape_warning');
  });
});
