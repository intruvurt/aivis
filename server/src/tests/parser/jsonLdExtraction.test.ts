import { describe, it, expect } from 'vitest';
import * as cheerio from 'cheerio';
import { extractContent } from '../../lib/utils/contentExtractor.js';

describe('JSON-LD extraction integration', () => {
    it('extracts JSON-LD block and returns in extractedData.jsonLd', () => {
        const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"AiVIS"}</script></head><body></body></html>`;
        const { extractedData, evidence } = extractContent(html, 'https://example.test');
        expect(Array.isArray(extractedData.jsonLd)).toBe(true);
        expect(extractedData.jsonLd.length).toBeGreaterThan(0);
        const types = extractedData.jsonLd.map((v: any) => v['@type']);
        expect(types).toContain('Organization');
    });

    it('records evidence on malformed JSON-LD', () => {
        const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"AiVIS"</script></head><body></body></html>`;
        const { extractedData, evidence } = extractContent(html, 'https://example.test');
        // Should not crash and should include an evidence item for parse failure
        const failures = evidence.filter((e: any) => (e.verifiedBy || '').includes('JSON Parser'));
        expect(failures.length).toBeGreaterThanOrEqual(1);
        expect(Array.isArray(extractedData.jsonLd)).toBe(true);
    });
});
