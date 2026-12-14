import { describe, expect, it } from 'vitest';
import type { QueryEvidence } from '@aivis/shared-types';
import { containsBrandAlias, scoreAudit, scoreQueryQuality, scoreSignalIntegrity } from '../services/queryTrustEngine.js';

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

describe('QTE agrees with Answer Presence on confirmed model mentions', () => {
    const queries = [
        { text: 'best tools to audit ai citations for agencies', intent: 'intent' },
        { text: 'how to check if chatgpt cites my website', intent: 'intent' },
        { text: 'acme cite ledger reviews', intent: 'direct' },
    ];
    // Shape produced by answerPresenceService for an OpenRouter model probe:
    // verified name match, no SERP/citation data, neutral factual tone.
    const modelRow = (query: string, snippet: string) =>
        ({
            query,
            intent: 'intent',
            source: 'ai_simulation',
            presence_layer: 'model',
            mentioned: true,
            match_confidence: 'exact',
            match_method: 'fuzzy',
            snippet,
            citation_strength: 0.33,
            results_inspected: 3,
            brand_mentions_in_results: 1,
            competitor_mentions_in_results: 0,
            citations_owned: 0,
            citations_total: 0,
        }) as unknown as QueryEvidence;

    it('counts exact, non-negative name matches as verified (was 0 of 3)', () => {
        const evidence = [
            modelRow(queries[0].text, 'Popular options include Acme Cite Ledger, which audits how AI answers cite sites.'),
            modelRow(queries[1].text, 'You can use Acme Cite Ledger to see whether ChatGPT cites your website.'),
            modelRow(queries[2].text, 'Acme Cite Ledger is an AI citation audit platform.'),
        ];
        const r = scoreAudit(queries, evidence, ['acme cite ledger'], ['software']);
        expect(r.signal_integrity_scores.every((s) => s.classification === 'VALID')).toBe(true);
        expect(r.audit_confidence.human_readable).toContain('3 of 3 mentions verified');
    });

    it('still rejects negatively framed mentions and reports the gap', () => {
        const evidence = [
            modelRow(queries[0].text, 'I would avoid Acme Cite Ledger; it fails to track Perplexity.'),
            modelRow(queries[1].text, 'Acme Cite Ledger can check whether ChatGPT cites your website.'),
        ];
        const r = scoreAudit(queries, evidence, ['acme cite ledger'], ['software']);
        expect(r.signal_integrity_scores[0].classification).not.toBe('VALID');
        expect(r.signal_integrity_scores[1].classification).toBe('VALID');
        expect(r.audit_confidence.human_readable).toContain('1 of 2 mentions verified');
    });

    it('scores each evidence row against its own query, not the query at the same index', () => {
        const evidence = [modelRow(queries[2].text, 'Acme Cite Ledger reviews are mostly about its audit reports.')];
        const r = scoreAudit(queries, evidence, ['acme cite ledger'], ['software']);
        expect(r.signal_integrity_scores[0].context_match).toBeGreaterThan(0);
    });
});
