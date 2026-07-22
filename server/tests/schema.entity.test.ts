import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { findEntitySchema, schemaFindingKeywordForEntity } from '../src/services/visibility/evidenceValidation/SchemaEvidenceValidator.js';
import evidenceLedger from '../src/services/visibility/evidenceValidation/evidenceLedger.js';

function makeHtmlFromJson(jsonText: string) {
    return `<html><head><script type="application/ld+json">${jsonText}</script></head><body></body></html>`;
}

describe('findEntitySchema and compatibility keywords', () => {
    it('detects FAQPage and provides structured payload + compatibility keyword', async () => {
        const raw = readFileSync(resolve(__dirname, './fixtures/schema/faqpage.json'), 'utf8');
        const snapshot: any = { url: 'https://example.com', html: makeHtmlFromJson(raw) };
        const item = findEntitySchema(snapshot, 'FAQPage');

        expect(item).toBeTruthy();
        expect(item.source).toBe('schema_parser');
        expect(item.result.entity).toBe('FAQPage');
        expect(item.result.found).toBe(true);

        // compatibility keyword helper
        const kw = schemaFindingKeywordForEntity('FAQPage', item.result.inventory);
        expect(kw).toMatch(/faqpage_schema_found/);

        // ledger accepts the structured evidence (in-memory fallback in tests)
        const r = await evidenceLedger.recordEvent({ collector: 'SchemaEvidenceValidator', evidence: item });
        expect(r === null || typeof r === 'object').toBeTruthy();
    });

    it('detects WebSite and provides structured payload + compatibility keyword', async () => {
        const raw = readFileSync(resolve(__dirname, './fixtures/schema/website.json'), 'utf8');
        const snapshot: any = { url: 'https://example.com', html: makeHtmlFromJson(raw) };
        const item = findEntitySchema(snapshot, 'WebSite');

        expect(item).toBeTruthy();
        expect(item.result.entity).toBe('WebSite');
        expect(item.result.found).toBe(true);

        const kw = schemaFindingKeywordForEntity('WebSite', item.result.inventory);
        expect(kw).toMatch(/website_schema_found/);

        const r = await evidenceLedger.recordEvent({ collector: 'SchemaEvidenceValidator', evidence: item });
        expect(r === null || typeof r === 'object').toBeTruthy();
    });
});
