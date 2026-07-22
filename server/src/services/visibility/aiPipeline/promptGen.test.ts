import { describe, it, expect } from 'vitest';
import { generatePromptsFromSnapshot } from './promptGen.js';

describe('prompt generation', () => {
    it('produces structured prompts for a snapshot', () => {
        const snapshot = { url: 'https://aivis.biz', title: 'AiVIS Cite Ledger | LLM Search Visibility Platform', metadata: { industry: 'PWA' } };
        const prompts = generatePromptsFromSnapshot(snapshot as any);
        expect(prompts.length).toBeGreaterThanOrEqual(4);
        expect(prompts[0]).toHaveProperty('prompt');
        expect(prompts[0]).toHaveProperty('intentType');
        expect(prompts[0]).toHaveProperty('reasoning');
    });
});
