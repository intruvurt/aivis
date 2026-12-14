import { describe, expect, it } from 'vitest';
import { computeScore, type RuleResult } from '../services/audit/ruleEngine.js';

const au = (ruleId: string, passed: boolean, evidenceIds: string[]): RuleResult => ({
  family: 'authority', ruleId, title: ruleId, description: '', passed, severity: 'medium',
  scoreImpact: 0, hardBlocker: false, evidenceIds, remediationKey: null,
});

describe('authority family is evidence-only', () => {
  it('gives no authority when KG/SERP data is unavailable (rules pass with no evidence)', () => {
    const s = computeScore([au('AU01', true, []), au('AU02', true, []), au('AU03', true, []), au('AU04', true, [])]);
    expect(s.familyScores.authority).toBe(0);
    expect(s.authority_score).toBe(0);
  });
  it('earns the verified share of rule weight', () => {
    // AU04 (weight 6 of 21) verified by link_profile evidence; the rest unmeasured.
    const s = computeScore([au('AU01', true, []), au('AU02', true, []), au('AU03', true, []), au('AU04', true, ['EV-link'])]);
    expect(s.familyScores.authority).toBeCloseTo(12 * 6 / 21, 1);
  });
  it('gives full authority only when every rule passed on evidence', () => {
    const s = computeScore(['AU01', 'AU02', 'AU03', 'AU04'].map((id) => au(id, true, [`EV-${id}`])));
    expect(s.authority_score).toBe(100);
  });
});
