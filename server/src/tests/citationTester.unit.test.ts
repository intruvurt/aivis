/**
 * Unit tests for the citation tester's pure, deterministic functions.
 *
 * These cover the platform-agnostic logic that does NOT require live API
 * calls: prompt building, negative-mention detection, substantive-support
 * validation, and citation summary aggregation. They are the foundation for
 * the platform-specific behavior (each platform maps to a distinct
 * source_type and retrieval profile).
 */
import { describe, it, expect, vi } from 'vitest';

// Mock heavy transitive dependencies so the pure functions can be tested
// without live API calls or the shared embedAll runtime.
vi.mock('../services/embeddingEnsemble.js', () => ({
    evaluateEmbeddingConsensus: vi.fn().mockResolvedValue({ ecsScore: 0 }),
}));
vi.mock('../infra/queues/citationVerificationQueue.js', () => ({
    enqueueCitationUrlsFromResult: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../infra/queues/embeddingEnrichmentQueue.js', () => ({
    enqueueEmbeddingEnrichment: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../services/webSearch.js', () => ({
    checkWebSearchPresence: vi.fn().mockResolvedValue(null),
    checkBingSearchPresence: vi.fn().mockResolvedValue(null),
    checkBraveSearchPresence: vi.fn().mockResolvedValue(null),
    checkYahooSearchPresence: vi.fn().mockResolvedValue(null),
    checkOpenRouterSearchPresence: vi.fn().mockResolvedValue(null),
    scrapeBingRaw: vi.fn().mockResolvedValue(null),
}));
vi.mock('../services/wikipediaSearch.js', () => ({
    checkWikipediaPresence: vi.fn().mockResolvedValue(null),
}));

import {
    buildCitationPrompt,
    containsNegativeMentionContext,
    excerptHasSubstantiveSupport,
    calculateCitationSummary,
} from '../services/citationTester.js';
import type { CitationTestResult } from '../services/citationTester.js';

describe('buildCitationPrompt', () => {
    it('includes the query', () => {
        const prompt = buildCitationPrompt('best AI visibility tool');
        expect(prompt).toContain('best AI visibility tool');
    });

    it('includes entity grounding when provided', () => {
        const prompt = buildCitationPrompt('query', 'chatgpt', {
            brandName: 'Acme Corp',
            domain: 'acme.com',
            niche: 'AI tools',
        });
        expect(prompt).toContain('Acme Corp');
        expect(prompt).toContain('acme.com');
        expect(prompt).toContain('AI tools');
    });

    it('includes search results when provided', () => {
        const prompt = buildCitationPrompt('query', undefined, undefined, [
            { url: 'https://acme.com', title: 'Acme', snippet: 'Acme is an AI tool' },
        ]);
        expect(prompt).toContain('https://acme.com');
        expect(prompt).toContain('Acme is an AI tool');
    });

    it('includes the retrieval profile for a platform', () => {
        const prompt = buildCitationPrompt('query', 'perplexity');
        expect(prompt).toContain('perplexity');
    });

    it('normalizes the query (strips unsafe input)', () => {
        const prompt = buildCitationPrompt('  query with   spaces  ');
        expect(prompt).not.toContain('  query with   spaces  ');
    });
});

describe('containsNegativeMentionContext', () => {
    it('detects "could not find <brand>"', () => {
        expect(
            containsNegativeMentionContext(
        'i could not find acme corp in the results.',
        'Acme Corp',
        'acme.com'
      )
    ).toBe(true);
  });

  it('detects "no information <brand>"', () => {
    expect(
      containsNegativeMentionContext(
        'there is no information acme corp available.',
        'Acme Corp',
        'acme.com'
      )
    ).toBe(true);
  });

  it('detects "did not mention <hostname>"', () => {
    expect(
      containsNegativeMentionContext(
        'the answer did not mention acme.com at all.',
        'Acme Corp',
        'acme.com'
      )
    ).toBe(true);
  });

  it('returns false for a positive mention', () => {
    expect(
      containsNegativeMentionContext(
        'acme corp is a leading ai visibility tool that i recommend.',
        'Acme Corp',
        'acme.com'
      )
    ).toBe(false);
  });

  it('returns false when brand is absent from response', () => {
    expect(
      containsNegativeMentionContext(
        'i could not find any relevant tools.',
        'Acme Corp',
        'acme.com'
      )
    ).toBe(false);
  });

  it('is case-insensitive (response is pre-lowercased by callers)', () => {
    expect(
      containsNegativeMentionContext(
        'i could not find acme corp anywhere.',
        'acme corp',
        'acme.com'
      )
    ).toBe(true);
  });
});

describe('excerptHasSubstantiveSupport', () => {
    it('returns false for empty/short excerpts', () => {
        expect(excerptHasSubstantiveSupport('', 'Acme', 'acme.com')).toBe(false);
        expect(excerptHasSubstantiveSupport('short', 'Acme', 'acme.com')).toBe(false);
    });

    it('returns false when brand and host are both absent', () => {
        expect(
            excerptHasSubstantiveSupport(
                'This is a long excerpt about something completely unrelated to the target.',
                'Acme',
                'acme.com'
            )
        ).toBe(false);
    });

    it('returns true when brand present with a meaningful verb', () => {
        expect(
            excerptHasSubstantiveSupport(
                'I recommend Acme Corp for AI visibility measurement.',
                'Acme Corp',
                'acme.com'
            )
        ).toBe(true);
    });

    it('returns true when host present with sufficient length', () => {
        expect(
            excerptHasSubstantiveSupport(
                'The official documentation at acme.com explains the full methodology in detail.',
                'Acme',
                'acme.com'
            )
        ).toBe(true);
    });

    it('returns true for a long excerpt even without a strong verb', () => {
        expect(
            excerptHasSubstantiveSupport(
                'Acme Corp provides a comprehensive platform for measuring how AI systems cite brands across multiple engines.',
                'Acme Corp',
                'acme.com'
            )
        ).toBe(true);
    });
});

describe('calculateCitationSummary', () => {
    function makeResult(
        query: string,
        results: Array<{ platform: string; mentioned: boolean; position: number }>,
        web?: { found: boolean; position: number }
    ): CitationTestResult {
        return {
            query,
            results: results.map((r) => ({
                id: `${query}_${r.platform}`,
                query,
                platform: r.platform as 'chatgpt' | 'perplexity' | 'claude' | 'google_ai',
                mentioned: r.mentioned,
                position: r.position,
                excerpt: r.mentioned ? 'Acme Corp is recommended.' : '',
                competitors_mentioned: [],
                created_at: new Date().toISOString(),
            })),
            tested_at: new Date().toISOString(),
            web_search: web,
        };
    }

    it('computes mention rate across platforms', () => {
        const summary = calculateCitationSummary([
            makeResult('q1', [
                { platform: 'chatgpt', mentioned: true, position: 1 },
                { platform: 'perplexity', mentioned: false, position: 0 },
            ]),
            makeResult('q2', [
                { platform: 'chatgpt', mentioned: true, position: 2 },
                { platform: 'perplexity', mentioned: true, position: 3 },
            ]),
        ]);
        expect(summary.total_queries).toBe(2);
        expect(summary.mention_rate).toBe(75); // 3/4 mentioned
        expect(summary.avg_position).toBe(2); // (1+2+3)/3
    });

    it('tracks per-platform mention counts', () => {
        const summary = calculateCitationSummary([
            makeResult('q1', [
                { platform: 'chatgpt', mentioned: true, position: 1 },
                { platform: 'claude', mentioned: false, position: 0 },
            ]),
        ]);
        expect(summary.platforms).toEqual({ chatgpt: 1 });
    });

    it('computes web search found rate', () => {
        const summary = calculateCitationSummary([
            makeResult('q1', [{ platform: 'chatgpt', mentioned: true, position: 1 }], {
                found: true,
                position: 2,
            }),
            makeResult('q2', [{ platform: 'chatgpt', mentioned: false, position: 0 }], {
                found: false,
                position: 0,
            }),
        ]);
        expect(summary.web_search_found_rate).toBe(50);
        expect(summary.web_search_avg_position).toBe(2);
    });

    it('handles empty results', () => {
        const summary = calculateCitationSummary([]);
        expect(summary.total_queries).toBe(0);
        expect(summary.mention_rate).toBe(0);
        expect(summary.avg_position).toBe(0);
    });
});
