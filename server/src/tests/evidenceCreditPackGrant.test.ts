import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    creditLedger: [] as Array<{ user_id: string; request_id: string | null; delta: number; type: string }>,
    transactions: [] as Array<{ stripe_session_id: string; credits_added: number; pack_key: string }>,
    balances: new Map<string, number>(),
}));

function resetState() {
    state.creditLedger.length = 0;
    state.transactions.length = 0;
    state.balances.clear();
}

const fakeDb = {
    async query(sql: string, params: unknown[] = []) {
        const text = String(sql);
        if (text.includes('SELECT COALESCE(SUM(delta), 0) AS balance')) {
            const balance = state.creditLedger.filter((row) => row.user_id === String(params[0])).reduce((sum, row) => sum + row.delta, 0);
            return { rows: [{ balance, event_count: state.creditLedger.length }] };
        }
        if (text.includes('SELECT credits_remaining FROM scan_pack_credits')) {
            return { rows: [{ credits_remaining: state.balances.get(String(params[0])) || 0 }] };
        }
        if (text.includes('SELECT id FROM credit_ledger WHERE user_id = $1 AND request_id = $2 LIMIT 1')) {
            const row = state.creditLedger.find((entry) => entry.user_id === String(params[0]) && entry.request_id === String(params[1]));
            return { rows: row ? [{ id: 'ledger-1' }] : [] };
        }
        if (text.includes('INSERT INTO scan_pack_transactions')) {
            const existing = state.transactions.find((row) => row.stripe_session_id === String(params[5]));
            if (existing) return { rows: [] };
            state.transactions.push({ stripe_session_id: String(params[5]), credits_added: Number(params[2]), pack_key: String(params[1]) });
            return { rows: [{ id: 'tx-1' }] };
        }
        if (text.includes('INSERT INTO scan_pack_credits')) {
            const userId = String(params[0]);
            const amount = Number(params[1]);
            state.balances.set(userId, (state.balances.get(userId) || 0) + amount);
            return { rows: [] };
        }
        if (text.includes('INSERT INTO credit_ledger')) {
            state.creditLedger.push({ user_id: String(params[0]), request_id: params[4] ? String(params[4]) : null, delta: Number(params[2]), type: String(params[1]) });
            return { rows: [{ id: 'credit-row' }] };
        }
        return { rows: [] };
    },
};

vi.mock('../services/postgresql.js', () => ({
    getPool: () => fakeDb,
    executeTransaction: async (fn: (client: typeof fakeDb) => Promise<unknown>) => fn(fakeDb as any),
}));

vi.mock('../services/notificationService.js', () => ({
    createUserNotification: vi.fn(async () => undefined),
}));

import { grantEvidenceCreditPackFromCheckoutSession } from '../services/scanPackCredits.js';

describe('evidence credit pack grant', () => {
    beforeEach(() => resetState());

    it('grants purchased evidence credits once per Stripe session', async () => {
        const first = await grantEvidenceCreditPackFromCheckoutSession({
            userId: 'user-1',
            packKey: 'evidence_credit_pack_100',
            stripeSessionId: 'cs_test_1',
            stripePaymentIntentId: 'pi_test_1',
        }, fakeDb as any);

        const second = await grantEvidenceCreditPackFromCheckoutSession({
            userId: 'user-1',
            packKey: 'evidence_credit_pack_100',
            stripeSessionId: 'cs_test_1',
            stripePaymentIntentId: 'pi_test_1',
        }, fakeDb as any);

        expect(first.granted).toBe(true);
        expect(first.creditsAdded).toBe(100);
        expect(second.granted).toBe(false);
        expect(second.creditsAdded).toBe(0);
        expect(state.transactions).toHaveLength(1);
    });
});
