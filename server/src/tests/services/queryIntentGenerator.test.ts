import { describe, it, expect } from 'vitest';
import { generateQueryCandidates, selectDiverseQueries } from '../../services/queryIntentGenerator.js';

describe('queryIntentGenerator', () => {
    const ctx = {
        entity: 'M3 Mason Mobile Mechanic',
        category: 'mobile mechanic',
        geo: 'Gainesville GA',
        attributes: ['diagnostics', 'brake repair', 'same day service'],
        competitors: ['local mobile mechanics', 'auto repair shops'],
        nicheCategory: 'roadside',
    };

    it('generates candidates across families', () => {
        const candidates = generateQueryCandidates(ctx, { maxCandidates: 40, selectedQueries: 12 });
        const families = new Set(candidates.map((c) => c.family));
        expect(families.has('discovery')).toBe(true);
        expect(families.has('problem')).toBe(true);
        expect(families.has('service_specific')).toBe(true);
        expect(families.has('comparison')).toBe(true);
        expect(families.has('trust')).toBe(true);
        expect(families.has('hidden_entity')).toBe(true);
    });

    it('includes entity and geo grounding', () => {
        const candidates = generateQueryCandidates(ctx, { maxCandidates: 40 });
        const hasEntity = candidates.some((c) => c.query.toLowerCase().includes('m3 mason'));
        const hasGeo = candidates.some((c) => c.query.toLowerCase().includes('gainesville'));
        const hasNiche = candidates.some((c) => c.query.toLowerCase().includes('roadside') || c.query.toLowerCase().includes('on-site'));
        expect(hasEntity).toBe(true);
        expect(hasGeo).toBe(true);
        expect(hasNiche).toBe(true);
    });

    it('selectDiverseQueries reduces duplicates deterministically', () => {
        const candidates = generateQueryCandidates(ctx, { maxCandidates: 50 });
        const sel1 = selectDiverseQueries(candidates, 12);
        const sel2 = selectDiverseQueries(candidates, 12);
        expect(sel1.map((s) => s.query).join('|')).toEqual(sel2.map((s) => s.query).join('|'));
        expect(sel1.length).toBeLessThanOrEqual(12);
        // ensure no exact duplicates
        const uniq = new Set(sel1.map((s) => s.query));
        expect(uniq.size).toEqual(sel1.length);
    });
});
