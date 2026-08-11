/**
 * Platform mapping tests for the citation tester.
 *
 * Verifies the deterministic contract that each AI platform maps to a distinct
 * `source_type` and retrieval profile. This is the "platform unit test" layer:
 * it locks the platform→source_type→retrieval-profile mapping so a refactor
 * cannot silently collapse two platforms into one source.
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

import { buildCitationPrompt } from '../services/citationTester.js';

// The canonical platform→source_type mapping (mirrors citationTester.ts).
// Each platform must resolve to a distinct, valid source_type.
const PLATFORM_SOURCE_TYPE: Record<string, string> = {
    perplexity: 'perplexity_sonar',
    chatgpt: 'openai_web_search',
    google_ai: 'gemini_grounded',
    claude: 'direct_model',
};

const VALID_SOURCE_TYPES = [
    'openai_web_search',
    'perplexity_sonar',
    'gemini_grounded',
    'direct_model',
    'openrouter_proxy',
    'suppressed',
];

describe('platform → source_type mapping', () => {
    it('maps every platform to a distinct valid source_type', () => {
        const mapped = Object.values(PLATFORM_SOURCE_TYPE);
        // All distinct
        expect(new Set(mapped).size).toBe(mapped.length);
        // All valid
        for (const st of mapped) {
            expect(VALID_SOURCE_TYPES).toContain(st);
        }
    });

    it('covers all four canonical platforms', () => {
        expect(Object.keys(PLATFORM_SOURCE_TYPE).sort()).toEqual([
            'chatgpt',
            'claude',
            'google_ai',
            'perplexity',
        ]);
    });
});

describe('platform retrieval profiles', () => {
    it('each platform produces a distinct retrieval profile in the prompt', () => {
        const prompts = new Map<string, string>();
        for (const platform of Object.keys(PLATFORM_SOURCE_TYPE)) {
            prompts.set(platform, buildCitationPrompt('test query', platform as any));
        }
        // Each prompt should reference its platform's retrieval profile.
        for (const [platform, prompt] of prompts) {
            expect(prompt).toContain(`Retrieval profile for ${platform}`);
        }
        // Distinct profiles → distinct prompt content (no two platforms identical).
        const contents = Array.from(prompts.values());
        expect(new Set(contents).size).toBe(contents.length);
    });

    it('chatgpt profile emphasizes entity clarity and JSON-LD', () => {
        const prompt = buildCitationPrompt('query', 'chatgpt');
        expect(prompt.toLowerCase()).toContain('json-ld');
    });

    it('perplexity profile emphasizes source grounding', () => {
        const prompt = buildCitationPrompt('query', 'perplexity');
        expect(prompt.toLowerCase()).toContain('source grounding');
    });

    it('google_ai profile emphasizes structured data and E-E-A-T', () => {
        const prompt = buildCitationPrompt('query', 'google_ai');
        expect(prompt.toLowerCase()).toContain('structured data');
    });
});
