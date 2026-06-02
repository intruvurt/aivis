/**
 * Staging Webhook Routes
 *
 * Safe test endpoint for validating Stripe webhook idempotency without
 * hitting production Stripe directly. Generates a real HMAC-signed
 * Stripe-compatible header so the production webhook handler verifies
 * the event normally — no signature bypass, no env mutation per request.
 *
 * PRODUCTION: These routes are NEVER mounted when NODE_ENV=production
 * (enforced by the dynamic import guard in paymentRoutes.ts).
 */

import { createHmac } from 'crypto';
import { Router, Request, Response } from 'express';
import { handleStripeWebhook } from '../controllers/paymentController.js';

const router = Router();

const STAGING_ENABLED = process.env.WEBHOOK_STAGING_ENABLED === 'true';

// Capture (or establish) the signing secret once at module load — never per-request.
// Mutating process.env inside a request handler is a race condition: a concurrent
// real webhook could read the overwritten secret mid-flight.
const STAGING_FALLBACK_SECRET = 'whsec_staging_local_test_never_use_in_production';
if (!process.env.STRIPE_WEBHOOK_SECRET) {
  process.env.STRIPE_WEBHOOK_SECRET = STAGING_FALLBACK_SECRET;
}
const _stagingSigningSecret = process.env.STRIPE_WEBHOOK_SECRET;

function buildStripeSignatureHeader(rawBody: string): string {
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', _stagingSigningSecret)
    .update(`${ts}.${rawBody}`)
    .digest('hex');
  return `t=${ts},v1=${sig}`;
}

/**
 * POST /api/payment/webhook/staging/replay
 * 
 * Accept an unsigned Stripe event for idempotency testing.
 * 
 * Request body: Full Stripe event object
 * {
 *   "id": "evt_1...",
 *   "type": "checkout.session.completed",
 *   "data": { "object": { ... } },
 *   "livemode": false,
 *   ...
 * }
 * 
 * Response: Same as production webhook handler
 * {
 *   "received": true,
 *   "duplicate": false (or true on second replay)
 * }
 */
router.post('/replay', (req: Request, res: Response) => {
  if (!STAGING_ENABLED) {
    return res.status(403).json({
      error: 'Webhook staging is disabled. Set WEBHOOK_STAGING_ENABLED=true to enable.',
    });
  }

  const event = req.body;

  if (!event || !event.id || !event.type) {
    return res.status(400).json({
      error: 'Invalid event: must include id, type, and data.object',
    });
  }

  console.log(
    `[Staging Webhook] Replay test for event ${event.id} (type=${event.type})`
  );

  // Inject raw body as Buffer (mirrors the express.raw() middleware used on the
  // production webhook route so stripe.webhooks.constructEvent gets a Buffer).
  const rawBody = JSON.stringify(event);
  (req as any).rawBody = Buffer.from(rawBody);
  req.body = (req as any).rawBody;

  // Generate a real HMAC-signed Stripe signature header — no env mutation.
  (req.headers as any)['stripe-signature'] = buildStripeSignatureHeader(rawBody);

  // Call the real webhook handler
  handleStripeWebhook(req, res).catch((err: any) => {
    console.error('[Staging Webhook] Handler error:', err?.message);
    res.status(500).json({ error: 'Handler failed', message: err?.message });
  });
});

/**
 * GET /api/payment/webhook/staging/status
 * 
 * Verify staging mode is available and show last few replayed events.
 */
router.get('/status', (req: Request, res: Response) => {
  if (!STAGING_ENABLED) {
    return res.status(403).json({
      enabled: false,
      message: 'Webhook staging is disabled',
    });
  }

  res.json({
    enabled: true,
    endpoint: '/api/payment/webhook/staging/replay',
    instructions: [
      '1. Send a POST request with a Stripe event object',
      '2. Event must include id, type, and data.object',
      '3. Replay the same event multiple times',
      '4. Second and subsequent replays should return "duplicate": true',
      '5. Verify no side effects (duplicate credits, emails, etc.)',
    ],
    example: {
      method: 'POST',
      url: '/api/payment/webhook/staging/replay',
      body: {
        id: 'evt_1234567890',
        type: 'checkout.session.completed',
        livemode: false,
        data: {
          object: {
            id: 'cs_live_...',
            object: 'checkout.session',
            customer: 'cus_...',
            payment_status: 'paid',
            metadata: {
              userId: '12345',
              tier_key: 'signal',
              billing_period: 'monthly',
            },
          },
        },
      },
    },
  });
});

export default router;
