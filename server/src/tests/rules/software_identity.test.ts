import { describe, it, expect } from 'vitest';
import { softwareIdentityRule } from '../../services/visibility/evidenceValidation/rules/schemaEntityRules.js';
import type { EvidenceItem } from '../../services/visibility/evidenceValidation/types.js';
import { FindingStatus } from '../../services/visibility/evidenceValidation/types.js';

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

// evaluate() returns FindingRecord[]; each case yields exactly one record.
function evaluateOne(evidence: EvidenceItem[], ctx: any) {
    const records = softwareIdentityRule.evaluate(evidence, ctx) as any[];
    expect(records).toHaveLength(1);
    return records[0];
}

describe('software_identity_missing rule', () => {
    it('is not applicable for non-software industry', () => {
        const d = evaluateOne([makeSchemaEvidence(['Organization'])], { industry: 'restaurant', keywords: [] });
        expect(d.status).toBe(FindingStatus.CONFIRMED);
        expect(d.id).toContain(':NA:');
        expect(d.evidence).toEqual([]);
    });

    it('needs review when no schema evidence was collected', () => {
        const d = evaluateOne([], { industry: 'SaaS', keywords: ['platform'] });
        expect(d.status).toBe(FindingStatus.NEEDS_REVIEW);
        expect(d.confidence).toBe(0);
        expect(d.id).toContain(':NO_EVIDENCE:');
    });

    it('passes when every expected software entity is present', () => {
        const d = evaluateOne(
            [makeSchemaEvidence(['Organization', 'SoftwareApplication', 'WebApplication', 'Product'])],
            { isSoftwareEntity: true },
        );
        expect(d.id).toContain(':OK:');
        expect(d.confidence).toBeGreaterThan(0.9);
    });

    it('flags missing software identity when only Organization is present', () => {
        const d = evaluateOne([makeSchemaEvidence(['Organization'])], { isSoftwareEntity: true });
        expect(d.id).toContain(':MISSING:');
        expect(d.details.missingExpectedEntities).toContain('SoftwareApplication');
        expect(d.details.detectedEntities).toEqual(['Organization']);
    });

    it('lists each missing software entity type', () => {
        const d = evaluateOne([makeSchemaEvidence(['Organization'])], { industry: 'SaaS' });
        expect(d.details.missingExpectedEntities).toEqual(
            expect.arrayContaining(['WebApplication', 'SoftwareApplication', 'Product']),
        );
    });
});
