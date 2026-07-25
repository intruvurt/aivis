import { describe, it, expect } from 'vitest';
import { computeECSFromVectors } from '../embeddingEnsemble.js';

describe('ECS', () => {
    it('high agreement', () => {
        const vectors = {
            gemini: [1, 0, 0],
            openai: [0.99, 0.01, 0],
            perplexity: [1, 0.02, 0],
        } as Record<string, number[]>;

        const res = computeECSFromVectors(vectors as any);
        // expect high mean and low variance => high consensus
        expect(res.ecsScore).toBeGreaterThan(0.95);
        expect(res.modelsUsed.length).toBeGreaterThan(0);
        for (const v of Object.values(res.modelScores)) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
        }
    });

    it('detects disagreement', () => {
        const vectors = {
            gemini: [1, 0, 0],
            openai: [0, 1, 0],
            perplexity: [0, 0, 1],
        } as Record<string, number[]>;

        const res = computeECSFromVectors(vectors as any);
        expect(res.ecsScore).toBeLessThan(0.5);
    });
});

import { evaluateEmbeddingConsensus } from '../embeddingEnsemble.js';

describe('embeddingEnsemble', () => {
    test('evaluateEmbeddingConsensus respects flag and missing key', async () => {
        process.env.EMBEDDING_ENSEMBLE_ENABLED = 'false';
        const r = await evaluateEmbeddingConsensus({ query: 'test' });
        expect(r.consensusScore).toBe(0);
    });
});
