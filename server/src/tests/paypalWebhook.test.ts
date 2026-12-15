/**
 * PayPal webhook hardening (REMEDIATION_PLAN PR-P2-04 / PR-P2-05).
 * - Replayed event ids are acknowledged once and not reprocessed.
 * - PAYMENT.CAPTURE.COMPLETED marks our own payment row instead of re-calling
 *   the capture API (which fails for an already-captured order, so PayPal
 *   retried the webhook forever).
 * - A processing failure releases the event id so PayPal's retry can succeed.
 * - Missing PAYPAL_WEBHOOK_ID rejects unless an explicit non-prod opt-in is set.
 */
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const seenEvents = new Set<string>();
const queries: string[] = [];
const fakePool = {
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    queries.push(sql);
    if (/INSERT INTO paypal_webhook_events/.test(sql)) {
      const id = String(params[0]);
      if (seenEvents.has(id)) return { rowCount: 0, rows: [] };
      seenEvents.add(id);
      return { rowCount: 1, rows: [] };
    }
    if (/DELETE FROM paypal_webhook_events/.test(sql)) {
      seenEvents.delete(String(params[0]));
      return { rowCount: 1, rows: [] };
    }
    return { rowCount: 0, rows: [] };
  }),
};

const verifyPayPalWebhook = vi.fn(async () => true);
const markPayPalOrderCaptured = vi.fn(async () => ({ updated: true, userId: 'u1', tier: 'signal' }));
const capturePayPalOrder = vi.fn();

vi.mock('../services/postgresql.js', () => ({ getPool: () => fakePool }));
vi.mock('../services/notificationService.js', () => ({ createUserNotification: vi.fn() }));
vi.mock('../middleware/authRequired.js', () => ({ authRequired: (_q: any, _s: any, n: any) => n() }));
vi.mock('../services/paypalService.js', () => ({
  isPayPalConfigured: () => true,
  createPayPalOrder: vi.fn(),
  capturePayPalOrder,
  createPayPalSubscription: vi.fn(),
  activatePayPalSubscription: vi.fn(),
  verifyPayPalWebhook,
  markPayPalOrderCaptured,
  PAYPAL_TIER_PRICING: {},
}));

const { default: paypalRoutes } = await import('../routes/paypalRoutes.js');

function app() {
  const a = express();
  a.use('/api/paypal', paypalRoutes);
  return a;
}

const captureEvent = (id: string) =>
  JSON.stringify({
    id,
    event_type: 'PAYMENT.CAPTURE.COMPLETED',
    resource: { supplementary_data: { related_ids: { order_id: 'ORDER-1' } } },
  });

describe('PayPal webhook', () => {
  beforeEach(() => {
    seenEvents.clear();
    queries.length = 0;
    vi.clearAllMocks();
    verifyPayPalWebhook.mockResolvedValue(true);
  });

  it('processes a capture once and acknowledges the replay without reprocessing', async () => {
    const first = await request(app())
      .post('/api/paypal/webhook')
      .set('content-type', 'application/json')
      .send(captureEvent('WH-1'));
    expect(first.status).toBe(200);
    expect(markPayPalOrderCaptured).toHaveBeenCalledWith('ORDER-1');
    expect(capturePayPalOrder).not.toHaveBeenCalled();

    const replay = await request(app())
      .post('/api/paypal/webhook')
      .set('content-type', 'application/json')
      .send(captureEvent('WH-1'));
    expect(replay.status).toBe(200);
    expect(replay.body.duplicate).toBe(true);
    expect(markPayPalOrderCaptured).toHaveBeenCalledTimes(1);
  });

  it('rejects unverified events and events without an id', async () => {
    verifyPayPalWebhook.mockResolvedValueOnce(false);
    const forged = await request(app())
      .post('/api/paypal/webhook')
      .set('content-type', 'application/json')
      .send(captureEvent('WH-2'));
    expect(forged.status).toBe(401);
    expect(markPayPalOrderCaptured).not.toHaveBeenCalled();

    const noId = await request(app())
      .post('/api/paypal/webhook')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: {} }));
    expect(noId.status).toBe(400);
  });

  it('releases the event id on failure so the PayPal retry is processed', async () => {
    markPayPalOrderCaptured.mockRejectedValueOnce(new Error('db down'));
    const failed = await request(app())
      .post('/api/paypal/webhook')
      .set('content-type', 'application/json')
      .send(captureEvent('WH-3'));
    expect(failed.status).toBe(500);
    expect(seenEvents.has('WH-3')).toBe(false);

    const retry = await request(app())
      .post('/api/paypal/webhook')
      .set('content-type', 'application/json')
      .send(captureEvent('WH-3'));
    expect(retry.status).toBe(200);
    expect(retry.body.duplicate).toBeUndefined();
    expect(markPayPalOrderCaptured).toHaveBeenCalledTimes(2);
  });
});

describe('verifyPayPalWebhook without PAYPAL_WEBHOOK_ID', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    vi.resetModules();
  });

  async function loadReal() {
    vi.resetModules();
    vi.doUnmock('../services/paypalService.js');
    return import('../services/paypalService.js');
  }

  it('rejects by default outside production', async () => {
    delete process.env.PAYPAL_WEBHOOK_ID;
    delete process.env.PAYPAL_WEBHOOK_SKIP_VERIFY;
    process.env.NODE_ENV = 'development';
    const { verifyPayPalWebhook: real } = await loadReal();
    expect(await real({}, '{}')).toBe(false);
  });

  it('accepts only with the explicit non-production opt-in', async () => {
    delete process.env.PAYPAL_WEBHOOK_ID;
    process.env.PAYPAL_WEBHOOK_SKIP_VERIFY = 'true';
    process.env.NODE_ENV = 'development';
    const { verifyPayPalWebhook: real } = await loadReal();
    expect(await real({}, '{}')).toBe(true);
  });

  it('never skips verification in production, even with the opt-in', async () => {
    delete process.env.PAYPAL_WEBHOOK_ID;
    process.env.PAYPAL_WEBHOOK_SKIP_VERIFY = 'true';
    process.env.NODE_ENV = 'production';
    const { verifyPayPalWebhook: real } = await loadReal();
    expect(await real({}, '{}')).toBe(false);
  });
});
