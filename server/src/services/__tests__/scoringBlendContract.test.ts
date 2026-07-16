import { describe, it, expect } from 'vitest';
import { computeBlendedAIVisibilityScore } from '../scoringEngine.js';

describe('computeBlendedAIVisibilityScore contract', () => {
    it('returns canonical blended object for positional args', () => {
        const result = computeBlendedAIVisibilityScore(70, null as any);
        expect(result).toMatchObject({
            blended_score: expect.any(Number),
            on_page_score: expect.any(Number),
            blend_applied: expect.any(Boolean),
        });
    });

    it('returns canonical blended object for options object', () => {
        const result = computeBlendedAIVisibilityScore({ on_page_score: 80, divergence: null });
        expect(result).toMatchObject({
            blended_score: expect.any(Number),
            on_page_score: expect.any(Number),
            blend_applied: expect.any(Boolean),
        });
    });
});
