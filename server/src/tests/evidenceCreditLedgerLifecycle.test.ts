import { beforeEach, describe, expect, it, vi } from 'vitest';

type UserRow = { id: string; tier: string };
type WorkspaceRow = { id: string; organization_id: string; created_by_user_id: string };
type OrganizationRow = { id: string; owner_user_id: string };
type SubscriptionRow = {
    user_id: string;
    workspace_id: string | null;
    status: string;
    plan_key: string;
    billing_interval: string;
    current_period_start: string;
    current_period_end: string;
    updated_at: string;
    stripe_customer_id?: string | null;
    stripe_subscription_id?: string | null;
    stripe_price_id?: string | null;
    price_id?: string | null;
    cancel_at_period_end?: boolean;
    trial_end?: string | null;
};
type WorkspaceUsageRow = {
    workspace_id: string;
    usage_key: string;
    period_start: string;
    period_end: string;
    used_count: number;
    limit_count: number;
    source_plan_key: string | null;
};
type EvidenceLedgerRow = {
    id: string;
    workspace_id: string;
    user_id: string;
    audit_id: string | null;
    evidence_entry_id: string | null;
    event_type: 'RESERVE' | 'COMMIT' | 'RELEASE' | 'REFUND' | 'ADJUSTMENT';
    source_type: 'HTML_EXTRACTION' | 'IMAGE_OCR' | 'PDF_PAGE' | 'VIDEO_MINUTE' | 'AUDIO_TRANSCRIPT';
    quantity: number;
    multiplier: number;
    final_cost: number;
    included_credit_amount?: number;
    purchased_credit_amount?: number;
    purchased_credit_reservation_id?: string | null;
    funding_source?: string;
    billing_period: string;
    idempotency_key: string;
    reservation_key: string;
    created_at: string;
};

const state = vi.hoisted(() => ({
    users: new Map<string, UserRow>(),
    organizations: new Map<string, OrganizationRow>(),
    workspaces: new Map<string, WorkspaceRow>(),
    subscriptions: new Map<string, SubscriptionRow>(),
    usageDaily: [] as Array<{ user_id: string; date: string; requests: number }>,
    workspaceUsage: new Map<string, WorkspaceUsageRow>(),
    evidenceLedger: [] as EvidenceLedgerRow[],
}));

function resetState(planKey: 'starter' | 'alignment' | 'signal' = 'alignment') {
    state.users.clear();
    state.organizations.clear();
    state.workspaces.clear();
    state.subscriptions.clear();
    state.usageDaily.length = 0;
    state.workspaceUsage.clear();
    state.evidenceLedger.length = 0;

    state.users.set('user-1', { id: 'user-1', tier: planKey });
    state.organizations.set('org-1', { id: 'org-1', owner_user_id: 'user-1' });
    state.workspaces.set('ws-1', { id: 'ws-1', organization_id: 'org-1', created_by_user_id: 'user-1' });
    state.subscriptions.set('sub-1', {
        user_id: 'user-1',
        workspace_id: 'ws-1',
        status: 'active',
        plan_key: planKey,
        billing_interval: 'monthly',
        current_period_start: '2026-08-01T00:00:00.000Z',
        current_period_end: '2026-09-01T00:00:00.000Z',
        updated_at: '2026-08-02T00:00:00.000Z',
        stripe_customer_id: 'cus_1',
        stripe_subscription_id: 'sub_1',
        stripe_price_id: 'price_1',
        price_id: 'price_1',
        cancel_at_period_end: false,
        trial_end: null,
    });
}

function usageKey(workspaceId: string, usage: string, periodStart: string, periodEnd: string) {
    return `${workspaceId}::${usage}::${periodStart}::${periodEnd}`;
}

const fakeDb = {
    async query(sql: string, params: unknown[] = []) {
        const text = String(sql);

        if (text.includes('SELECT pg_advisory_xact_lock')) {
            return { rows: [] };
        }

        if (text.includes('SELECT COALESCE(o.owner_user_id, w.created_by_user_id) AS owner_user_id')) {
            const workspace = state.workspaces.get(String(params[0]));
            const org = workspace ? state.organizations.get(workspace.organization_id) : null;
            return { rows: org ? [{ owner_user_id: org.owner_user_id }] : [] };
        }

        if (text.includes('SELECT *\n     FROM subscriptions')) {
            const workspaceId = String(params[0]);
            const ownerUserId = String(params[1]);
            const sub = [...state.subscriptions.values()].find((row) =>
                (row.workspace_id === workspaceId || (row.workspace_id === null && row.user_id === ownerUserId)) &&
                ['active', 'trialing', 'past_due'].includes(row.status),
            );
            return { rows: sub ? [sub] : [] };
        }

        if (text.includes('SELECT *\n     FROM one_time_purchases')) {
            return { rows: [] };
        }

        if (text.includes('SELECT tier FROM users WHERE id = $1 LIMIT 1')) {
            const user = state.users.get(String(params[0]));
            return { rows: user ? [{ tier: user.tier }] : [] };
        }

        if (text.includes('SELECT COALESCE(SUM(requests), 0)::int AS used')) {
            const userId = String(params[0]);
            const used = state.usageDaily.filter((row) => row.user_id === userId).reduce((sum, row) => sum + row.requests, 0);
            return { rows: [{ used }] };
        }

        if (text.includes('SELECT used_count\n       FROM workspace_usage')) {
            const key = usageKey(String(params[0]), String(params[1]), String(params[2]), String(params[3]));
            const row = state.workspaceUsage.get(key);
            return { rows: row ? [{ used_count: row.used_count }] : [] };
        }

        if (text.includes('SELECT usage_key, used_count\n       FROM workspace_usage')) {
            const workspaceId = String(params[0]);
            const periodStart = String(params[1]);
            const periodEnd = String(params[2]);
            const prefix = String(params[3]).replace('%', '');
            const rows = [...state.workspaceUsage.values()]
                .filter((row) => row.workspace_id === workspaceId && row.period_start === periodStart && row.period_end === periodEnd && row.usage_key.startsWith(prefix))
                .map((row) => ({ usage_key: row.usage_key, used_count: row.used_count }));
            return { rows };
        }

        if (text.includes('INSERT INTO workspace_usage')) {
            const workspaceId = String(params[1]);
            const usage = String(params[2]);
            const periodStart = String(params[3]);
            const periodEnd = String(params[4]);
            const usedCount = Number(params[5] || 0);
            const limitCount = Number(params[6] || 0);
            const sourcePlanKey = params[7] ? String(params[7]) : null;
            const key = usageKey(workspaceId, usage, periodStart, periodEnd);
            const current = state.workspaceUsage.get(key) || {
                workspace_id: workspaceId,
                usage_key: usage,
                period_start: periodStart,
                period_end: periodEnd,
                used_count: 0,
                limit_count: limitCount,
                source_plan_key: sourcePlanKey,
            };

            if (text.includes('used_count = EXCLUDED.used_count')) {
                current.used_count = usedCount;
            } else if (text.includes('used_count = workspace_usage.used_count + EXCLUDED.used_count')) {
                current.used_count += usedCount;
            } else if (text.includes('used_count = GREATEST(workspace_usage.used_count -')) {
                const decrement = Number(params[7] || 0);
                current.used_count = Math.max(0, current.used_count - decrement);
            }

            current.limit_count = limitCount || current.limit_count;
            current.source_plan_key = sourcePlanKey || current.source_plan_key;
            state.workspaceUsage.set(key, current);
            return { rows: [] };
        }

        if (text.includes('INSERT INTO evidence_credit_ledger')) {
            const row: EvidenceLedgerRow = {
                id: `ledger-${state.evidenceLedger.length + 1}`,
                workspace_id: String(params[0]),
                user_id: String(params[1]),
                audit_id: params[2] ? String(params[2]) : null,
                evidence_entry_id: params[3] ? String(params[3]) : null,
                event_type: String(params[4]) as EvidenceLedgerRow['event_type'],
                source_type: String(params[5]) as EvidenceLedgerRow['source_type'],
                quantity: Number(params[6]),
                multiplier: Number(params[7]),
                final_cost: Number(params[8]),
                included_credit_amount: Number(params[9] || 0),
                purchased_credit_amount: Number(params[10] || 0),
                purchased_credit_reservation_id: params[11] ? String(params[11]) : null,
                funding_source: params[12] ? String(params[12]) : undefined,
                billing_period: String(params[13]),
                idempotency_key: String(params[14]),
                reservation_key: String(params[15]),
                created_at: new Date().toISOString(),
            };
            const existing = state.evidenceLedger.find((entry) => entry.workspace_id === row.workspace_id && entry.idempotency_key === row.idempotency_key);
            if (existing) return { rows: [] };
            state.evidenceLedger.push(row);
            return { rows: [row] };
        }

        if (text.includes('SELECT *\n       FROM evidence_credit_ledger\n      WHERE workspace_id = $1 AND idempotency_key = $2')) {
            const row = state.evidenceLedger.find((entry) => entry.workspace_id === String(params[0]) && entry.idempotency_key === String(params[1]));
            return { rows: row ? [row] : [] };
        }

        if (text.includes('SELECT *\n       FROM evidence_credit_ledger\n      WHERE workspace_id = $1\n        AND reservation_key = $2')) {
            const row = state.evidenceLedger.find((entry) => entry.workspace_id === String(params[0]) && entry.reservation_key === String(params[1]) && entry.event_type === String(params[2]));
            return { rows: row ? [row] : [] };
        }

        if (text.includes('SELECT COALESCE(SUM(r.final_cost), 0)::int AS reserved')) {
            const workspaceId = String(params[0]);
            const billingPeriod = String(params[1]);
            const openReserveTotal = state.evidenceLedger
                .filter((entry) => entry.workspace_id === workspaceId && entry.billing_period === billingPeriod && entry.event_type === 'RESERVE')
                .filter((reserve) => !state.evidenceLedger.some((entry) => entry.workspace_id === workspaceId && entry.reservation_key === reserve.reservation_key && ['COMMIT', 'RELEASE', 'REFUND'].includes(entry.event_type)))
                .reduce((sum, entry) => sum + entry.final_cost, 0);
            return { rows: [{ reserved: openReserveTotal }] };
        }

        if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') {
            return { rows: [] };
        }

        return { rows: [] };
    },
    release() { },
};

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: fakeDb.query,
        connect: async () => fakeDb,
    }),
    executeTransaction: async (fn: (client: typeof fakeDb) => Promise<unknown>) => fn(fakeDb as any),
}));

vi.mock('../services/tenantService.js', () => ({
    ensureDefaultWorkspaceForUser: vi.fn(async () => ({ workspaceId: 'ws-1' })),
}));

import {
    commitEvidenceCreditReservation,
    getWorkspaceEntitlements,
    releaseEvidenceCreditReservation,
    reserveEvidenceCredits,
} from '../services/entitlements.js';

describe('evidence credit ledger lifecycle', () => {
    beforeEach(() => {
        resetState('alignment');
    });

    it('reserves and commits 10 image credits', async () => {
        const reserved = await reserveEvidenceCredits({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-1',
            meter: 'image_ocr',
            quantity: 10,
            multiplier: 1,
            finalCost: 10,
            reservationKey: 'img-10',
            idempotencyKey: 'img-10:reserve',
        });
        const committed = await commitEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-1',
            reservationKey: reserved.reservationKey,
            evidenceEntryId: 'evidence-1',
            idempotencyKey: 'img-10:commit',
        });

        expect(reserved.reserveEntry.event_type).toBe('RESERVE');
        expect(committed.commitEntry.event_type).toBe('COMMIT');
        expect(committed.commitEntry.final_cost).toBe(10);
        expect(committed.entitlements.usedEvidenceCredits).toBe(10);
        expect(committed.entitlements.evidenceUsageBreakdown.image_ocr).toBe(10);
    });

    it('consumes 40 credits for a 20-page PDF extraction', async () => {
        const reserved = await reserveEvidenceCredits({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-pdf',
            meter: 'pdf_page',
            quantity: 20,
            multiplier: 2,
            finalCost: 40,
            reservationKey: 'pdf-20',
            idempotencyKey: 'pdf-20:reserve',
        });
        const committed = await commitEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-pdf',
            reservationKey: reserved.reservationKey,
            evidenceEntryId: 'evidence-pdf',
            idempotencyKey: 'pdf-20:commit',
        });

        expect(committed.commitEntry.final_cost).toBe(40);
        expect(committed.entitlements.usedEvidenceCredits).toBe(40);
        expect(committed.entitlements.evidenceUsageBreakdown.pdf_page).toBe(20);
    });

    it('consumes 75 credits for a 15-minute video extraction', async () => {
        const reserved = await reserveEvidenceCredits({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-video',
            meter: 'video_minute',
            quantity: 15,
            multiplier: 5,
            finalCost: 75,
            reservationKey: 'video-15',
            idempotencyKey: 'video-15:reserve',
        });
        const committed = await commitEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-video',
            reservationKey: reserved.reservationKey,
            evidenceEntryId: 'evidence-video',
            idempotencyKey: 'video-15:commit',
        });

        expect(committed.commitEntry.final_cost).toBe(75);
        expect(committed.entitlements.usedEvidenceCredits).toBe(75);
        expect(committed.entitlements.evidenceUsageBreakdown.video_minute).toBe(15);
    });

    it('releases a failed reservation with net usage 0', async () => {
        const reserved = await reserveEvidenceCredits({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-fail',
            meter: 'image_ocr',
            quantity: 10,
            multiplier: 1,
            finalCost: 10,
            reservationKey: 'fail-10',
            idempotencyKey: 'fail-10:reserve',
        });
        const released = await releaseEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-fail',
            reservationKey: reserved.reservationKey,
            idempotencyKey: 'fail-10:release',
            eventType: 'RELEASE',
        });

        const entitlements = await getWorkspaceEntitlements('ws-1');
        expect(released.releaseEntry.event_type).toBe('RELEASE');
        expect(entitlements.usedEvidenceCredits).toBe(0);
        expect(entitlements.remainingEvidenceCredits).toBe(entitlements.evidenceCreditLimit);

        await expect(
            commitEvidenceCreditReservation({
                workspaceId: 'ws-1',
                userId: 'user-1',
                auditId: 'audit-fail',
                reservationKey: reserved.reservationKey,
                evidenceEntryId: 'evidence-fail',
                idempotencyKey: 'fail-10:commit-after-release',
            }),
        ).rejects.toThrow(/released/i);
    });

    it('does not double-charge duplicate commit execution', async () => {
        await reserveEvidenceCredits({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-dup',
            meter: 'image_ocr',
            quantity: 5,
            multiplier: 1,
            finalCost: 5,
            reservationKey: 'dup-5',
            idempotencyKey: 'dup-5:reserve',
        });

        await commitEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-dup',
            reservationKey: 'dup-5',
            evidenceEntryId: 'evidence-dup',
            idempotencyKey: 'dup-5:commit',
        });
        await commitEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-dup',
            reservationKey: 'dup-5',
            evidenceEntryId: 'evidence-dup',
            idempotencyKey: 'dup-5:commit',
        });

        const entitlements = await getWorkspaceEntitlements('ws-1');
        expect(entitlements.usedEvidenceCredits).toBe(5);
        expect(state.evidenceLedger.filter((row) => row.reservation_key === 'dup-5').length).toBe(2);
    });

    it('treats refunded reservations as terminal', async () => {
        await reserveEvidenceCredits({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-refund',
            meter: 'image_ocr',
            quantity: 3,
            multiplier: 1,
            finalCost: 3,
            reservationKey: 'refund-3',
            idempotencyKey: 'refund-3:reserve',
        });
        await commitEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-refund',
            reservationKey: 'refund-3',
            evidenceEntryId: 'evidence-refund',
            idempotencyKey: 'refund-3:commit',
        });
        await releaseEvidenceCreditReservation({
            workspaceId: 'ws-1',
            userId: 'user-1',
            auditId: 'audit-refund',
            reservationKey: 'refund-3',
            evidenceEntryId: 'evidence-refund',
            idempotencyKey: 'refund-3:refund',
            eventType: 'REFUND',
        });

        await expect(
            reserveEvidenceCredits({
                workspaceId: 'ws-1',
                userId: 'user-1',
                auditId: 'audit-refund',
                meter: 'image_ocr',
                quantity: 3,
                multiplier: 1,
                finalCost: 3,
                reservationKey: 'refund-3',
                idempotencyKey: 'refund-3:reserve:retry',
            }),
        ).rejects.toThrow(/closed after refund/i);
    });
});
