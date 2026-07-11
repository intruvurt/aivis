import { describe, it, expect, vi } from 'vitest';

import { handleInvoicePaid } from '../controllers/paymentController.js';

function createFakeClient() {
    const state = { insertedKeys: new Set<string>() };

    const query = vi.fn(async (sql: string, params?: any[]) => {
        const s = String(sql || '');

        // Simulate lookup of payment by subscription (allow flexible whitespace/newlines)
        if (s.includes('SELECT user_id') && s.includes('tier') && s.includes('FROM payments')) {
            return { rows: [{ user_id: 'user-abc', tier: 'agent_suite_pro' }] };
        }

        // Simulate updates/inserts that are non-critical for this test
        if (s.startsWith('UPDATE payments') || s.startsWith('INSERT INTO stripe_events') || s.startsWith('UPDATE stripe_events') || s.startsWith('SELECT id FROM stripe_events') || s.startsWith('INSERT INTO scan_pack_transactions') || s.startsWith('INSERT INTO scan_pack_credits') || s.startsWith('UPDATE scan_pack_credits') || s.startsWith('INSERT INTO credit_usage_ledger')) {
            return { rows: [] };
        }

        // Simulate credit_ledger insert with ON CONFLICT DO NOTHING semantics
        if (s.includes('INSERT INTO credit_ledger')) {
            const requestId = params?.[4] || null;
            const stripeEventId = params?.[5] || null;
            const key = requestId || stripeEventId || `${params?.[0]}:${params?.[2]}`;
            if (state.insertedKeys.has(key)) {
                return { rows: [] };
            }
            state.insertedKeys.add(key);
            return { rows: [{ id: 'uuid-1' }] };
        }

        return { rows: [] };
    });

    return { query, state };
}

describe('webhook replay invariant', () => {
    it('grants agent-suite renewal credits only once across repeated invoice.paid events', async () => {
        const { query, state } = createFakeClient();
        const client = { query } as any;

        const invoice = {
            id: 'inv_replay_1',
            subscription: 'sub_replay_1',
            billing_reason: 'subscription_cycle',
        } as any;

        // Call handler multiple times, simulating Stripe retry/replay
        for (let i = 0; i < 5; i++) {
            await handleInvoicePaid(invoice, client);
            // eslint-disable-next-line no-console
            console.log(`after call ${i} insertedKeys.size=${state.insertedKeys.size}`);
        }

        // Debug: print all captured SQL calls for diagnosis
        // eslint-disable-next-line no-console
        console.log('DEBUG: captured queries:');
        // eslint-disable-next-line no-console
        query.mock.calls.forEach((c: any[], idx: number) => console.log(idx, String(c[0]).slice(0, 200), c[1]));

        // Ensure we attempted to insert into credit_ledger but only one logical insert succeeded
        const callSummaries = query.mock.calls.map((c: any[]) => ({ sql: String(c[0]).slice(0, 120), params: c[1] }));
        if (state.insertedKeys.size !== 1) {
            throw new Error(`insertedKeys=${Array.from(state.insertedKeys).join(',')} calls=${JSON.stringify(callSummaries, null, 2)}`);
        }
        // Verify the controller queried payments to resolve user/tier
        expect(query.mock.calls.some((c: any[]) => {
            const s = String(c[0] || '');
            return s.includes('SELECT user_id') && s.includes('tier') && s.includes('FROM payments');
        })).toBe(true);
    });
});
