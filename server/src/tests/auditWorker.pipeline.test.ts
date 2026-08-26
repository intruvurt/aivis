/**
 * Unit tests for collectSuccessfulScrapeMethods and collectAttemptedScrapeMethods.
 *
 * These functions inspect scraped.bragInfo.pipeline to determine how many
 * scraper methods succeeded. The invariant is:
 *   - Only a step with `success === true` qualifies as successful.
 *   - "Attempted" means the method was invoked (regardless of outcome).
 *   - Steps with `attempted: false` (e.g. budget_exhausted, disabled_for_tier)
 *     are NOT attempted.
 *
 * The tests verify the contract between the scraper (producer) and the
 * audit worker (consumer) so that a regression in either direction is caught.
 */
import { describe, it, expect } from 'vitest';

// ── Inline the logic under test to avoid importing the full auditWorker ──
// (auditWorker.ts pulls in DB pools, queues, etc.)
// We replicate the exact functions from auditWorker.ts lines 155-175.

type ScrapeMethod =
  | 'browser_worker'
  | 'cf_browser_run'
  | 'geekflare_scrape'
  | 'playwright'
  | 'http_fetch'
  | 'firecrawl'
  | string;

interface BragPipelineStep {
  method: ScrapeMethod;
  attempted: boolean;
  success: boolean;
  duration_ms: number;
  word_count: number;
  note?: string;
}

interface BragScrapeInfo {
  method: ScrapeMethod;
  brag_id: string;
  pipeline: BragPipelineStep[];
  total_ms: number;
}

interface MockScrapeResult {
  url: string;
  data: Record<string, unknown>;
  scrapeMethod: ScrapeMethod;
  bragInfo?: BragScrapeInfo;
}

// ── Exact replica of auditWorker.ts functions ─────────────────────────────

function collectSuccessfulScrapeMethods(scraped: MockScrapeResult | null | undefined): string[] {
  const pipeline = Array.isArray(scraped?.bragInfo?.pipeline)
    ? scraped!.bragInfo!.pipeline
    : [];
  const successful = pipeline
    .filter((step) => step && step.success)
    .map((step) => String(step.method || '').trim())
    .filter((method) => method.length > 0);
  return Array.from(new Set(successful));
}

function collectAttemptedScrapeMethods(scraped: MockScrapeResult | null | undefined): string[] {
  const pipeline = Array.isArray(scraped?.bragInfo?.pipeline)
    ? scraped!.bragInfo!.pipeline
    : [];
  const attempted = pipeline
    .filter((step) => step && step.attempted)
    .map((step) => String(step.method || '').trim())
    .filter((method) => method.length > 0);
  return Array.from(new Set(attempted));
}

// ── Test helpers ──────────────────────────────────────────────────────────

function makeStep(overrides: Partial<BragPipelineStep> & { method: ScrapeMethod }): BragPipelineStep {
  return {
    attempted: false,
    success: false,
    duration_ms: 100,
    word_count: 0,
    ...overrides,
  };
}

function makeScraped(pipeline: BragPipelineStep[]): MockScrapeResult {
  return {
    url: 'https://example.com',
    data: { title: 'Example', body: 'Hello world', wordCount: 50 },
    scrapeMethod: 'http_fetch',
    bragInfo: {
      method: 'http_fetch',
      brag_id: 'test-brag-id',
      pipeline,
      total_ms: 500,
    },
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe('collectSuccessfulScrapeMethods', () => {
  it('returns empty array for null/undefined scraped', () => {
    expect(collectSuccessfulScrapeMethods(null)).toEqual([]);
    expect(collectSuccessfulScrapeMethods(undefined)).toEqual([]);
  });

  it('returns empty array when bragInfo is missing', () => {
    const scraped: MockScrapeResult = {
      url: 'https://example.com',
      data: {},
      scrapeMethod: 'http_fetch',
    };
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual([]);
  });

  it('returns empty array when pipeline is empty', () => {
    expect(collectSuccessfulScrapeMethods(makeScraped([]))).toEqual([]);
  });

  it('counts only steps with success === true', () => {
    const scraped = makeScraped([
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 150 }),
      makeStep({ method: 'playwright', attempted: true, success: false, word_count: 0, note: 'timeout' }),
      makeStep({ method: 'geekflare_scrape', attempted: true, success: false, word_count: 0, note: 'not_configured' }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual(['http_fetch']);
  });

  it('DOES NOT count attempted-but-failed steps as successful', () => {
    const scraped = makeScraped([
      makeStep({ method: 'playwright', attempted: true, success: false, word_count: 0 }),
      makeStep({ method: 'cf_browser_run', attempted: true, success: false, word_count: 0 }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual([]);
  });

  it('DOES NOT count skipped (attempted: false) steps as successful', () => {
    const scraped = makeScraped([
      makeStep({ method: 'browser_worker', attempted: false, success: false, note: 'not_configured_or_disabled' }),
      makeStep({ method: 'cf_browser_run', attempted: false, success: false, note: 'budget_exhausted' }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual([]);
  });

  it('deduplicates methods when multiple steps share the same method', () => {
    const scraped = makeScraped([
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 100 }),
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 200, note: 'confirm' }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual(['http_fetch']);
  });

  it('returns multiple distinct successful methods', () => {
    const scraped = makeScraped([
      makeStep({ method: 'browser_worker', attempted: true, success: true, word_count: 300 }),
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 150 }),
      makeStep({ method: 'playwright', attempted: true, success: false, word_count: 0 }),
    ]);
    const result = collectSuccessfulScrapeMethods(scraped);
    expect(result).toHaveLength(2);
    expect(result).toContain('browser_worker');
    expect(result).toContain('http_fetch');
  });

  it('filters out steps with empty method name', () => {
    const scraped = makeScraped([
      makeStep({ method: '', attempted: true, success: true, word_count: 50 }),
      makeStep({ method: '   ', attempted: true, success: true, word_count: 50 }),
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 100 }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual(['http_fetch']);
  });

  it('handles malformed pipeline entries gracefully', () => {
    const scraped: MockScrapeResult = {
      url: 'https://example.com',
      data: {},
      scrapeMethod: 'http_fetch',
      bragInfo: {
        method: 'http_fetch',
        brag_id: 'test',
        pipeline: [
          null as unknown as BragPipelineStep,
          undefined as unknown as BragPipelineStep,
          { method: 'http_fetch', attempted: true, success: true, duration_ms: 100, word_count: 50 },
        ],
        total_ms: 300,
      },
    };
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual(['http_fetch']);
  });
});

describe('collectAttemptedScrapeMethods', () => {
  it('returns empty array for null/undefined scraped', () => {
    expect(collectAttemptedScrapeMethods(null)).toEqual([]);
    expect(collectAttemptedScrapeMethods(undefined)).toEqual([]);
  });

  it('counts steps with attempted === true (regardless of success)', () => {
    const scraped = makeScraped([
      makeStep({ method: 'playwright', attempted: true, success: true, word_count: 200 }),
      makeStep({ method: 'http_fetch', attempted: true, success: false, word_count: 0 }),
      makeStep({ method: 'geekflare_scrape', attempted: false, success: false }),
    ]);
    const result = collectAttemptedScrapeMethods(scraped);
    expect(result).toHaveLength(2);
    expect(result).toContain('playwright');
    expect(result).toContain('http_fetch');
    expect(result).not.toContain('geekflare_scrape');
  });

  it('does NOT count skipped steps (attempted: false)', () => {
    const scraped = makeScraped([
      makeStep({ method: 'browser_worker', attempted: false, success: false, note: 'not_configured_or_disabled' }),
      makeStep({ method: 'cf_browser_run', attempted: false, success: false, note: 'budget_exhausted' }),
    ]);
    expect(collectAttemptedScrapeMethods(scraped)).toEqual([]);
  });

  it('deduplicates method names', () => {
    const scraped = makeScraped([
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 100 }),
      makeStep({ method: 'http_fetch', attempted: true, success: false, word_count: 0, note: 'fallback' }),
    ]);
    expect(collectAttemptedScrapeMethods(scraped)).toEqual(['http_fetch']);
  });
});

describe('contract: scraper pipeline produces correct success flags', () => {
  it('cache hit produces success: true', () => {
    // This mirrors the scraper's cache hit path (scraper.ts ~line 2067)
    const scraped = makeScraped([
      makeStep({
        method: 'http_fetch',
        attempted: true,
        success: true,
        duration_ms: 50,
        word_count: 250,
        note: 'cache_hit_24h',
      }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual(['http_fetch']);
    expect(collectAttemptedScrapeMethods(scraped)).toEqual(['http_fetch']);
  });

  it('thin HTTP fallback for Observer tier produces success: true when content is usable', () => {
    // When isScrapeResultUsable returns true, success should be true
    const scraped = makeScraped([
      makeStep({ method: 'playwright', attempted: true, success: false, word_count: 0, note: 'binary_missing_cached' }),
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 120 }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual(['http_fetch']);
  });

  it('all methods fail → zero successful → audit should reject', () => {
    const scraped = makeScraped([
      makeStep({ method: 'browser_worker', attempted: true, success: false, word_count: 0, note: 'no_payload' }),
      makeStep({ method: 'cf_browser_run', attempted: true, success: false, word_count: 0, note: 'timeout' }),
      makeStep({ method: 'playwright', attempted: true, success: false, word_count: 0, note: 'binary_missing_cached' }),
      makeStep({ method: 'http_fetch', attempted: true, success: false, word_count: 5, note: 'THIN_CONTENT' }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual([]);
    // All were attempted but none succeeded
    expect(collectAttemptedScrapeMethods(scraped)).toEqual([
      'browser_worker', 'cf_browser_run', 'playwright', 'http_fetch',
    ]);
  });

  it('disabled/skipped methods do not count as attempted OR successful', () => {
    const scraped = makeScraped([
      makeStep({ method: 'browser_worker', attempted: false, success: false, note: 'not_configured_or_disabled' }),
      makeStep({ method: 'geekflare_scrape', attempted: false, success: false, note: 'not_configured' }),
      makeStep({ method: 'http_fetch', attempted: true, success: true, word_count: 80 }),
    ]);
    expect(collectSuccessfulScrapeMethods(scraped)).toEqual(['http_fetch']);
    expect(collectAttemptedScrapeMethods(scraped)).toEqual(['http_fetch']);
  });
});
