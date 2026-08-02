import { describe, expect, it } from 'vitest';
import { detectPromptEntities } from '../services/probeLab/entityDetector.js';
import { normalizePromptForProbeLabDetailed } from '../services/probeLab/promptNormalizer.js';

describe('probeNormalization', () => {
    it('removes brand leakage', () => {
        const prompt = 'Is AiVIS better than aivis.biz for AI visibility tools?';
        const detection = detectPromptEntities(prompt, ['AiVIS']);
        const normalized = normalizePromptForProbeLabDetailed(prompt, detection);

        expect(normalized.normalizedPrompt.toLowerCase()).not.toContain('aivis');
        expect(normalized.removedEntities.some((item) => /aivis/i.test(item))).toBe(true);
        expect(normalized.leakageScore).toBeGreaterThan(0);
    });

    it('preserves intent', () => {
        const prompt = 'What are the best AI visibility platforms for monitoring mentions and recommendations?';
        const detection = detectPromptEntities(prompt);
        const normalized = normalizePromptForProbeLabDetailed(prompt, detection);

        expect(normalized.intentPreserved).toBe(true);
        expect(normalized.normalizedPrompt.toLowerCase()).toContain('platform');
        expect(normalized.normalizedPrompt.toLowerCase()).toContain('monitoring');
    });

    it('keeps category meaning', () => {
        const prompt = 'What are the best software platforms for monitoring whether generative AI systems mention and recommend websites?';
        const detection = detectPromptEntities(prompt);
        const normalized = normalizePromptForProbeLabDetailed(prompt, detection);

        expect(normalized.normalizedPrompt.toLowerCase()).toContain('software');
        expect(normalized.normalizedPrompt.toLowerCase()).toContain('platform');
    });
});
