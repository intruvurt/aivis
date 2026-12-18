import { describe, it, expect } from 'vitest';
import { mapFixPatternRows } from '../services/registryLearningService.js';

describe('fix pattern priors are labelled cross-site', () => {
    it('marks every pattern cross-site and not verified for the domain', () => {
        const out = mapFixPatternRows([
            { issue_signature: 'schema:missing-product', best_patch_type: 'json_ld', success_rate: 0.8123, attempts: 5 },
            { issue_signature: 'meta:no-og', best_patch_type: null, success_rate: '0.6', attempts: '3' },
        ]);
        expect(out).toHaveLength(2);
        for (const p of out) {
            expect(p.scope).toBe('cross_site');
            expect(p.domainVerified).toBe(false);
            expect(p.sourceSites).toBeNull();
        }
    });

    it('keeps the values it already reported', () => {
        const [p] = mapFixPatternRows([
            { issue_signature: 'schema:missing-product', best_patch_type: 'json_ld', success_rate: 0.812345, attempts: 5 },
        ]);
        expect(p).toMatchObject({
            issueSignature: 'schema:missing-product',
            bestPatchType: 'json_ld',
            successRate: 0.8123,
            attempts: 5,
        });
    });

    it('fails closed on empty or odd rows', () => {
        const [p] = mapFixPatternRows([{}]);
        expect(p).toMatchObject({ issueSignature: '', bestPatchType: null, successRate: 0, attempts: 0, scope: 'cross_site' });
        expect(mapFixPatternRows([])).toEqual([]);
    });
});
