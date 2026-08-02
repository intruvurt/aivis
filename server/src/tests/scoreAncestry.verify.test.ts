import { describe, expect, it } from 'vitest';
import {
    buildScoreAncestry,
    verifyScoreAncestry,
    type ScoreAncestry,
} from '../services/scoreAncestry.js';

function makeFixture() {
    const analyzedAt = '2026-08-02T14:00:00.000Z';
    const evidenceBundle = [{ id: 'ev-1', finding: 'schema present' }];
    const sourceSnapshot = {
        url: 'https://example.com',
        snapshot: { html: '<html>example</html>' },
        analyzed_at: analyzedAt,
    };

    const ancestry = buildScoreAncestry(
        {
            audit_id: 'audit-verify-1',
            analyzed_at: analyzedAt,
            evidence: evidenceBundle,
            snapshot: sourceSnapshot.snapshot,
            url: sourceSnapshot.url,
            overall_score: 71,
            calculation_version: 'v1',
            model_version: 'gemini-x',
            pipeline_version: 'v1',
            signal_provenance: {
                extraction_methods: [{ source: 'playwright' }],
            },
        },
        analyzedAt,
    ) as ScoreAncestry;

    return {
        ancestry,
        evidenceBundle,
        sourceSnapshot,
        score: 71,
    };
}

describe('verifyScoreAncestry', () => {
    it('returns PASS when score ancestry is deterministic and unchanged', () => {
        const fixture = makeFixture();

        const result = verifyScoreAncestry({
            ancestry: fixture.ancestry,
            score: fixture.score,
            evidenceBundle: fixture.evidenceBundle,
            sourceSnapshot: fixture.sourceSnapshot,
        });

        expect(result).toBe('PASS');
    });

    it('returns PROVENANCE_INVALID when evidence content is modified', () => {
        const fixture = makeFixture();

        const result = verifyScoreAncestry({
            ancestry: fixture.ancestry,
            score: fixture.score,
            evidenceBundle: [{ id: 'ev-1', finding: 'schema missing' }],
            sourceSnapshot: fixture.sourceSnapshot,
        });

        expect(result).toBe('PROVENANCE_INVALID');
    });

    it('returns PROVENANCE_INVALID when source snapshot timestamp is modified', () => {
        const fixture = makeFixture();

        const result = verifyScoreAncestry({
            ancestry: fixture.ancestry,
            score: fixture.score,
            evidenceBundle: fixture.evidenceBundle,
            sourceSnapshot: {
                ...fixture.sourceSnapshot,
                analyzed_at: '2026-08-02T14:00:01.000Z',
            },
        });

        expect(result).toBe('PROVENANCE_INVALID');
    });

    it('returns PROVENANCE_INVALID when model version is modified in ancestry metadata', () => {
        const fixture = makeFixture();

        const result = verifyScoreAncestry({
            ancestry: {
                ...fixture.ancestry,
                model_version: 'gemini-y',
            },
            score: fixture.score,
            evidenceBundle: fixture.evidenceBundle,
            sourceSnapshot: fixture.sourceSnapshot,
        });

        expect(result).toBe('PROVENANCE_INVALID');
    });

    it('returns PROVENANCE_INVALID when score input is modified', () => {
        const fixture = makeFixture();

        const result = verifyScoreAncestry({
            ancestry: fixture.ancestry,
            score: 73,
            evidenceBundle: fixture.evidenceBundle,
            sourceSnapshot: fixture.sourceSnapshot,
        });

        expect(result).toBe('PROVENANCE_INVALID');
    });
});
