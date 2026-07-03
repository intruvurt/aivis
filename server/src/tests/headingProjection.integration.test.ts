import { describe, expect, it } from 'vitest';

import { extractEvidenceFromScrape } from '../services/evidenceExtractor.js';
import { deriveHeadingStructureScore } from '../services/headingStructureProjection.js';
import type { ScrapeResult } from '../services/scraper.js';

function makeScrapeResult(headings: NonNullable<ScrapeResult['data']['headings']>, questionH2s: string[] = []): ScrapeResult {
    return {
        url: 'https://example.com/',
        data: {
            title: 'Example title',
            body: 'Example body text for extraction.',
            html: '<html><body></body></html>',
            headings,
            questionH2s,
            questionH2Count: questionH2s.length,
            structuredData: {
                jsonLdCount: 0,
                malformedJsonLdCount: 0,
                types: {},
                uniqueTypes: [],
                hasLocalBusiness: false,
                hasFAQ: false,
                hasService: false,
                raw: [],
            },
            robots: {
                fetched: false,
            },
        },
    };
}

function computeHeadingScore(result: ScrapeResult): number {
    const evidence = extractEvidenceFromScrape(result);
    const headingProjectionInput = evidence
        .filter((item) => item.evidence_key === 'h1_heading' || item.evidence_key === 'heading_hierarchy')
        .map((item) => ({ key: item.evidence_key, status: item.status, value: item.value }));

    return deriveHeadingStructureScore(headingProjectionInput);
}

describe('heading projection integration (extractor -> projection)', () => {
    it('keeps heading score at 0 when headings are absent, even with positive non-heading readiness signals', () => {
        const result = makeScrapeResult(
            {
                h1: [],
                h2: ['What does this product do?', 'How much does it cost?'],
                h3: [],
                sequence: [
                    { level: 2, text: 'What does this product do?' },
                    { level: 2, text: 'How much does it cost?' },
                ],
            },
            ['What does this product do?', 'How much does it cost?'],
        );

        const headingScore = computeHeadingScore(result);
        expect(headingScore).toBe(0);
    });

    it('uses concrete hierarchy score from extracted heading evidence instead of defaulting to 100', () => {
        const result = makeScrapeResult(
            {
                h1: ['Platform overview'],
                h2: ['How it works'],
                h3: [],
                sequence: [
                    { level: 1, text: 'Platform overview' },
                    { level: 2, text: 'How it works' },
                ],
            },
            ['How it works'],
        );

        const headingScore = computeHeadingScore(result);
        expect(headingScore).toBe(88.5);
        expect(headingScore).toBeLessThan(100);
    });
});
