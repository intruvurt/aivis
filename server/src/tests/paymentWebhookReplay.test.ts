import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stripeEvents = new Map<string, any>();
const mockQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
  const normalized = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();

  if (normalized.startsWith('insert into stripe_events')) {
    const eventId = String(params[0]);
    if (stripeEvents.has(eventId)) {
      return { rows: [] };
    }

    stripeEvents.set(eventId, {
      id: eventId,
      type: String(params[1]),
      payload: params[2],
      livemode: Boolean(params[3]),
      received_at: new Date(),
      processing_status: 'processing',
      processed_at: null,
      error: null,
      error_reason: null,
      signature_verified: true,
      customer_id: params[4] ?? null,
      subscription_id: params[5] ?? null,
      idempotency_key: eventId,
      processing_ms: null,
    });

    return { rows: [{ id: eventId }] };
  }

  if (normalized.startsWith('select id, processing_status, processed_at, error, error_reason from stripe_events')) {
    const eventId = String(params[0]);
    const row = stripeEvents.get(eventId);
    return { rows: row ? [{ ...row }] : [] };
  }

  if (normalized.startsWith('update stripe_events set processed_at = now()')) {
    const eventId = String(params[0]);
    const row = stripeEvents.get(eventId);
    if (row) {
      row.processed_at = new Date();
      row.processing_status = 'completed';
      row.processing_ms = Number(params[1]);
      row.error = null;
      row.error_reason = null;
      stripeEvents.set(eventId, row);
    }
    return { rows: [] };
  }

  if (normalized.startsWith('update stripe_events set type = $2')) {
    const eventId = String(params[0]);
    const row = stripeEvents.get(eventId);
    if (row) {
      row.type = String(params[1]);
      row.payload = params[2];
      row.livemode = Boolean(params[3]);
      row.received_at = row.received_at ?? new Date();
      row.processing_status = 'processing';
      row.processed_at = null;
      row.error = null;
      row.error_reason = null;
      row.signature_verified = true;
      row.customer_id = params[4] ?? null;
      row.subscription_id = params[5] ?? null;
      row.idempotency_key = eventId;
      stripeEvents.set(eventId, row);
    }
    return { rows: [] };
  }

  if (normalized.startsWith('update payments set') && normalized.includes("metadata ->> 'paymentintentid'")) {
    return { rows: [] };
  }

  if (normalized.startsWith('set transaction isolation level serializable')) {
    return { rows: [] };
  }

  if (normalized.startsWith('update users set stripe_customer_id')) {
    return { rows: [] };
  }

  if (normalized.startsWith('update payments set')) {
    return { rows: [] };
  }

  if (normalized.startsWith('insert into payments')) {
    return { rows: [] };
  }

  return { rows: [] };
});

const mockFindOneAndUpdate = vi.fn().mockResolvedValue(null);
const mockFindBySessionId = vi.fn().mockResolvedValue(null);
const mockFindById = vi.fn().mockResolvedValue(null);
const mockFindByIdAndUpdate = vi.fn().mockResolvedValue(null);

vi.mock('../models/Payment.js', () => ({
  default: {
    findOneAndUpdate: mockFindOneAndUpdate,
    findBySessionId: mockFindBySessionId,
    findBySessionId: mockFindBySessionId,
    create: vi.fn(),
  },
}));

vi.mock('../models/User.js', () => ({
  default: {
    findById: mockFindById,
    findByIdAndUpdate: mockFindByIdAndUpdate,
  },
}));

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({
    query: mockQuery,
  }),
  executeTransaction: async (callback: (client: { query: typeof mockQuery }) => Promise<any>) => {
    const client = { query: mockQuery };
    return callback(client);
  },
}));

vi.mock('../lib/utils/stripe.js', () => ({
  getStripeInstance: () => ({
    webhooks: {
      constructEvent: (rawBody: Buffer | string) => JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody)),
    },
  }),
}));

vi.mock('../lib/securityEventLogger.js', () => ({
  logWebhookSignatureFailure: vi.fn(),
  sanitizeAndLogError: vi.fn(),
}));

async function buildApp() {
  const { default: router } = await import('../routes/paymentRoutes.js');
  const app = express();
  app.use('/api/payment', router);
  return app;
}

describe('POST /api/payment/webhook replay behavior', () => {
  beforeEach(() => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_replay';
    stripeEvents.clear();
    mockFindOneAndUpdate.mockClear();
    mockFindBySessionId.mockClear();
    mockFindById.mockClear();
    mockFindByIdAndUpdate.mockClear();
  });

  it('returns duplicate on the second delivery of the same Stripe event', async () => {
    const app = await buildApp();
    const payload = {
      id: 'evt_replay_1',
      type: 'payment_intent.failed',
      livemode: false,
      data: {
        object: {
          id: 'pi_replay_1',
          metadata: { paymentIntentId: 'pi_replay_1' },
        },
      },
    };

    const first = await request(app)
      .post('/api/payment/webhook')
      .set('stripe-signature', 't=123,v1=test')
      .set('content-type', 'application/json')
      .send(JSON.stringify(payload));

    expect(first.status).toBe(200);
    expect(first.body.received).toBe(true);
    expect(first.body.duplicate).toBeUndefined();

    const second = await request(app)
      .post('/api/payment/webhook')
      .set('stripe-signature', 't=123,v1=test')
      .set('content-type', 'application/json')
      .send(JSON.stringify(payload));

    expect(second.status).toBe(200);
    expect(second.body.received).toBe(true);
    expect(second.body.duplicate).toBe(true);
    expect(second.body.eventId).toBe('evt_replay_1');
  });
});