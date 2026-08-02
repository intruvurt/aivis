import { beforeEach, describe, expect, it, vi } from 'vitest';

type WorkspaceUsageRow = { workspace_id: string; usage_key: string; period_start: string; period_end: string; used_count: number; limit_count: number; source_plan_key: string | null };
type CreditLedgerRow = { user_id: string; type: string; delta: number; request_id: string | null; stripe_event_id: string | null; metadata?: Record<string, unknown> | null };
type CreditReservationRow = { id: string; user_id: string; amount: number; request_id: string | null; status: string; expires_at: string };
type EvidenceLedgerRow = { workspace_id: string; reservation_key: string; event_type: string; final_cost: number; included_credit_amount?: number; purchased_credit_amount?: number; purchased_credit_reservation_id?: string | null; billing_period: string; source_type: string; quantity: number; multiplier: number; idempotency_key: string; user_id: string; audit_id: string | null; evidence_entry_id: string | null; created_at: string };

const state = vi.hoisted(() => ({
    workspaceUsage: new Map<string, WorkspaceUsageRow>(),
    creditLedger: [] as CreditLedgerRow[],
    creditReservations: [] as CreditReservationRow[],
    evidenceLedger: [] as EvidenceLedgerRow[],
}));

function key(workspaceId: string, usage: string, start: string, end: string) {
    return `${workspaceId}:${usage}:${start}:${end}`;
}

function resetState() {
    state.workspaceUsage.clear();
    state.creditLedger.length = 0;
    state.creditReservations.length = 0;
    state.evidenceLedger.length = 0;
    state.workspaceUsage.set(key('ws-1', 'evidence_credits', '2026-08-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z'), {
        workspace_id: 'ws-1', usage_key: 'evidence_credits', period_start: '2026-08-01T00:00:00.000Z', period_end: '2026-09-01T00:00:00.000Z', used_count: 95, limit_count: 100, source_plan_key: 'alignment',
    });
    state.creditLedger.push({ user_id: 'user-1', type: 'grant', delta: 20, request_id: 'seed-purchased', stripe_event_id: null, metadata: null });
}

const fakeDb = {
    async query(sql: string, params: unknown[] = []) {
        const text = String(sql);
        if (text.includes('SELECT pg_advisory_xact_lock')) return { rows: [] };
        if (text.includes('FROM workspaces w')) return { rows: [{ owner_user_id: 'user-1' }] };
        if (text.includes('FROM subscriptions')) return { rows: [{ workspace_id: 'ws-1', user_id: 'user-1', status: 'active', plan_key: 'alignment', billing_interval: 'monthly', current_period_start: '2026-08-01T00:00:00.000Z', current_period_end: '2026-09-01T00:00:00.000Z', updated_at: '2026-08-02T00:00:00.000Z' }] };
        if (text.includes('FROM one_time_purchases')) return { rows: [] };
        if (text.includes('SELECT tier FROM users')) return { rows: [{ tier: 'alignment' }] };
        if (text.includes('FROM usage_daily')) return { rows: [{ used: 0 }] };
        if (text.includes('SELECT used_count\n       FROM workspace_usage')) {
            const row = state.workspaceUsage.get(key(String(params[0]), String(params[1]), String(params[2]), String(params[3])));
            return { rows: row ? [{ used_count: row.used_count }] : [] };
        }
        if (text.includes('SELECT usage_key, used_count\n       FROM workspace_usage')) {
            const rows = [...state.workspaceUsage.values()].filter((row) => row.workspace_id === String(params[0]) && row.period_start === String(params[1]) && row.period_end === String(params[2]) && row.usage_key.startsWith(String(params[3]).replace('%', ''))).map((row) => ({ usage_key: row.usage_key, used_count: row.used_count }));
            return { rows };
        }
        if (text.includes('INSERT INTO workspace_usage')) {
            const workspaceId = String(params[1]);
            const usage = String(params[2]);
            const start = String(params[3]);
            const end = String(params[4]);
            const used = Number(params[5] || 0);
            const limit = Number(params[6] || 0);
            const sourcePlanKey = params[7] ? String(params[7]) : null;
            const k = key(workspaceId, usage, start, end);
            const current = state.workspaceUsage.get(k) || { workspace_id: workspaceId, usage_key: usage, period_start: start, period_end: end, used_count: 0, limit_count: limit, source_plan_key: sourcePlanKey };
            if (text.includes('used_count = EXCLUDED.used_count')) current.used_count = used;
            else if (text.includes('used_count = workspace_usage.used_count + EXCLUDED.used_count')) current.used_count += used;
            else if (text.includes('used_count = GREATEST(workspace_usage.used_count -')) current.used_count = Math.max(0, current.used_count - Number(params[7] || 0));
            current.limit_count = limit || current.limit_count;
            current.source_plan_key = sourcePlanKey || current.source_plan_key;
            state.workspaceUsage.set(k, current);
            return { rows: [] };
        }
        if (text.includes('SELECT COALESCE(SUM(delta), 0) AS balance')) {
            const userId = String(params[0]);
            const balance = state.creditLedger.filter((row) => row.user_id === userId).reduce((sum, row) => sum + row.delta, 0);
            return { rows: [{ balance, event_count: state.creditLedger.length }] };
        }
        if (text.includes('SELECT credits_remaining FROM scan_pack_credits')) return { rows: [] };
        if (text.includes('SELECT id, amount, status\n       FROM credit_reservations\n      WHERE user_id = $1 AND request_id = $2')) {
            const row = state.creditReservations.find((entry) => entry.user_id === String(params[0]) && entry.request_id === String(params[1]));
            return { rows: row ? [row] : [] };
        }
        if (text.includes('SELECT COALESCE(SUM(amount), 0) AS reserved\n       FROM credit_reservations')) {
            const reserved = state.creditReservations.filter((row) => row.user_id === String(params[0]) && row.status === 'reserved').reduce((sum, row) => sum + row.amount, 0);
            return { rows: [{ reserved }] };
        }
        if (text.includes('INSERT INTO credit_reservations')) {
            state.creditReservations.push({ id: String(params[0]), user_id: String(params[1]), amount: Number(params[2]), request_id: params[3] ? String(params[3]) : null, status: 'reserved', expires_at: new Date().toISOString() });
            return { rows: [] };
        }
        if (text.includes('SELECT id, amount, status\n       FROM credit_reservations\n      WHERE id = $1 AND user_id = $2')) {
            const row = state.creditReservations.find((entry) => entry.id === String(params[0]) && entry.user_id === String(params[1]));
            return { rows: row ? [row] : [] };
        }
        if (text.includes("UPDATE credit_reservations\n        SET status = 'committed'")) {
            const row = state.creditReservations.find((entry) => entry.id === String(params[0]));
            if (row) row.status = 'committed';
            return { rows: [] };
        }
        if (text.includes("UPDATE credit_reservations\n        SET status = 'released'")) {
            const row = state.creditReservations.find((entry) => entry.id === String(params[0]));
            if (row) row.status = 'released';
            return { rows: [] };
        }
        if (text.includes('INSERT INTO credit_ledger')) {
            state.creditLedger.push({ user_id: String(params[0]), type: String(params[1]), delta: Number(params[2]), request_id: params[4] ? String(params[4]) : null, stripe_event_id: params[5] ? String(params[5]) : null, metadata: params[6] ? JSON.parse(String(params[6])) : null });
            return { rows: [{ id: 'credit-ledger-1' }] };
        }
        if (text.includes('INSERT INTO evidence_credit_ledger')) {
            const row: EvidenceLedgerRow = { workspace_id: String(params[0]), user_id: String(params[1]), audit_id: params[2] ? String(params[2]) : null, evidence_entry_id: params[3] ? String(params[3]) : null, event_type: String(params[4]), source_type: String(params[5]), quantity: Number(params[6]), multiplier: Number(params[7]), final_cost: Number(params[8]), included_credit_amount: Number(params[9] || 0), purchased_credit_amount: Number(params[10] || 0), purchased_credit_reservation_id: params[11] ? String(params[11]) : null, funding_source: params[12] ? String(params[12]) : undefined, billing_period: String(params[13]), idempotency_key: String(params[14]), reservation_key: String(params[15]), created_at: new Date().toISOString() };
            const existing = state.evidenceLedger.find((entry) => entry.workspace_id === row.workspace_id && entry.idempotency_key === row.idempotency_key);
            if (existing) return { rows: [] };
            state.evidenceLedger.push(row);
            return { rows: [row] };
        }
        if (text.includes('FROM evidence_credit_ledger\n      WHERE workspace_id = $1 AND idempotency_key = $2')) {
            const row = state.evidenceLedger.find((entry) => entry.workspace_id === String(params[0]) && entry.idempotency_key === String(params[1]));
            return { rows: row ? [row] : [] };
        }
        if (text.includes('FROM evidence_credit_ledger\n      WHERE workspace_id = $1\n        AND reservation_key = $2')) {
            const row = state.evidenceLedger.find((entry) => entry.workspace_id === String(params[0]) && entry.reservation_key === String(params[1]) && entry.event_type === String(params[2]));
            return { rows: row ? [row] : [] };
        }
        if (text.includes('SELECT COALESCE(SUM(COALESCE(r.included_credit_amount, r.final_cost)), 0)::int AS reserved')) {
            const open = state.evidenceLedger.filter((entry) => entry.workspace_id === String(params[0]) && entry.billing_period === String(params[1]) && entry.event_type === 'RESERVE').filter((reserve) => !state.evidenceLedger.some((entry) => entry.workspace_id === reserve.workspace_id && entry.reservation_key === reserve.reservation_key && ['COMMIT', 'RELEASE', 'REFUND'].includes(entry.event_type))).reduce((sum, row) => sum + Number(row.included_credit_amount || row.final_cost), 0);
            return { rows: [{ reserved: open }] };
        }
        if (text.includes('SELECT COUNT(*)::int AS count\n       FROM evidence_credit_ledger r')) return { rows: [{ count: 0 }] };
        if (text.includes('SELECT COUNT(*)::int AS count\n       FROM evidence_credit_ledger\n      WHERE workspace_id = $1\n        AND event_type = \'RESERVE\'')) return { rows: [{ count: 0 }] };
        if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
        return { rows: [] };
    },
    release() { },
};

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({ query: fakeDb.query, connect: async () => fakeDb }),
    executeTransaction: async (fn: (client: typeof fakeDb) => Promise<unknown>) => fn(fakeDb as any),
}));

vi.mock('../services/tenantService.js', () => ({
    ensureDefaultWorkspaceForUser: vi.fn(async () => ({ workspaceId: 'ws-1' })),
}));

import { commitEvidenceCreditReservation, getWorkspaceEntitlements, reserveEvidenceCredits } from '../services/entitlements.js';

describe('evidence credit purchased overflow', () => {
    beforeEach(() => resetState());

    it('uses included credits first, then purchased credits', async () => {
        const reserved = await reserveEvidenceCredits({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-overflow',
            meter: 'image_ocr',
            quantity: 10,
            multiplier: 1,
            finalCost: 10,
            reservationKey: 'overflow-10',
            idempotencyKey: 'overflow-10:reserve',
        });

        expect(reserved.reserveEntry.included_credit_amount).toBe(5);
        expect(reserved.reserveEntry.purchased_credit_amount).toBe(5);
        expect(reserved.reserveEntry.funding_source).toBe('mixed');

        const committed = await commitEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-overflow',
            reservationKey: 'overflow-10',
            evidenceEntryId: 'evidence-overflow',
            idempotencyKey: 'overflow-10:commit',
        });

        expect(committed.entitlements.usedEvidenceCredits).toBe(100);
        expect(committed.entitlements.remainingEvidenceCredits).toBe(0);
        expect(committed.entitlements.purchasedEvidenceCreditsRemaining).toBe(15);
    });
});
