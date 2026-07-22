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
import { computeECSFromVectors, evaluateEmbeddingConsensus } from '../../embeddingEnsemble';

describe('embeddingEnsemble', () => {
    test('computeECSFromVectors identical vectors', () => {
        const v = [1, 0, 0, 0];
        const set = { gemini: v, perplexity: v, nemotron: v, openai: v } as any;
        const r = computeECSFromVectors(set);
        expect(r.consensusScore).toBeGreaterThan(0.9);
        expect(Object.keys(r.modelScores).length).toBe(4);
    });

    test('computeECSFromVectors divergent vectors', () => {
        const set = { gemini: [1, 0, 0], perplexity: [-1, 0, 0], nemotron: [0, 1, 0], openai: [0, -1, 0] } as any;
        const r = computeECSFromVectors(set);
        expect(r.consensusScore).toBeLessThan(0.6);
    });

    test('evaluateEmbeddingConsensus respects flag and missing key', async () => {
        process.env.EMBEDDING_ENSEMBLE_ENABLED = 'false';
        const r = await evaluateEmbeddingConsensus({ query: 'test' });
        expect(r.consensusScore).toBe(0);
    });
});
