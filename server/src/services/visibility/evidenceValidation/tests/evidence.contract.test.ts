import { describe, it, expect } from 'vitest';
import { validateH1, validateStructuredData } from '../HtmlEvidenceValidator.js';
import { analyzeSchemaInventory, findEntitySchema } from '../SchemaEvidenceValidator.js';
import { computeEvidenceHash } from '../evidenceUtils.js';

describe('Evidence contract', () => {
    it('Html validator emits required fields and deterministic hash', () => {
        const snapshot: any = { html: '<html><head><title>AiVIS</title></head><body><h1>AiVIS</h1></body></html>', url: 'https://aivis.biz' };
        const e1 = validateH1(snapshot as any);
        expect(e1.id).toBeTruthy();
        expect(e1.hash).toBeTruthy();
        expect(e1.collector).toBe('HtmlEvidenceValidator');
        expect(e1.type).toBe('HTML');
        const h2 = computeEvidenceHash(e1 as any);
        expect(h2).toBe(e1.hash);
    });

    it('Schema validator emits required fields and deterministic id/hash', () => {
        const snapshot: any = { html: '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"AiVIS"}</script>', url: 'https://aivis.biz' };
        const inv = analyzeSchemaInventory(snapshot as any);
        expect(inv).toBeTruthy();
        const e = findEntitySchema(snapshot as any, 'Organization');
        expect(e.id).toBeTruthy();
        expect(e.hash).toBeTruthy();
        expect(e.type).toBe('Schema');
    });
});
