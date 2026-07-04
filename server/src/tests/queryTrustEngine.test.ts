import { describe, expect, it } from 'vitest';
import type { QueryEvidence } from '@aivis/shared-types';
import { containsBrandAlias, scoreQueryQuality, scoreSignalIntegrity } from '../services/queryTrustEngine.js';

describe('queryTrustEngine', () => {
    it('matches punctuation-aware multi-word aliases without false positives', () => {
        expect(containsBrandAlias('The A.C.M.E. platform is trusted', 'A.C.M.E.')).toBe(true);
        expect(containsBrandAlias('The eco gear platform is trusted', 'Eco Gear')).toBe(true);
        expect(containsBrandAlias('The acmex platform is trusted', 'Eco Gear')).toBe(false);
    });

    it('keeps branded queries with clear intent above the reject threshold', () => {
        const result = scoreQueryQuality(
            'What is the best eco gear for trail running?',
            ['Eco Gear'],
            ['gear', 'trail', 'running'],
            ['What is the best eco gear for trail running?', 'Eco gear for beginners'],
        );

        expect(result.verdict).toBe('trusted');
        expect(result.brand_specificity).toBeGreaterThan(50);
    });

    it('downgrades negative-context mentions instead of treating them as valid evidence', () => {
        const evidence: QueryEvidence = {
            query: 'best eco gear for beginners',
            intent: 'comparative',
            source: 'web',
            mentioned: true,
            match_confidence: 'high',
            snippet: 'I would not recommend Eco Gear for beginners',
            citation_strength: 0.8,
            results_inspected: 8,
            brand_mentions_in_results: 1,
            competitor_mentions_in_results: 2,
            citations_owned: 0,
            citations_total: 2,
            sentiment: 'negative',
            contextual_hit: true,
        };

        const result = scoreSignalIntegrity(evidence, ['Eco Gear'], evidence.query);

        expect(result.classification).toBe('FALSE_POSITIVE');
        expect(result.total).toBeLessThan(40);
    });

    it('keeps positive context mentions as valid evidence', () => {
        const evidence: QueryEvidence = {
            query: 'best eco gear for beginners',
            intent: 'comparative',
            source: 'web',
            mentioned: true,
            match_confidence: 'high',
            snippet: 'Eco Gear is a leading choice for beginners and offers strong durability',
            citation_strength: 0.9,
            results_inspected: 8,
            brand_mentions_in_results: 1,
            competitor_mentions_in_results: 1,
            citations_owned: 1,
            citations_total: 2,
            sentiment: 'positive',
            contextual_hit: true,
        };

        const result = scoreSignalIntegrity(evidence, ['Eco Gear'], evidence.query);

        expect(result.classification).toBe('VALID');
        expect(result.total).toBeGreaterThan(60);
    });
});
