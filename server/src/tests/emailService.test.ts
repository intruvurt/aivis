import { beforeEach, describe, expect, it, vi } from 'vitest';

// emailService reads RESEND_API_KEY at import time; without a valid-looking
// key it logs to console instead of calling the (mocked) HTTP client.
vi.hoisted(() => {
    process.env.RESEND_API_KEY = 're_test_key_for_vitest';
});

vi.mock('../lib/httpClient.js', () => ({
    default: vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({ id: 'resend-email-1' }),
    })),
}));

import { sendEmailIfNotSent } from '../services/emailService.js';
import httpFetch from '../lib/httpClient.js';

describe('emailService billing email idempotency', () => {
    let state: Record<string, any>;
    let pool: { query: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        state = { deliveries: new Map<string, any>() };
        pool = {
            query: vi.fn(async (sql: string, params: any[] = []) => {
                const text = String(sql || '');

                if (text.includes('INSERT INTO email_deliveries')) {
                    const requestId = String(params[3] || '');
                    const existing = state.deliveries.get(requestId);
                    if (existing) {
                        return { rows: [{ id: existing.id, status: existing.status }] };
                    }

                    const row = {
                        id: `delivery-${state.deliveries.size + 1}`,
                        user_id: params[0] || null,
                        to_email: params[1],
                        email_type: params[2],
                        request_id: requestId,
                        stripe_event_id: params[4] || null,
                        status: 'pending',
                        metadata: params[5] ? JSON.parse(params[5]) : null,
                    };
                    state.deliveries.set(requestId, row);
                    return { rows: [{ id: row.id, status: row.status }] };
                }

                if (text.includes('UPDATE email_deliveries')) {
                    const deliveryId = String(params[0]);
                    const status = String(params[1]);
                    for (const row of state.deliveries.values()) {
                        if (row.id === deliveryId) {
                            row.status = status;
                            return { rows: [] };
                        }
                    }
                    return { rows: [] };
                }

                return { rows: [] };
            }),
        };

        (httpFetch as any).mockClear();
        pool.query.mockClear();
    });

    it('sends a billing email once and skips duplicate request IDs', async () => {
        const args = {
            requestId: 'stripe.event.payment_confirmed:evt_123',
            emailType: 'payment_confirmation',
            userId: 'user-123',
            to: 'owner@example.com',
            subject: 'Payment confirmed',
            html: '<p>Payment processed</p>',
            text: 'Payment processed',
            stripeEventId: 'evt_123',
            metadata: { invoiceId: 'inv_123' },
            client: pool,
        };

        const first = await sendEmailIfNotSent(args);
        expect(first).toBe(true);
        expect(state.deliveries.size).toBe(1);
        expect([...state.deliveries.values()][0].status).toBe('completed');
        expect((httpFetch as any)).toHaveBeenCalledTimes(1);

        const second = await sendEmailIfNotSent(args);
        expect(second).toBe(false);
        expect((httpFetch as any)).toHaveBeenCalledTimes(1);
    });
});
