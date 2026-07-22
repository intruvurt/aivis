import { computeECSFromVectors } from '../src/services/embeddingEnsemble';

describe('ECS computation', () => {
    test('identical vectors => high consensus', () => {
        const v = [1, 0, 0, 0];
        const set = { gemini: v, openai: v, perplexity: v, nemotron: v };
        const res = computeECSFromVectors(set as any);
        expect(res.consensusScore).toBeGreaterThan(0.9);
    });

    test('divergent vectors => low consensus', () => {
        const set = { gemini: [1, 0, 0], openai: [-1, 0, 0], perplexity: [0, 1, 0], nemotron: [0, -1, 0] };
        const res = computeECSFromVectors(set as any);
        expect(res.consensusScore).toBeLessThan(0.6);
    });
});
