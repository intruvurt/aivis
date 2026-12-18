import { describe, it, expect } from 'vitest';
import { computeScore, FAMILY_WEIGHT } from '../services/audit/ruleEngine.js';

const SCORED = ['crawlability', 'indexability', 'renderability', 'metadata', 'schema', 'entity', 'content', 'citation', 'trust', 'authority'] as const;

const pass = (family: string, id = `${family}-1`): any => ({
    family, ruleId: id, title: id, description: '', passed: true, severity: 'low',
    scoreImpact: 0, hardBlocker: false, evidenceIds: ['ev'], remediationKey: null,
});
const fail = (family: string, impact: number, id = `${family}-f`): any => ({
    family, ruleId: id, title: id, description: '', passed: false, severity: 'high',
    scoreImpact: -impact, hardBlocker: false, evidenceIds: ['ev'], remediationKey: 'k', gapTitle: id,
});

describe('score coverage (AVS-v3)', () => {
    it('a fully evaluated, fully passing audit still scores 100 at 100% coverage', () => {
        const rules = SCORED.filter((f) => f !== 'authority').map((f) => pass(f));
        const snap = computeScore(rules, [], 0, new Set(['authority'] as any));
        expect(snap.finalScore).toBe(100);
        expect(snap.scoring_coverage?.coverage_pct).toBe(100);
        expect(snap.scoring_coverage?.unverified_families).toEqual([]);
    });

    it('families with no checks earn no points and are marked unverified', () => {
        // Only the schema family ran, and it passed. Previously the other nine
        // families each kept full weight, scoring 100.
        const snap = computeScore([pass('schema')], []);
        expect(snap.finalScore).toBe(FAMILY_WEIGHT.schema);
        expect(snap.scoring_coverage?.coverage_pct).toBe(FAMILY_WEIGHT.schema);
        expect(snap.scoring_coverage?.unverified_families).toEqual(SCORED.filter((f) => f !== 'schema'));
    });

    it('an audit with no checks at all scores 0, not full points', () => {
        const snap = computeScore([], []);
        expect(snap.finalScore).toBe(0);
        expect(snap.scoring_coverage?.coverage_pct).toBe(0);
        expect(snap.scoring_coverage?.unverified_families).toHaveLength(SCORED.length);
    });

    it('excludes a genuinely not-applicable family and normalises the rest', () => {
        const rules = SCORED.filter((f) => f !== 'entity' && f !== 'authority').map((f) => pass(f));
        const snap = computeScore(rules, [], 0, new Set(['entity', 'authority'] as any));
        expect(snap.finalScore).toBe(100);
        expect(snap.scoring_coverage?.applicable_weight).toBe(100 - FAMILY_WEIGHT.entity - FAMILY_WEIGHT.authority);
        expect(snap.scoring_coverage?.not_applicable_families).toEqual(['entity', 'authority']);
    });

    it('a not-applicable family is never counted as unverified', () => {
        const snap = computeScore([pass('schema')], [], 0, new Set(['entity'] as any));
        expect(snap.scoring_coverage?.unverified_families).not.toContain('entity');
    });

    it('failed checks still reduce points in an evaluated family', () => {
        const snap = computeScore([pass('schema'), fail('schema', 6)], [], 0, new Set(['authority'] as any));
        const schemaEarned = FAMILY_WEIGHT.schema - 6;
        const applicable = 100 - FAMILY_WEIGHT.authority;
        // Other families are unverified, so the score is schema's points over applicable weight.
        expect(snap.finalScore).toBeCloseTo((schemaEarned / applicable) * 100, 2);
    });

    it('the ecommerce bonus never enters the score or coverage', () => {
        const snap = computeScore([pass('ecommerce' as any)], [], 0, new Set(['authority'] as any));
        expect(snap.finalScore).toBe(0);
        expect(snap.scoring_coverage?.unverified_families).not.toContain('ecommerce');
    });

    it('is deterministic for identical input', () => {
        const rules = [pass('schema'), fail('trust', 3)];
        const a = JSON.stringify(computeScore(rules, [], 0));
        const b = JSON.stringify(computeScore(rules, [], 0));
        expect(a).toBe(b);
    });
});
