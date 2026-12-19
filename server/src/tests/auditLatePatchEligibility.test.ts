import { describe, it, expect } from 'vitest';
import { patchAuditResult } from '../services/auditLatePatch.js';

function fakeDb(initial: Record<string, unknown>) {
    const updates: Array<{ result: Record<string, unknown>; status: string }> = [];
    const db: any = {
        query: async (sql: string, params: unknown[] = []) => {
            if (/^\s*SELECT result/i.test(sql)) return { rows: [{ result: initial }] };
            if (/^\s*UPDATE audits/i.test(sql)) {
                updates.push({ result: JSON.parse(String(params[0])), status: String(params[1]) });
                return { rows: [] };
            }
            return { rows: [] };
        },
    };
    return { db, updates };
}

const ready = {
    audit_lifecycle: { status: 'ready', citation_basis: 'live_ai_probe' },
    visibility_score_is_preliminary: false,
    answer_presence_status: 'ready',
    recommendations: [{ title: 'Add schema', evidence_ids: ['ev-1'] }],
    visibility_score: 72,
};

describe('late patches re-evaluate sample report eligibility', () => {
    it('records eligibility when a late patch completes the report', async () => {
        const { db, updates } = fakeDb({ ...ready, audit_lifecycle: { status: 'pending' }, answer_presence_status: 'pending' });
        await patchAuditResult('a1', { answer_presence_status: 'ready' }, undefined, db);
        expect(updates).toHaveLength(1);
        const rec = updates[0].result.sample_report_eligibility as any;
        expect(rec.eligible).toBe(true);
        expect(rec.policy_version).toBe('sample-report-eligibility-v1');
        expect(rec.exclusion_reason).toBeNull();
    });

    it('records the exclusion reason when a late patch leaves the report unfinished', async () => {
        const { db, updates } = fakeDb(ready);
        await patchAuditResult('a2', { answer_presence_status: 'failed', audit_lifecycle: { status: 'failed' } }, undefined, db);
        const rec = updates[0].result.sample_report_eligibility as any;
        expect(rec.eligible).toBe(false);
        expect(rec.exclusion_reason).toBe('lifecycle_not_ready');
    });
});
