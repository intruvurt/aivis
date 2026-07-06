/**
 * Public Webhooks Router
 *
 * Provides a canonical `/api/webhooks/stripe` webhook endpoint and
 * a staging-only `/api/webhooks/stripe/test-replay` endpoint for
 * safe idempotency testing (non-production / staging only).
 */

import express from 'express';
import { createHmac } from 'crypto';
import { handleStripeWebhook } from '../controllers/paymentController.js';
import { authRequired } from '../middleware/authRequired.js';

const router = express.Router();

const STAGING_ENABLED = process.env.WEBHOOK_STAGING_ENABLED === 'true';
const STAGING_FALLBACK_SECRET = 'whsec_staging_local_test_never_use_in_production';

function buildStripeSignatureHeader(rawBody: string, secret: string): string {
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
    return `t=${ts},v1=${sig}`;
}

// Production-safe: raw body required for signature verification
router.post('/stripe', express.raw({ type: 'application/json', limit: '2mb' }), (req, res, next) => {
    // Delegate to the canonical handler which expects raw Buffer on req.body
    return (handleStripeWebhook as any)(req, res, next);
});

// POST /api/webhooks/stripe/test-replay
// Admin/test-only endpoint to fetch a Stripe event by ID and replay it
// through the normal webhook handler using a signed HMAC header.
router.post('/stripe/test-replay', authRequired, async (req: express.Request, res: express.Response) => {
    // Allow in non-production or when explicitly enabled
    if (process.env.NODE_ENV === 'production' && !STAGING_ENABLED) {
        return res.status(403).json({ error: 'Webhook replay disabled in production' });
    }

    const { eventId } = (req.body || {}) as { eventId?: string };
    if (!eventId) return res.status(400).json({ error: 'eventId is required' });

    try {
        const { getStripeInstance } = await import('../lib/utils/stripe.js');
        const stripe = getStripeInstance();

        // Retrieve the event from Stripe (test account) and stringify it
        const event = await stripe.events.retrieve(String(eventId));
        const rawBody = JSON.stringify(event);

        // Ensure we have a webhook secret to sign with; fall back for local dev
        const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || STAGING_FALLBACK_SECRET).trim();
        const signatureHeader = buildStripeSignatureHeader(rawBody, webhookSecret);

        // Inject raw Buffer and signature header so the existing handler verifies it
        (req as any).rawBody = Buffer.from(rawBody);
        // express.raw() would normally set req.body to Buffer; ensure the same shape
        (req as any).body = (req as any).rawBody;
        (req.headers as any)['stripe-signature'] = signatureHeader;

        // Call the canonical handler
        await (handleStripeWebhook as any)(req, res);
    } catch (err: any) {
        console.error('[Webhook Test Replay] error:', err?.message || err);
        return res.status(500).json({ error: 'Replay failed', message: err?.message || String(err) });
    }
});

export default router;
