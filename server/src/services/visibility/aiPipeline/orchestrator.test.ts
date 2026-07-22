import { describe, it, expect } from 'vitest';
import { runAIPipeline } from './orchestrator.js';

describe('AI pipeline orchestrator', () => {
    it('runs end-to-end on a simple audit snapshot', async () => {
        const snapshot = {
            url: 'https://aivis.biz',
            title: 'AiVIS AI Visibility Platform',
            html: '<html><head><title>AiVIS AI Visibility Platform</title></head><body>AiVIS monitors AI mentions</body></html>',
            metadata: { keywords: ['AI visibility', 'citation'] },
            technical: { status: 200 },
        };

        const res = await runAIPipeline(snapshot as any);
        expect(res.prompts.length).toBeGreaterThan(0);
        expect(res.entityGraph).toBeTruthy();
        expect(Array.isArray(res.citationEvaluations)).toBe(true);
        expect(Array.isArray(res.finalScores)).toBe(true);
        // At least one final score should be citation_confirmed or entity_mentioned_only
        const verdicts = res.finalScores.map(s => s.verdict);
        expect(verdicts.some(v => ['citation_confirmed', 'entity_mentioned_only'].includes(v))).toBe(true);
    });
});
