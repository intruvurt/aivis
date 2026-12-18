import { describe, it, expect } from 'vitest';
import { summarizeScoringCoverage } from '../components/scoring/ScoringCoverageNote';

describe('scoring coverage note', () => {
    it('says a fully checked score is complete', () => {
        const s = summarizeScoringCoverage({ coverage_pct: 100, evaluated_weight: 100, applicable_weight: 100, unverified_dimensions: [] });
        expect(s.complete).toBe(true);
        expect(s.headline).toBe('Checks cover 100% of the score');
    });

    it('names unverified dimensions and does not call them passed', () => {
        const s = summarizeScoringCoverage({ coverage_pct: 60, evaluated_weight: 60, applicable_weight: 100, unverified_dimensions: ['Authority & E-E-A-T', 'Content Depth'] });
        expect(s.complete).toBe(false);
        expect(s.detail).toBe('Not checked, so not counted as passed: Authority & E-E-A-T, Content Depth.');
    });

    it('is not complete when coverage is below 100 even with no names', () => {
        const s = summarizeScoringCoverage({ coverage_pct: 90, evaluated_weight: 90, applicable_weight: 100 });
        expect(s.complete).toBe(false);
        expect(s.detail).toMatch(/Some checks did not run/);
    });

    it('clamps and rounds bad coverage values', () => {
        expect(summarizeScoringCoverage({ coverage_pct: 59.6, evaluated_weight: 0, applicable_weight: 100 }).headline).toBe('Checks cover 60% of the score');
        expect(summarizeScoringCoverage({ coverage_pct: 140, evaluated_weight: 0, applicable_weight: 100 }).headline).toBe('Checks cover 100% of the score');
        expect(summarizeScoringCoverage({ coverage_pct: Number.NaN, evaluated_weight: 0, applicable_weight: 0 }).headline).toBe('Checks cover 0% of the score');
    });
});
