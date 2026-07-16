import { describe, it, expect } from 'vitest';
import { scoreEvidence } from '../scoringEngine.js';
import { computeScoresLegacy } from '../../lib/utils/scoringRecommendations.js';

describe('scoring authority invariant', () => {
    it('canonical scorer exposes methodology version', () => {
        const res = scoreEvidence([] as any);
        expect(res.methodologyVersion).toBe('2026.07');
    });

    it('legacy adapter remains an adapter (function exists)', () => {
        expect(typeof computeScoresLegacy).toBe('function');
    });
});
