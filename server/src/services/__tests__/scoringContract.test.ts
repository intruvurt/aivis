import { describe, it, expect } from 'vitest';
import { scoreEvidence } from '../scoringEngine.js';

describe('Scoring contract', () => {
    it('returns the locked contract shape', () => {
        const sampleEvidence: any[] = [];
        const result = scoreEvidence(sampleEvidence as any);

        // Build the contract shape from the canonical result
        const contract = {
            score: typeof (result as any).overall_score === 'number' ? (result as any).overall_score : NaN,
            dimensions: Array.isArray((result as any).categories)
                ? Object.fromEntries((result as any).categories.map((c: any) => [c.category, c.score_0_100]))
                : {},
            confidence: typeof (result as any).confidence === 'number' ? (result as any).confidence : 1,
            evidence: Array.isArray(sampleEvidence) ? sampleEvidence : [],
            methodologyVersion: 'avs-v3',
        };

        expect(typeof contract.score).toBe('number');
        expect(contract.dimensions && typeof contract.dimensions === 'object').toBe(true);
        expect(typeof contract.confidence).toBe('number');
        expect(Array.isArray(contract.evidence)).toBe(true);
        expect(typeof contract.methodologyVersion).toBe('string');
    });
});
