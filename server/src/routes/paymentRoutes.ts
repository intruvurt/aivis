// server/src/routes/paymentRoutes.ts
import express from "express";
import { Router } from "express";
import { body } from "express-validator";
import {
  createEvidenceCreditPackCheckout,
  createStripeCheckout,
  createScanPackCheckout,
  createAgentSuiteCheckout,
  createCustomerPortal,
  getEvidenceCreditPackStatus,
  getCurrentSubscription,
  getScanPackStatus,
  handleStripeWebhook,
  getPricingInfo,
  startFreeTrial,
} from "../controllers/paymentController.js";
import { authRequired } from "../middleware/authRequired.js";
import { x402Config, isX402SettlementReady } from "../middleware/x402PaymentGate.js";

const router = Router();

const CHECKOUT_MIGRATION_DOC = "https://aivis.biz/guide#billing-api-migration";

function legacyStripeCheckoutDeprecation(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) {
  const userId = String((req as any)?.user?.id || "anonymous");
  const source = req.get("x-client-source") || req.get("user-agent") || "unknown";
  console.warn(
    `[Deprecation] Legacy checkout endpoint hit: POST /api/payment/stripe by user=${userId} source=${source}. ` +
    `Migrate to POST /api/payment/checkout`,
  );

  // RFC-style deprecation hints for API consumers while keeping route functional.
  res.setHeader("Deprecation", "true");
  res.setHeader("Sunset", "Fri, 31 Dec 2027 23:59:59 GMT");
  res.setHeader("Link", `<${CHECKOUT_MIGRATION_DOC}>; rel="deprecation"`);
  res.setHeader("X-AiVIS Cite Ledger-Deprecated-Endpoint", "/api/payment/stripe");
  res.setHeader("X-AiVIS Cite Ledger-Replacement-Endpoint", "/api/payment/checkout");

  return next();
}

/**
 * Stripe webhook requirements:
 * - This route MUST receive the RAW request body (Buffer) for signature verification.
 * - server.ts MUST NOT run express.json() or express.urlencoded() on /api/payment/webhook.
 *   (server.ts now conditionally bypasses both for that path.)
 */

// Keep tier keys strict + predictable (match backend tiers)
const ALLOWED_TIERS = ["observer", "starter", "alignment", "signal", "agency", "scorefix"] as const;

// ============================================================================
// PUBLIC ROUTES
// ============================================================================

// Get pricing information (no auth required)
router.get("/pricing", getPricingInfo);

// Stripe webhook (NO auth, RAW body)
router.post(
  "/webhook",
  express.raw({
    type: "application/json",
    limit: "2mb",
    verify: (req: any, _res, buf) => {
      // Keep a copy for Stripe signature verification downstream
      req.rawBody = buf?.toString("utf8") || "";
    },
  }),
  handleStripeWebhook
);

// ============================================================================
// PROTECTED ROUTES (require authentication)
// ============================================================================

const checkoutValidation = [
  body()
    .custom((value) => {
      const tier = String(value?.planKey || value?.tier || '').trim().toLowerCase();
      return (ALLOWED_TIERS as readonly string[]).includes(tier);
    })
    .withMessage(`Plan must be one of: ${ALLOWED_TIERS.join(", ")}`),

  body("interval")
    .optional()
    .isIn(["monthly", "yearly", "one_time"])
    .withMessage("Interval must be monthly, yearly, or one_time"),

  body("billingPeriod")
    .optional()
    .isIn(["monthly", "yearly", "one_time"])
    .withMessage("Billing period must be monthly, yearly, or one_time"),

  body("brandDomain")
    .optional()
    .isString()
    .trim()
    .isFQDN()
    .withMessage("Brand domain must be a valid domain name"),
];

// Create Stripe checkout session
router.post(
  "/stripe",
  authRequired,
  legacyStripeCheckoutDeprecation,
  checkoutValidation,
  createStripeCheckout,
);
router.post("/checkout", authRequired, checkoutValidation, createStripeCheckout); // Alias
router.post('/scan-pack/checkout', authRequired, createScanPackCheckout);
router.post('/evidence-pack/checkout', authRequired, createEvidenceCreditPackCheckout);
router.post('/agent-suite/checkout', authRequired, createAgentSuiteCheckout);
router.get('/scan-pack/status', authRequired, getScanPackStatus);
router.get('/evidence-pack/status', authRequired, getEvidenceCreditPackStatus);

// Create Stripe Customer Portal session (for managing subscriptions)
router.post("/portal", authRequired, createCustomerPortal);

// Read current subscription details for billing page
router.get('/subscription', authRequired, getCurrentSubscription);

// Start a 14-day Alignment trial (no credit card required, one-time only)
router.post('/start-trial', authRequired, startFreeTrial);

// Reconcile billing entitlements vs Stripe state (admin/test access expected)
router.get('/reconcile-check', authRequired, async (req: express.Request, res: express.Response) => {
  try {
    // Admin guard: require ADMIN_KEY header for sensitive reconciliation operations
    const serverModule = await import('../server.js').catch(() => ({} as Record<string, unknown>));
    const requireAdminKey = (serverModule as Record<string, unknown>).requireAdminKey;
    // If requireAdminKey is available in server runtime, enforce it. Otherwise proceed (backward compatibility).
    if (typeof requireAdminKey === 'function') {
      if (!(requireAdminKey as (req: unknown, res: unknown) => boolean)(req, res)) return;
    }
    const { reconcileEntitlementBilling } = await import('../services/billingReconciliation.js');
    const report = await reconcileEntitlementBilling();
    return res.json(report);
  } catch (err: any) {
    console.error('[Reconcile] error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to run reconciliation', message: err?.message || String(err) });
  }
});

// ============================================================================
// SOLANA USDC AGENT PAYMENTS (x402 settlement), receive-only on-chain verify
// ============================================================================

// Create a pending USDC payment request. Auth optional: a userId (if present)
// receives credits on confirmation; anonymous agents get a verifiable receipt.
router.post("/solana/create", async (req: express.Request, res: express.Response) => {
  try {
    const { service, amountUsd } = (req.body || {}) as { service?: string; amountUsd?: number };
    if (!amountUsd || Number(amountUsd) <= 0) {
      return res.status(400).json({ error: "amountUsd (> 0) is required" });
    }
    const { createSolanaPayment } = await import("../services/solanaPaymentService.js");
    const payment = await createSolanaPayment({
      userId: (req as any)?.user?.id ?? null,
      service: String(service || "agent_payment"),
      amountUsd: Number(amountUsd),
    });
    return res.status(201).json({ success: true, payment });
  } catch (err: any) {
    console.error("[Solana] create payment error:", err?.message);
    return res.status(500).json({ error: "Failed to create payment" });
  }
});

// Verify a submitted transaction signature settles the payment (idempotent).
router.post("/solana/verify", async (req: express.Request, res: express.Response) => {
  try {
    const { paymentId, signature } = (req.body || {}) as { paymentId?: string; signature?: string };
    if (!paymentId || !signature) {
      return res.status(400).json({ error: "paymentId and signature are required" });
    }
    const { verifySolanaPayment } = await import("../services/solanaPaymentService.js");
    const result = await verifySolanaPayment({ paymentId: String(paymentId), signature: String(signature) });
    return res.status(result.success ? 200 : 402).json(result);
  } catch (err: any) {
    console.error("[Solana] verify payment error:", err?.message);
    return res.status(500).json({ error: "Verification failed" });
  }
});

// Payment status lookup.
router.get("/solana/:paymentId", async (req: express.Request, res: express.Response) => {
  try {
    const { getSolanaPayment } = await import("../services/solanaPaymentService.js");
    const payment = await getSolanaPayment(String(req.params.paymentId));
    if (!payment) return res.status(404).json({ error: "Payment not found" });
    // Unauthenticated status lookup: never expose which account paid.
    const { user_id: _userId, ...publicPayment } = payment as Record<string, unknown>;
    return res.json({ success: true, payment: publicPayment });
  } catch (err: any) {
    console.error("[Solana] get payment error:", err?.message);
    return res.status(500).json({ error: "Failed to load payment" });
  }
});

// ============================================================================

// x402 public config (non-secret): exposes facilitator, supported chains and cost info
router.get('/x402/config', (_req: express.Request, res: express.Response) => {
  try {
    return res.json({
      enabled: isX402SettlementReady(),
      configured: !!x402Config.enabled,
      facilitator: x402Config.facilitatorUrl,
      supported_chains: x402Config.supportedChains,
      cost_per_request: x402Config.costPerRequest,
      learn_more: 'https://x402.org',
    });
  } catch (err: any) {
    console.error('[x402] failed to return config', err?.message || err);
    return res.status(500).json({ error: 'Failed to load payment config' });
  }
});


// Webhook staging is a non-production-only route. Keep it out of the
// production route graph so a misconfigured WEBHOOK_STAGING_ENABLED flag cannot
// enable signature-forging test behavior in live deployments.
if (process.env.WEBHOOK_STAGING_ENABLED === "true") {
  if (process.env.NODE_ENV === "production") {
    console.warn(
      "[Stripe Webhook] WEBHOOK_STAGING_ENABLED ignored in production; staging webhook route not mounted.",
    );
  } else {
    const { default: webhookStagingRoutes } = await import("./webhookStagingRoutes.js");
    router.use("/webhook/staging", webhookStagingRoutes);
  }
}

export default router;
