import { describe, it, expect } from 'vitest';
import { evaluateSampleReportEligibility as ev, SAMPLE_REPORT_POLICY_VERSION } from '../services/sampleReportEligibility.js';

const NOW = new Date('2026-12-18T00:00:00Z');
const ok = {
    audit_lifecycle: { status: 'ready', citation_basis: 'live_ai_probe' },
    visibility_score_is_preliminary: false,
    answer_presence_status: 'ready',
    recommendations: [{ title: 'Add schema', evidence_ids: ['ev-1'] }],
};

describe('sample report eligibility', () => {
    it('admits a complete, final, evidenced report', () => {
        const r = ev(ok, 72, NOW);
        expect(r).toEqual({ eligible: true, policy_version: SAMPLE_REPORT_POLICY_VERSION, evaluated_at: NOW.toISOString(), exclusion_reason: null });
    });
    it('excludes pending, failed and unavailable lifecycles', () => {
        for (const status of ['pending', 'failed', 'unavailable']) {
            expect(ev({ ...ok, audit_lifecycle: { status } }, 72, NOW).exclusion_reason).toBe('lifecycle_not_ready');
        }
    });
    it('excludes preliminary and unknown-provenance scores', () => {
        expect(ev({ ...ok, visibility_score_is_preliminary: true }, 72, NOW).exclusion_reason).toBe('score_preliminary');
        expect(ev({ ...ok, visibility_score_is_preliminary: undefined }, 72, NOW).exclusion_reason).toBe('score_preliminary');
    });
    it('excludes missing, zero or out-of-range scores', () => {
        for (const s of [0, -1, 101, null, undefined, NaN]) {
            expect(ev(ok, s, NOW).exclusion_reason).toBe('score_unsupported');
        }
    });
    it('excludes failed answer presence unless a live probe measured the basis', () => {
        expect(ev({ ...ok, answer_presence_status: 'failed', audit_lifecycle: { status: 'ready', citation_basis: 'estimated' } }, 72, NOW).exclusion_reason).toBe('answer_presence_failed');
        expect(ev({ ...ok, answer_presence_status: 'failed' }, 72, NOW).eligible).toBe(true);
    });
    it('excludes findings without evidence IDs and empty recommendations', () => {
        expect(ev({ ...ok, recommendations: [] }, 72, NOW).exclusion_reason).toBe('provenance_unverifiable');
        expect(ev({ ...ok, recommendations: [{ title: 'x' }] }, 72, NOW).exclusion_reason).toBe('provenance_unverifiable');
        expect(ev({ ...ok, recommendations: [{ title: 'x', evidence_ids: ['  '] }] }, 72, NOW).exclusion_reason).toBe('provenance_unverifiable');
    });
    it('fails closed on non-object results', () => {
        expect(ev(null, 72, NOW).eligible).toBe(false);
        expect(ev('garbage', 72, NOW).eligible).toBe(false);
    });
});
