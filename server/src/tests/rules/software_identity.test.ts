import { describe, it, expect } from 'vitest';
import { softwareIdentityRule } from '../../services/visibility/evidenceValidation/rules/schemaEntityRules.js';
import type { EvidenceItem } from '../../services/visibility/evidenceValidation/types.js';

function makeSchemaEvidence(entities: string[] | null): EvidenceItem {
    const inv = entities ? { entities, entityCount: entities.length, validJsonLdBlocks: 1, invalidJsonLdBlocks: 0, scriptsDetected: 1, jsonLdValid: true } : { entities: [], entityCount: 0, validJsonLdBlocks: 0, invalidJsonLdBlocks: 0, scriptsDetected: 0, jsonLdValid: false };
    const result = entities ? { inventory: inv, entities } : null;
    return {
        id: 'test-evidence',
        source: 'schema_parser',
        collector: 'test',
        collectorVersion: '0.0.0',
        selector: null,
        status: entities && entities.length ? 'verified' : 'missing',
        result,
        targetUrl: 'https://example.com',
        timestamp: new Date().toISOString(),
        hash: 'sha256:deadbeef'
    } as EvidenceItem;
}

describe('software_identity_missing rule', () => {
    it('is NOT_APPLICABLE for non-software industry', () => {
        const evidence = [makeSchemaEvidence(['Organization'])];
        const ctx = { industry: 'restaurant', keywords: [] } as any;
        const d = softwareIdentityRule.evaluate(evidence, ctx);
        expect(d.status).toBe('NOT_APPLICABLE');
    });

    it('returns NO_EVIDENCE when no schema evidence present', () => {
        const evidence: EvidenceItem[] = [];
        const ctx = { industry: 'SaaS', keywords: ['platform'] } as any;
        const d = softwareIdentityRule.evaluate(evidence, ctx);
        expect(d.status).toBe('NO_EVIDENCE');
    });

    it('PASSED when SoftwareApplication detected', () => {
        const evidence = [makeSchemaEvidence(['Organization', 'SoftwareApplication'])];
        const ctx = { isSoftwareEntity: true } as any;
        const d = softwareIdentityRule.evaluate(evidence, ctx);
        expect(d.status).toBe('PASSED');
        expect(d.confidence).toBeGreaterThan(0.9);
    });

    it('VERIFIED when Organization present but SoftwareApplication missing', () => {
        const evidence = [makeSchemaEvidence(['Organization'])];
        const ctx = { isSoftwareEntity: true } as any;
        const d = softwareIdentityRule.evaluate(evidence, ctx);
        expect(d.status).toBe('VERIFIED');
        expect((d.evidence as any).missingExpectedEntities).toContain('SoftwareApplication');
    });

    it('detects missing WebApplication and Product', () => {
        const evidence = [makeSchemaEvidence(['Organization'])];
        const ctx = { industry: 'SaaS' } as any;
        const d = softwareIdentityRule.evaluate(evidence, ctx);
        expect((d.evidence as any).missingExpectedEntities).toEqual(expect.arrayContaining(['WebApplication', 'SoftwareApplication']));
    });
});
