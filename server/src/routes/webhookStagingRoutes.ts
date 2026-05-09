/**
 * Staging Webhook Routes
 * 
 * Safe test endpoint for validating Stripe webhook idempotency without
 * hitting production Stripe directly. Skips signature verification and
 * accepts unsigned test events for replay validation.
 * 
 * PRODUCTION: These routes MUST be disabled. Set WEBHOOK_STAGING_ENABLED=false
 * or delete this entire route file in production.
 */

import { Router, Request, Response } from 'express';
import { handleStripeWebhook } from '../controllers/paymentController.js';
import type { CanonicalTier } from '../../../shared/types.js';

const router = Router();

const STAGING_ENABLED = process.env.WEBHOOK_STAGING_ENABLED === 'true';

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

  // Inject raw body (mimic production middleware behavior)
  (req as any).rawBody = Buffer.from(JSON.stringify(event)).toString('utf8');

  // Inject fake signature header to bypass signature check in handleStripeWebhook
  (req.headers as any)['stripe-signature'] = 'staging-bypass-test';

  // Temporarily override STRIPE_WEBHOOK_SECRET to allow bypass
  const originalSecret = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_WEBHOOK_SECRET = 'staging-test-secret';

  // Call the real webhook handler
  handleStripeWebhook(req, res).catch((err: any) => {
    console.error('[Staging Webhook] Handler error:', err?.message);
    res.status(500).json({ error: 'Handler failed', message: err?.message });
  }).finally(() => {
    // Restore original secret
    process.env.STRIPE_WEBHOOK_SECRET = originalSecret;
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
