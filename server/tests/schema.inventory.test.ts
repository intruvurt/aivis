import { describe, it, expect } from 'vitest';
import { analyzeSchemaInventory } from '../src/services/visibility/evidenceValidation/SchemaEvidenceValidator.js';
import { AuditSnapshot } from '../src/services/visibility/aiPipeline/types.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

function makeHtmlFromJson(jsonText: string) {
    return `<html><head><script type="application/ld+json">${jsonText}</script></head><body></body></html>`;
}

describe('SchemaEvidenceValidator analyzeSchemaInventory', () => {
    it('parses organization', () => {
        const raw = readFileSync(resolve(__dirname, './fixtures/schema/organization.json'), 'utf8');
        const snapshot: AuditSnapshot = { url: 'https://example.com', html: makeHtmlFromJson(raw) };
        const res = analyzeSchemaInventory(snapshot);
        expect(res.result.finding).toBe('schema_entity_inventory');
        expect(res.result.entities).toContain('Organization');
    });

    it('parses software app with publisher and awards relationship', () => {
        const raw = readFileSync(resolve(__dirname, './fixtures/schema/software-app.json'), 'utf8');
        const snapshot: AuditSnapshot = { url: 'https://example.com', html: makeHtmlFromJson(raw) };
        const res = analyzeSchemaInventory(snapshot);
        expect(res.result.entities).toContain('SoftwareApplication');
        const rels = res.result.relationships || [];
        const pub = rels.find((r: any) => r.entity === 'SoftwareApplication' && r.relation === 'publisher');
        expect(pub).toBeDefined();
        expect(pub.target).toContain('Organization');
    });

    it('parses @graph arrays', () => {
        const raw = readFileSync(resolve(__dirname, './fixtures/schema/graph-format.json'), 'utf8');
        const snapshot: AuditSnapshot = { url: 'https://example.com', html: makeHtmlFromJson(raw) };
        const res = analyzeSchemaInventory(snapshot);
        expect(res.result.entities).toContain('Organization');
        expect(res.result.entities).toContain('SoftwareApplication');
    });

    it('parses nested @type arrays', () => {
        const raw = readFileSync(resolve(__dirname, './fixtures/schema/nested-types.json'), 'utf8');
        const snapshot: AuditSnapshot = { url: 'https://example.com', html: makeHtmlFromJson(raw) };
        const res = analyzeSchemaInventory(snapshot);
        expect(res.result.entities).toContain('SoftwareApplication');
        expect(res.result.entities).toContain('Product');
    });

    it('reports jsonLdValid=false on broken json', () => {
        const raw = readFileSync(resolve(__dirname, './fixtures/schema/invalid-jsonld.json'), 'utf8');
        const snapshot: AuditSnapshot = { url: 'https://example.com', html: makeHtmlFromJson(raw) };
        const res = analyzeSchemaInventory(snapshot);
        expect(res.result.evidence.jsonLdValid).toBe(false);
    });
});
