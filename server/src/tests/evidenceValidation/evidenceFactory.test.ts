import { describe, it, expect } from 'vitest';
import { createEvidenceItem } from '../../../services/visibility/evidenceValidation/evidenceFactory.js';
import { computeEvidenceHash } from '../../../services/visibility/evidenceValidation/evidenceUtils.js';

describe('createEvidenceItem', () => {
    it('creates deterministic ids and hashes for identical input', () => {
        const input = {
            type: 'Schema',
            source: 'schema_parser',
            targetUrl: 'https://example.com',
            collector: 'SchemaEvidenceValidator',
            collectorVersion: '1.0.0',
            result: {
                entities: ['SoftwareApplication'],
            },
        } as const;

        const first = createEvidenceItem(input as any);
        const second = createEvidenceItem(input as any);

        expect(first.hash).toBe(second.hash);
        expect(first.id).toBe(second.id);
    });

    it('does not include collectedAt in hash (timestamp excluded)', () => {
        const input = {
            type: 'HTML',
            source: 'html_parser',
            targetUrl: 'https://example.com',
            collector: 'HtmlEvidenceValidator',
            collectorVersion: '1.0.0',
            result: {},
        } as any;

        const a = createEvidenceItem(input);
        // simulate time passing by creating another item
        const b = createEvidenceItem(input);

        expect(a.hash).toBe(b.hash);
        expect(a.id).toBe(b.id);
        expect(a.collectedAt).toBeTruthy();
        expect(b.collectedAt).toBeTruthy();
    });

    it('different result changes hash', () => {
        const base = {
            type: 'Schema',
            source: 'schema_parser',
            targetUrl: 'https://example.com',
            collector: 'SchemaEvidenceValidator',
            collectorVersion: '1.0.0',
        } as any;

        const one = createEvidenceItem({ ...base, result: { a: 1 } });
        const two = createEvidenceItem({ ...base, result: { a: 2 } });

        expect(one.hash).not.toBe(two.hash);
        expect(one.id).not.toBe(two.id);
    });

    it('different targetUrl changes id/hash', () => {
        const base = {
            type: 'Schema',
            source: 'schema_parser',
            collector: 'SchemaEvidenceValidator',
            collectorVersion: '1.0.0',
            result: {},
        } as any;

        const a = createEvidenceItem({ ...base, targetUrl: 'https://a.example' });
        const b = createEvidenceItem({ ...base, targetUrl: 'https://b.example' });

        expect(a.hash).not.toBe(b.hash);
        expect(a.id).not.toBe(b.id);
    });

    it('computeEvidenceHash matches factory hash for normalized input', () => {
        const input = {
            type: 'Schema',
            source: 'schema_parser',
            targetUrl: 'https://example.com',
            collector: 'SchemaEvidenceValidator',
            collectorVersion: '1.0.0',
            result: { foo: 'bar' },
        } as any;

        const item = createEvidenceItem(input);
        const manualHash = computeEvidenceHash({ type: input.type, source: input.source, targetUrl: input.targetUrl, result: input.result });

        expect(item.hash).toBe(manualHash);
    });
});
