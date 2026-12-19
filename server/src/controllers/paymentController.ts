import { validationResult } from 'express-validator';
import { Request, Response } from 'express';
import { getStripeInstance } from '../lib/utils/stripe.js';
import Payment from '../models/Payment.js';
import User from '../models/User.js';
import {
  STRIPE_PRICING,
  getTierConfig,
  getTierFromPriceId,
  getTierLimits,
  buildCheckoutOptions,
  mapSubscriptionStatus,
  WEBHOOK_EVENTS,
} from '../config/stripeConfig.js';
import { CANONICAL_TIER_PRICING, TIER_LIMITS, meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier, TierBillingModel } from '@aivis/shared-types';
import {
  EVIDENCE_CREDIT_PACKS,
  SCAN_PACKS,
  getAvailablePackCredits,
  getAvailablePurchasedEvidenceCredits,
  getEvidenceCreditPackByKey,
  getEvidenceCreditPacksForTier,
  getEffectivePackScans,
  getPackBonusPercentForTier,
  getScanPackByKey,
  getScanPacksForTier,
  grantEvidenceCreditPackFromCheckoutSession,
  isTierEligibleForEvidenceCreditPack,
  isTierEligibleForPack,
  grantPackCreditsFromCheckoutSession,
  grantScoreFixRepairCredits,
  revokeScoreFixRepairCredits,
} from '../services/scanPackCredits.js';
import { settleReferralCreditsIfEligible } from '../services/referralCredits.js';
import { recordGrowthWorkflowEvent } from '../services/growthEngineService.js';
import { handleTrialConversionFromStripe } from '../services/trialService.js';
import { createUserNotification } from '../services/notificationService.js';
import {
  sendPaymentConfirmationEmail,
  sendSubscriptionActivatedEmail,
  sendSubscriptionCancelledEmail,
  sendPaymentFailedEmail,
} from '../services/emailService.js';
import { appendCreditLedgerEvent } from '../services/creditLedger.js';
import { executeTransaction, getPool } from '../services/postgresql.js';
import { emitAgencyEvent } from '../services/agencyEventBus.js';
import { logWebhookSignatureFailure, sanitizeAndLogError } from '../lib/securityEventLogger.js';
import { recordPaymentMutation } from '../services/paymentStateLedger.js';
import {
  completeStripeWebhookEvent,
  failStripeWebhookEvent,
  reserveStripeWebhookEvent,
  type StripeWebhookLedgerClient,
} from '../services/stripeWebhookLedger.js';
import { trackEvent } from '../lib/analytics.js';
import { CANONICAL_BILLING_PLANS, canonicalizeBillingTier, findPlanByStripePriceId, getPlan, getPlanPriceId } from '@aivis/shared-types/server';
import type { BillingInterval } from '@aivis/shared-types';
import { ensureDefaultWorkspaceForUser } from '../services/tenantService.js';
import { getWorkspaceEntitlements } from '../services/entitlements.js';

// FRONTEND_URL may be comma-separated (for CORS). Take the first origin for Stripe redirects.
const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL || 'https://aivis.biz')
  .split(',')[0].trim();

function normalizeCheckoutPlan(body: any): { planKey: string; interval: BillingInterval } {
  const planKey = canonicalizeBillingTier(String(body?.planKey || body?.tier || ''));
  const rawInterval = String(body?.interval || body?.billingPeriod || '').trim().toLowerCase();
  const interval: BillingInterval = rawInterval === 'one_time'
    ? 'one_time'
    : rawInterval === 'yearly'
      ? 'yearly'
      : 'monthly';
  return { planKey, interval };
}

function stripeTimestamp(value: any): string | null {
  return typeof value === 'number' && Number.isFinite(value) ? new Date(value * 1000).toISOString() : null;
}

function logStripeError(label: string, error: any, context: Record<string, unknown> = {}): void {
  console.error(label, {
    ...context,
    message: error?.message || String(error),
    type: error?.type ?? error?.raw?.type ?? null,
    code: error?.code ?? error?.raw?.code ?? null,
    requestId: error?.requestId ?? error?.raw?.requestId ?? null,
    payment_intent: error?.payment_intent ?? error?.raw?.payment_intent ?? null,
    declineCode: error?.decline_code ?? error?.raw?.decline_code ?? null,
  });
}

function firstSubscriptionPriceId(subscription: any): string | null {
  return String(subscription?.items?.data?.[0]?.price?.id || '').trim() || null;
}

async function getCheckoutSessionPriceId(session: any): Promise<string | null> {
  const embedded = String(session?.line_items?.data?.[0]?.price?.id || session?.metadata?.stripe_price_id || '').trim();
  if (embedded) return embedded;
  try {
    const stripe = getStripeInstance();
    const lineItems = await stripe.checkout.sessions.listLineItems(String(session.id), { limit: 1, expand: ['data.price'] });
    return String(lineItems.data?.[0]?.price?.id || '').trim() || null;
  } catch (err: any) {
    console.warn('[Stripe Webhook] Could not retrieve checkout line item price:', err?.message || err);
    return null;
  }
}


type AgentSuitePlanKey = 'starter' | 'growth' | 'builder' | 'pro';

const AGENT_SUITE_PLANS: Record<
  AgentSuitePlanKey,
  {
    displayName: string;
    monthlyCredits: number;
    toolsAccess: number;
    bestFor: string;
    priceEnvKey: string;
    priceId: string;
  }
> = {
  starter: {
    displayName: 'Starter',
    monthlyCredits: 500,
    toolsAccess: 5,
    bestFor: 'Testing agents',
    priceEnvKey: 'MCP_AGENT_TOOL_500',
    priceId: String(process.env.MCP_AGENT_TOOL_500 || '').trim(),
  },
  growth: {
    displayName: 'Growth',
    monthlyCredits: 1000,
    toolsAccess: 10,
    bestFor: 'Growing agent workflows',
    priceEnvKey: 'MCP_AGENT_TOOL_1000',
    priceId: String(process.env.MCP_AGENT_TOOL_1000 || '').trim(),
  },
  builder: {
    displayName: 'Builder',
    monthlyCredits: 2000,
    toolsAccess: 15,
    bestFor: 'Active dev',
    priceEnvKey: 'MCP_AGENT_TOOL_2000',
    priceId: String(process.env.MCP_AGENT_TOOL_2000 || '').trim(),
  },
  pro: {
    displayName: 'Pro',
    monthlyCredits: 8000,
    toolsAccess: 20,
    bestFor: 'Production agents',
    priceEnvKey: 'MCP_AGENT_TOOL_8000',
    priceId: String(process.env.MCP_AGENT_TOOL_8000 || '').trim(),
  },
};

function getAgentSuitePlan(planKeyInput: string) {
  const key = String(planKeyInput || '').trim().toLowerCase() as AgentSuitePlanKey;
  if (!Object.prototype.hasOwnProperty.call(AGENT_SUITE_PLANS, key)) return null;
  return { key, ...AGENT_SUITE_PLANS[key] };
}

function getAgentSuitePlanFromPaymentTier(tierValue: string) {
  const tier = String(tierValue || '').trim().toLowerCase();
  if (!tier.startsWith('agent_suite_')) return null;
  const key = tier.replace('agent_suite_', '');
  return getAgentSuitePlan(key);
}

const TIER_INITIAL_BONUS_PERCENT: Record<string, { monthly: number; yearly: number }> = {
  signal: { monthly: 14, yearly: 30 },
  scorefix: { monthly: 30, yearly: 59 },
};

const MILESTONE_WINDOW_MINUTES = 120;

type InitialBonusGrantResult = {
  granted: boolean;
  bonusPercent: number;
  baseCredits: number;
  bonusCredits: number;
  totalCreditsAdded: number;
  milestoneQualified: boolean;
  milestoneWindowMinutes: number;
  billingPeriod: 'monthly' | 'yearly';
};

async function getUsageSnapshot(userId: string, tierOverride?: string): Promise<{ monthlyLimit: number; usedThisMonth: number; remainingThisMonth: number }> {
  let tierKey: string;
  if (tierOverride) {
    tierKey = String(tierOverride).toLowerCase();
  } else {
    const user = await User.findById(userId);
    tierKey = String(user?.tier || 'observer').toLowerCase();
  }
  const limits = getTierLimits(tierKey);
  const monthlyLimit = Math.max(0, Number(limits?.auditsPerMonth || 0));

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);

  const usageRes = await getPool().query(
    `SELECT COALESCE(SUM(requests), 0) AS total_requests
     FROM usage_daily
     WHERE user_id = $1 AND date >= $2 AND date <= $3`,
    [userId, monthStart, monthEnd]
  );

  const usedThisMonth = Math.max(0, Number(usageRes.rows?.[0]?.total_requests || 0));
  const remainingThisMonth = Math.max(0, monthlyLimit - usedThisMonth);
  return { monthlyLimit, usedThisMonth, remainingThisMonth };
}

async function getReferralCreditsEarnedTotal(userId: string): Promise<number> {
  const result = await getPool().query(
    `SELECT COALESCE(SUM(credits_awarded_referrer), 0) AS total_earned
     FROM referral_attributions
     WHERE referrer_user_id = $1 AND status = 'granted'`,
    [userId]
  );
  return Math.max(0, Number(result.rows?.[0]?.total_earned || 0));
}

async function getLatestInitialTierBonusGrant(userId: string): Promise<any | null> {
  const result = await getPool().query(
    `SELECT tier_key, billing_period, bonus_percent, base_credits, bonus_credits, total_credits_added,
            milestone_qualified, milestone_window_minutes, created_at
     FROM tier_credit_bonus_grants
     WHERE user_id = $1 AND reason = 'initial_tier_bonus'
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId]
  );
  return result.rows?.[0] || null;
}

async function grantInitialTierBonusIfEligible(args: {
  userId: string;
  canonicalTier: string;
  billingPeriod?: string | null;
}, client?: StripeWebhookLedgerClient): Promise<InitialBonusGrantResult> {
  const tier = String(args.canonicalTier || '').toLowerCase();
  const billingPeriod = String(args.billingPeriod || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
  const policy = TIER_INITIAL_BONUS_PERCENT[tier];
  if (!policy) {
    return {
      granted: false,
      bonusPercent: 0,
      baseCredits: 0,
      bonusCredits: 0,
      totalCreditsAdded: 0,
      milestoneQualified: false,
      milestoneWindowMinutes: MILESTONE_WINDOW_MINUTES,
      billingPeriod,
    };
  }

  const bonusPercent = Math.max(0, Number(policy[billingPeriod] || 0));
  const baseCredits = Math.max(0, Number(getTierLimits(tier)?.auditsPerMonth || 0));
  const bonusCredits = Math.max(0, Math.round(baseCredits * (bonusPercent / 100)));
  const totalCreditsAdded = baseCredits + bonusCredits;
  if (totalCreditsAdded <= 0) {
    return {
      granted: false,
      bonusPercent,
      baseCredits,
      bonusCredits,
      totalCreditsAdded,
      milestoneQualified: false,
      milestoneWindowMinutes: MILESTONE_WINDOW_MINUTES,
      billingPeriod,
    };
  }

  const db = client ?? getPool();
  const userRow = await db.query(`SELECT created_at FROM users WHERE id = $1`, [args.userId]);
  const firstSeen = userRow.rows?.[0]?.created_at ? new Date(userRow.rows[0].created_at) : new Date();
  const elapsedMinutes = Math.max(0, Math.round((new Date().getTime() - firstSeen.getTime()) / 60000));
  const milestoneQualified = billingPeriod === 'yearly' && elapsedMinutes <= MILESTONE_WINDOW_MINUTES;

  const result = await getPool().query(
    `INSERT INTO tier_credit_bonus_grants
      (user_id, tier_key, billing_period, base_credits, bonus_percent, bonus_credits, total_credits_added, milestone_qualified, milestone_window_minutes, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'initial_tier_bonus')
     ON CONFLICT (user_id, tier_key, billing_period, reason) DO NOTHING
     RETURNING id`,
    [args.userId, tier, billingPeriod, baseCredits, bonusPercent, bonusCredits, totalCreditsAdded, milestoneQualified, MILESTONE_WINDOW_MINUTES]
  );

  if (!result.rows?.length) {
    return {
      granted: false,
      bonusPercent,
      baseCredits,
      bonusCredits,
      totalCreditsAdded,
      milestoneQualified,
      milestoneWindowMinutes: MILESTONE_WINDOW_MINUTES,
      billingPeriod,
    };
  }

  await db.query(
    `INSERT INTO scan_pack_credits (user_id, credits_remaining)
     VALUES ($1, $2)
     ON CONFLICT (user_id)
     DO UPDATE SET credits_remaining = scan_pack_credits.credits_remaining + EXCLUDED.credits_remaining,
                   updated_at = NOW()`,
    [args.userId, totalCreditsAdded]
  );

  await db.query(
    `INSERT INTO scan_pack_transactions
      (user_id, pack_key, credits_added, amount_cents, currency, status, bonus_percent, bonus_source)
     VALUES ($1, $2, $3, 0, 'usd', 'completed', $4, $5)`,
    [args.userId, `tier_initial_bonus_${tier}`, totalCreditsAdded, bonusPercent, milestoneQualified ? 'tier-initial-bonus-milestone' : 'tier-initial-bonus']
  );

  await appendCreditLedgerEvent({
    userId: args.userId,
    type: 'subscription_grant',
    delta: totalCreditsAdded,
    source: 'system',
    requestId: `tier-initial-bonus:${args.userId}:${tier}:${billingPeriod}`,
    client: client as any,
    metadata: {
      tier,
      billingPeriod,
      bonusPercent,
      baseCredits,
      bonusCredits,
      milestoneQualified,
    },
  });

  return {
    granted: true,
    bonusPercent,
    baseCredits,
    bonusCredits,
    totalCreditsAdded,
    milestoneQualified,
    milestoneWindowMinutes: MILESTONE_WINDOW_MINUTES,
    billingPeriod,
  };
}

// ============================================================================
// CHECKOUT SESSION CREATION
// ============================================================================

export const createStripeCheckout = async (req: Request, res: Response) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({
        success: false,
        error: errors.array()[0].msg,
        statusCode: 422,
      });
    }

    const { brandDomain } = req.body;
    const { planKey: tier, interval } = normalizeCheckoutPlan(req.body);
    const normalizedBillingPeriod = interval === 'yearly' ? 'yearly' : 'monthly';
    const userId = req.user?.id;
    const userEmail = req.user?.email;
    const workspace = await ensureDefaultWorkspaceForUser(userId!, req.user?.name || req.user?.email);
    const workspaceId = workspace.workspaceId;

    // Get tier configuration
    const tierConfig = getTierConfig(tier);

    const plan = getPlan(tier);
    if (!tierConfig || !plan) {
      return res.status(400).json({
        success: false,
        error: `Invalid plan: ${tier}`,
        statusCode: 400,
      });
    }

    if (plan.purchaseType === 'one_time' && interval !== 'one_time') {
      return res.status(400).json({ success: false, error: 'Score Fix requires interval=one_time', statusCode: 400 });
    }

    // Free tier doesn't need Stripe
    if (!meetsMinimumTier(tier as any, 'starter')) {
      return res.status(400).json({
        success: false,
        error: 'Observer/free tier does not require payment',
        statusCode: 400,
      });
    }

    // Check if the effective price ID is configured for requested billing period
    const checkoutMode = String(tierConfig.mode || '').toLowerCase();
    const isOneTimeCheckout = checkoutMode === 'payment' || checkoutMode === 'one_time';
    const effectivePriceId = getPlanPriceId(tier, isOneTimeCheckout ? 'one_time' : normalizedBillingPeriod) || (isOneTimeCheckout
      ? tierConfig.priceId
      : normalizedBillingPeriod === 'yearly'
        ? (tierConfig.yearlyPriceId || tierConfig.priceId)
        : tierConfig.priceId);

    if (!effectivePriceId || !/^price_[A-Za-z0-9]{14,}$/.test(effectivePriceId)) {
      const envVarHint = isOneTimeCheckout
        ? (tier === 'scorefix' ? 'STRIPE_PRICE_SCOREFIX_ONETIME' : `STRIPE_PRICE_${tier.toUpperCase()}_ONETIME`)
        : normalizedBillingPeriod === 'yearly'
          ? `STRIPE_PRICE_${tier.toUpperCase()}_YEARLY / STRIPE_PRICE_${tier.toUpperCase()}_MONTHLY`
          : `STRIPE_PRICE_${tier.toUpperCase()}_MONTHLY`;
      console.error(`[Stripe Checkout] Missing or invalid price ID for ${tier} (${normalizedBillingPeriod}). Set env var: ${envVarHint}`);
      return res.status(503).json({
        success: false,
        error: `Stripe billing is not yet configured for ${tier}. Please contact support or configure Stripe price IDs.`,
        statusCode: 503,
      });
    }

    // For whitelabel, setup price is also required
    if (tier === 'whitelabel' && !tierConfig.setupPriceId) {
      return res.status(500).json({
        success: false,
        error: 'Stripe setup price ID not configured for white label',
        statusCode: 500,
      });
    }

    const stripe = getStripeInstance();

    // Build checkout options
    const checkoutOptions = buildCheckoutOptions({
      tierKey: tier,
      userId: userId,
      customerEmail: userEmail,
      brandDomain: brandDomain,
      billingPeriod: normalizedBillingPeriod,
      successUrl: `${FRONTEND_URL}/billing?checkout=success&plan=${encodeURIComponent(tier)}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${FRONTEND_URL}/pricing?checkout=cancel&plan=${encodeURIComponent(tier)}`,
    });

    checkoutOptions.metadata = { ...(checkoutOptions.metadata || {}), workspaceId, workspace_id: workspaceId, planKey: tier, plan_key: tier, interval: isOneTimeCheckout ? 'one_time' : normalizedBillingPeriod, purchaseType: isOneTimeCheckout ? 'one_time' : 'subscription', purchase_type: isOneTimeCheckout ? 'one_time' : 'subscription' };
    if (checkoutOptions.subscription_data) {
      checkoutOptions.subscription_data.metadata = { ...(checkoutOptions.subscription_data.metadata || {}), workspaceId, workspace_id: workspaceId, planKey: tier, plan_key: tier, interval: normalizedBillingPeriod, purchaseType: 'subscription', purchase_type: 'subscription' };
    }

    // Create Stripe checkout session
    const session = await stripe.checkout.sessions.create(checkoutOptions);

    // Calculate total amount for the payment record
    const isOneTimeTier = ['payment', 'one_time'].includes(String(tierConfig.mode || '').toLowerCase());
    let totalAmountCents = isOneTimeTier
      ? tierConfig.amountCents
      : normalizedBillingPeriod === 'yearly' && tierConfig.yearlyAmountCents
        ? tierConfig.yearlyAmountCents
        : tierConfig.amountCents;
    if (tier === 'whitelabel' && tierConfig.setupAmountCents) {
      totalAmountCents += tierConfig.setupAmountCents;
    }

    // Persist the pending checkout state and ledger entry atomically.
    await executeTransaction(async (client) => {
      await upsertPaymentBySessionIdTransactional(client, {
        userId: userId!,
        tier,
        sessionId: session.id,
        customerId: null,
        subscriptionId: null,
        amountCents: totalAmountCents,
        currency: 'usd',
        status: 'pending',
      });

      await recordPaymentMutation(client, {
        userId: userId!,
        mutationType: 'checkout_session_recorded',
        source: 'checkout',
        stripeSessionId: session.id,
        newStatus: 'pending',
        newTier: tier,
        metadata: {
          checkoutMode: tierConfig.mode,
          brandDomain: brandDomain || null,
          amountCents: totalAmountCents,
          currency: 'usd',
        },
      });
    });

    res.json({
      success: true,
      data: session.url,
      sessionId: session.id,
    });
  } catch (error: any) {
    const errorMsg = error?.message || String(error);

    // Detect inactive price error (Stripe returns this when a price_id is archived)
    if (errorMsg.includes('inactive')) {
      console.error(
        `[Stripe] Inactive price error detected. ` +
        `Check Stripe dashboard for archived prices and update env vars for STRIPE_*_PRICE_ID.`
      );
      return res.status(503).json({
        success: false,
        error: `Stripe billing configuration issue. Please try again in a few moments or contact support.`,
        statusCode: 503,
      });
    }

    logStripeError('Stripe checkout error:', error, { checkoutType: 'subscription_or_scorefix' });
    res.status(500).json({
      success: false,
      error: 'Failed to create checkout session',
      details: process.env.NODE_ENV === 'development' ? errorMsg : undefined,
      statusCode: 500,
    });
  }
};

// ============================================================================
// CUSTOMER PORTAL (for managing subscriptions)
// ============================================================================

export const createCustomerPortal = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const userEmail = req.user?.email;

    // Find user's Stripe customer ID
    const payment = await Payment.findLatestByUser(userId!);
    let stripeCustomerId = payment?.stripe_customer_id;

    // If no stored customer ID, try to find or create the Stripe customer by email
    if (!stripeCustomerId && userEmail) {
      const stripe = getStripeInstance();
      const safeEmail = userEmail.replace(/'/g, "\\'");
      const existing = await stripe.customers.search({
        query: `email:'${safeEmail}'`,
        limit: 1,
      });
      if (existing.data.length > 0) {
        stripeCustomerId = existing.data[0].id;
        // Backfill the customer ID for future lookups
        const paymentSessionId = payment?.stripe_session_id;
        const resolvedStripeCustomerId = stripeCustomerId;

        if (paymentSessionId && resolvedStripeCustomerId) {
          await executeTransaction(async (client) => {
            await updatePaymentCustomerBackfillTransactional(client, {
              sessionId: paymentSessionId,
              customerId: resolvedStripeCustomerId,
            });

            await recordPaymentMutation(client, {
              userId: userId!,
              mutationType: 'customer_portal_customer_backfilled',
              source: 'portal',
              stripeSessionId: paymentSessionId,
              newStatus: payment.status ?? null,
              newTier: payment.tier ?? null,
              metadata: {
                stripeCustomerId: resolvedStripeCustomerId,
                previousStripeCustomerId: payment.stripe_customer_id ?? null,
              },
            });
          });
        }
      }
    }

    if (!stripeCustomerId) {
      return res.status(404).json({
        success: false,
        error: 'No active subscription found',
        statusCode: 404,
      });
    }

    const stripe = getStripeInstance();

    const portalSession = await stripe.billingPortal.sessions.create({
      customer: stripeCustomerId,
      return_url: `${FRONTEND_URL}/dashboard`,
    });

    res.json({
      success: true,
      data: portalSession.url,
    });
  } catch (error: any) {
    console.error('Customer portal error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create customer portal session',
      statusCode: 500,
    });
  }
};

export const createScanPackCheckout = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const userEmail = req.user?.email;
    const userTier = String(req.user?.tier || 'observer');
    const normalizedTier = String(userTier || 'observer').trim().toLowerCase();
    const packKey = String((req.body as any)?.packKey || '').trim().toLowerCase();

    if (!userId) {
      return res.status(401).json({ success: false, error: 'Unauthorized', statusCode: 401 });
    }

    if (!meetsMinimumTier(normalizedTier as any, 'alignment')) {
      return res.status(403).json({
        success: false,
        error: 'Observer tier is not eligible to purchase extra audit credits',
        code: 'OBSERVER_SCAN_PACK_BLOCKED',
        statusCode: 403,
      });
    }

    const pack = getScanPackByKey(packKey);
    if (!pack) {
      return res.status(400).json({ success: false, error: 'Invalid scan pack', statusCode: 400 });
    }

    if (!isTierEligibleForPack(normalizedTier, packKey)) {
      return res.status(403).json({
        success: false,
        error: `The ${pack.key} pack is not available for your current tier. Upgrade to access this pack.`,
        code: 'SCAN_PACK_TIER_INELIGIBLE',
        statusCode: 403,
      });
    }
    if (!pack.priceId) {
      return res.status(500).json({ success: false, error: `Stripe price ID not configured for ${pack.key}`, statusCode: 500 });
    }

    const bonusPercent = getPackBonusPercentForTier(userTier);
    const effectiveScans = getEffectivePackScans(pack.scans, bonusPercent);

    const stripe = getStripeInstance();
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [{ price: pack.priceId, quantity: 1 }],
      success_url: `${FRONTEND_URL}/billing?pack=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${FRONTEND_URL}/billing?pack=cancel`,
      customer_email: userEmail,
      client_reference_id: userId,
      metadata: {
        userId,
        purchase_type: 'scan_pack',
        pack_key: pack.key,
        scans_added: String(pack.scans),
        bonus_percent: String(bonusPercent),
        effective_scans: String(effectiveScans),
      },
    });

    await executeTransaction(async (client) => {
      await upsertPaymentBySessionIdTransactional(client, {
        userId,
        tier: 'scan_pack',
        sessionId: session.id,
        customerId: null,
        subscriptionId: null,
        amountCents: pack.amountCents,
        currency: 'usd',
        status: 'pending',
      });

      await recordPaymentMutation(client, {
        userId,
        mutationType: 'scan_pack_checkout_recorded',
        source: 'checkout',
        stripeSessionId: session.id,
        newStatus: 'pending',
        newTier: 'scan_pack',
        metadata: {
          purchase_type: 'scan_pack',
          pack_key: pack.key,
          scans_added: pack.scans,
          amountCents: pack.amountCents,
          currency: 'usd',
        },
      });
    });

    return res.json({ success: true, data: session.url, sessionId: session.id, pack: { key: pack.key, scans: pack.scans } });
  } catch (error: any) {
    logStripeError('Stripe scan pack checkout error:', error, { checkoutType: 'scan_pack' });
    return res.status(500).json({
      success: false,
      error: 'Failed to create scan pack checkout session',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      statusCode: 500,
    });
  }
};

export const createEvidenceCreditPackCheckout = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const userEmail = req.user?.email;
    const userTier = String(req.user?.tier || 'observer');
    const normalizedTier = String(userTier || 'observer').trim().toLowerCase();
    const packKey = String((req.body as any)?.packKey || '').trim().toLowerCase();

    if (!userId) {
      return res.status(401).json({ success: false, error: 'Unauthorized', statusCode: 401 });
    }

    if (!meetsMinimumTier(normalizedTier as any, 'starter')) {
      return res.status(403).json({
        success: false,
        error: 'Observer tier is not eligible to purchase Evidence Credit packs',
        code: 'OBSERVER_EVIDENCE_PACK_BLOCKED',
        statusCode: 403,
      });
    }

    const pack = getEvidenceCreditPackByKey(packKey);
    if (!pack) {
      return res.status(400).json({ success: false, error: 'Invalid evidence credit pack', statusCode: 400 });
    }

    if (!isTierEligibleForEvidenceCreditPack(normalizedTier, packKey)) {
      return res.status(403).json({
        success: false,
        error: `The ${pack.key} pack is not available for your current tier. Upgrade to access this pack.`,
        code: 'EVIDENCE_PACK_TIER_INELIGIBLE',
        statusCode: 403,
      });
    }
    if (!pack.priceId) {
      return res.status(500).json({ success: false, error: `Stripe price ID not configured for ${pack.key}`, statusCode: 500 });
    }

    const stripe = getStripeInstance();
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [{ price: pack.priceId, quantity: 1 }],
      success_url: `${FRONTEND_URL}/billing?evidence_pack=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${FRONTEND_URL}/billing?evidence_pack=cancel`,
      customer_email: userEmail,
      client_reference_id: userId,
      metadata: {
        userId,
        purchase_type: 'evidence_credit_pack',
        pack_key: pack.key,
        evidence_credits_added: String(pack.credits),
      },
    });

    await executeTransaction(async (client) => {
      await upsertPaymentBySessionIdTransactional(client, {
        userId,
        tier: 'evidence_credit_pack',
        sessionId: session.id,
        customerId: null,
        subscriptionId: null,
        amountCents: pack.amountCents,
        currency: 'usd',
        status: 'pending',
      });

      await recordPaymentMutation(client, {
        userId,
        mutationType: 'evidence_credit_pack_checkout_recorded',
        source: 'checkout',
        stripeSessionId: session.id,
        newStatus: 'pending',
        newTier: 'evidence_credit_pack',
        metadata: {
          purchase_type: 'evidence_credit_pack',
          pack_key: pack.key,
          evidence_credits_added: pack.credits,
          amountCents: pack.amountCents,
          currency: 'usd',
        },
      });
    });

    return res.json({ success: true, data: session.url, sessionId: session.id, pack: { key: pack.key, credits: pack.credits } });
  } catch (error: any) {
    logStripeError('Stripe evidence credit pack checkout error:', error, { checkoutType: 'evidence_credit_pack' });
    return res.status(500).json({
      success: false,
      error: 'Failed to create evidence credit pack checkout session',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      statusCode: 500,
    });
  }
};

export const createAgentSuiteCheckout = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const userEmail = req.user?.email;
    const planKey = String((req.body as any)?.planKey || '').trim().toLowerCase();

    if (!userId) {
      return res.status(401).json({ success: false, error: 'Unauthorized', statusCode: 401 });
    }

    const plan = getAgentSuitePlan(planKey);
    if (!plan) {
      return res.status(400).json({ success: false, error: 'Invalid external agent plan', statusCode: 400 });
    }

    if (!plan.priceId || !/^price_[A-Za-z0-9]{14,}$/.test(plan.priceId)) {
      return res.status(500).json({
        success: false,
        error: `Stripe price ID not configured for ${plan.displayName}. Set env var: ${plan.priceEnvKey}`,
        statusCode: 500,
      });
    }

    const stripe = getStripeInstance();
    const stripePrice = await stripe.prices.retrieve(plan.priceId);
    const checkoutMode: 'subscription' | 'payment' = stripePrice.recurring ? 'subscription' : 'payment';

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: checkoutMode,
      line_items: [{ price: plan.priceId, quantity: 1 }],
      success_url: `${FRONTEND_URL}/pricing?agent_plan=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${FRONTEND_URL}/pricing?agent_plan=cancel`,
      customer_email: userEmail,
      client_reference_id: userId,
      metadata: {
        userId,
        purchase_type: 'agent_suite_credits',
        agent_suite_plan: plan.key,
        monthly_credits: String(plan.monthlyCredits),
        tools_access: String(plan.toolsAccess),
        best_for: plan.bestFor,
      },
    });

    await executeTransaction(async (client) => {
      await upsertPaymentBySessionIdTransactional(client, {
        userId,
        tier: `agent_suite_${plan.key}`,
        sessionId: session.id,
        customerId: null,
        subscriptionId: null,
        amountCents: stripePrice.unit_amount || 0,
        currency: stripePrice.currency || 'usd',
        status: 'pending',
      });

      await recordPaymentMutation(client, {
        userId,
        mutationType: 'agent_suite_checkout_recorded',
        source: 'checkout',
        stripeSessionId: session.id,
        newStatus: 'pending',
        newTier: `agent_suite_${plan.key}`,
        metadata: {
          purchase_type: 'agent_suite_credits',
          plan_key: plan.key,
          monthly_credits: plan.monthlyCredits,
          tools_access: plan.toolsAccess,
          stripe_price_id: plan.priceId,
        },
      });
    });

    return res.json({
      success: true,
      data: session.url,
      sessionId: session.id,
      plan: {
        key: plan.key,
        name: plan.displayName,
        monthlyCredits: plan.monthlyCredits,
        toolsAccess: plan.toolsAccess,
      },
    });
  } catch (error: any) {
    logStripeError('Stripe external agent plan checkout error:', error, { checkoutType: 'agent_suite' });
    return res.status(500).json({
      success: false,
      error: 'Failed to create external agent plan checkout session',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      statusCode: 500,
    });
  }
};

export const getCurrentSubscription = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const userTier = req.user?.tier || 'observer';

    const planNameMap: Record<string, string> = {
      observer: 'Observer [Free]',
      starter: 'Starter',
      alignment: 'Alignment',
      signal: 'Signal',
      scorefix: 'Score Fix [AutoFix PR]',
    };

    const normalizedTier = String(userTier).toLowerCase();
    const planName =
      planNameMap[normalizedTier] ||
      normalizedTier.charAt(0).toUpperCase() + normalizedTier.slice(1);

    const workspace = userId ? await ensureDefaultWorkspaceForUser(userId, req.user?.name || req.user?.email) : null;
    const entitlements = workspace ? await getWorkspaceEntitlements(workspace.workspaceId) : null;

    const payment = await Payment.findLatestByUser(userId!);

    const packCredits = userId ? await getAvailablePackCredits(userId) : 0;
    const purchasedEvidenceCredits = userId ? await getAvailablePurchasedEvidenceCredits(userId) : 0;
    const usage = userId ? await getUsageSnapshot(userId, normalizedTier) : { monthlyLimit: 0, usedThisMonth: 0, remainingThisMonth: 0 };
    const referralCreditsEarnedTotal = userId ? await getReferralCreditsEarnedTotal(userId) : 0;
    const scanPackBonusPercent = getPackBonusPercentForTier(userTier);
    const latestInitialBonusGrant = userId ? await getLatestInitialTierBonusGrant(userId) : null;

    const creditBonusPolicy = {
      scanPackTierBoost: {
        signalPercent: 20,
        scorefixPercent: 40,
      },
      initialTierBonus: {
        signal: { monthlyPercent: 14, yearlyPercent: 30 },
        scorefix: { monthlyPercent: 30, yearlyPercent: 59 },
        milestoneWindowHours: 2,
      },
    };

    const canBuyScanPacks = meetsMinimumTier(normalizedTier as any, 'alignment');

    // Fetch trial state from user row
    const trialRow = userId
      ? await getPool().query(`SELECT trial_ends_at, trial_used FROM users WHERE id = $1`, [userId])
      : null;
    const trialEndsAt = trialRow?.rows[0]?.trial_ends_at || null;
    const trialUsed = trialRow?.rows[0]?.trial_used === true;
    const trialActive = Boolean(trialEndsAt && new Date(trialEndsAt) > new Date());
    const trialDaysRemaining = trialActive
      ? Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - new Date().getTime()) / 86_400_000))
      : 0;

    const scanPacksWithBoost = canBuyScanPacks
      ? getScanPacksForTier(normalizedTier).map((pack) => ({
        key: pack.key,
        scans: pack.scans,
        amountCents: pack.amountCents,
        amountUsd: pack.amountCents / 100,
        bonusPercent: scanPackBonusPercent,
        effectiveScans: getEffectivePackScans(pack.scans, scanPackBonusPercent),
      }))
      : [];
    const evidenceCreditPacks = getEvidenceCreditPacksForTier(normalizedTier).map((pack) => ({
      key: pack.key,
      credits: pack.credits,
      amountCents: pack.amountCents,
      amountUsd: pack.amountCents / 100,
      stripeConfigured: Boolean(pack.priceId),
    }));

    const canonicalUsage = entitlements
      ? {
        monthlyLimit: entitlements.auditLimit,
        usedThisMonth: entitlements.usedAudits,
        remainingThisMonth: entitlements.remainingAudits,
        resetAt: entitlements.resetAt,
        evidenceCredits: {
          limit: entitlements.evidenceCreditLimit,
          used: entitlements.usedEvidenceCredits,
          remaining: entitlements.remainingEvidenceCredits,
          purchasedRemaining: purchasedEvidenceCredits,
          usageBreakdown: entitlements.evidenceUsageBreakdown,
        },
      }
      : usage;
    const totalAuditCreditsAvailable = Math.max(0, Number(canonicalUsage.remainingThisMonth || 0) + Number(packCredits || 0));
    const entitlementSummary = entitlements
      ? {
        audits: {
          used: entitlements.usedAudits,
          limit: entitlements.auditLimit,
          remaining: entitlements.remainingAudits,
        },
        evidenceCredits: {
          used: entitlements.usedEvidenceCredits,
          limit: entitlements.evidenceCreditLimit,
          remaining: entitlements.remainingEvidenceCredits,
          resetDate: entitlements.resetAt,
        },
      }
      : null;

    const initialTierBonus = latestInitialBonusGrant
      ? {
        tier: String(latestInitialBonusGrant.tier_key || ''),
        billingPeriod: String(latestInitialBonusGrant.billing_period || 'monthly'),
        bonusPercent: Number(latestInitialBonusGrant.bonus_percent || 0),
        baseCredits: Number(latestInitialBonusGrant.base_credits || 0),
        bonusCredits: Number(latestInitialBonusGrant.bonus_credits || 0),
        totalCreditsAdded: Number(latestInitialBonusGrant.total_credits_added || 0),
        milestoneQualified: Boolean(latestInitialBonusGrant.milestone_qualified),
        milestoneWindowMinutes: Number(latestInitialBonusGrant.milestone_window_minutes || MILESTONE_WINDOW_MINUTES),
        grantedAt: latestInitialBonusGrant.created_at,
      }
      : null;

    if (!payment?.stripe_subscription_id) {
      return res.json({
        planName,
        planKey: entitlements?.planKey || normalizedTier,
        billingInterval: entitlements?.billingInterval || 'monthly',
        entitlements,
        status: trialActive ? 'trialing' : 'active',
        currentPeriodEnd: null,
        packCreditsRemaining: packCredits,
        referralCreditsEarnedTotal,
        totalAuditCreditsAvailable,
        entitlementSummary,
        usage: canonicalUsage,
        purchasedEvidenceCreditsRemaining: purchasedEvidenceCredits,
        creditBonusPolicy,
        initialTierBonus,
        scanPacks: scanPacksWithBoost,
        evidenceCreditPacks,
        trial: {
          active: trialActive,
          endsAt: trialEndsAt,
          daysRemaining: trialDaysRemaining,
          used: trialUsed,
        },
      });
    }

    return res.json({
      planName,
      planKey: entitlements?.planKey || normalizedTier,
      billingInterval: entitlements?.billingInterval || 'monthly',
      entitlements,
      status: (payment.subscription_status || (trialActive ? 'trialing' : 'active')) as
        | 'active'
        | 'trialing'
        | 'past_due'
        | 'canceled'
        | 'incomplete',
      // Only the real period end. updated_at is when the row last changed, and
      // showing it as the renewal date gave users a date in the past.
      currentPeriodEnd: payment.current_period_end || null,
      packCreditsRemaining: packCredits,
      referralCreditsEarnedTotal,
      totalAuditCreditsAvailable,
      entitlementSummary,
      usage: canonicalUsage,
      purchasedEvidenceCreditsRemaining: purchasedEvidenceCredits,
      creditBonusPolicy,
      initialTierBonus,
      scanPacks: scanPacksWithBoost,
      evidenceCreditPacks,
      trial: {
        active: trialActive,
        endsAt: trialEndsAt,
        daysRemaining: trialDaysRemaining,
        used: trialUsed,
      },
    });
  } catch (error: any) {
    console.error('Get subscription error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch subscription',
      statusCode: 500,
    });
  }
};

// ============================================================================
// WEBHOOK HANDLER
// ============================================================================

export const handleStripeWebhook = async (req: Request, res: Response) => {
  const sig = req.headers['stripe-signature'] as string;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || '';

  if (!webhookSecret) {
    console.error('[Stripe Webhook] STRIPE_WEBHOOK_SECRET is not set - all webhook events will be rejected. Configure this env var in your deployment.');
    return res.status(503).json({ success: false, error: 'Webhook endpoint not configured', statusCode: 503 });
  }

  if (!sig) {
    logWebhookSignatureFailure(req, 'stripe');
    return res.status(400).json({ success: false, error: 'Missing stripe-signature header' });
  }

  let stripe;
  try {
    stripe = getStripeInstance();
  } catch (stripeErr: any) {
    console.error('[Stripe Webhook] STRIPE_SECRET_KEY is not set - cannot verify webhook signature:', stripeErr?.message || stripeErr);
    return res.status(503).json({ success: false, error: 'Stripe client not configured', statusCode: 503 });
  }

  let event;

  // Verify webhook signature
  // The global express.json() skips /api/payment/webhook, so express.raw() on the route
  // delivers the raw Buffer as req.body - exactly what Stripe needs.
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err: any) {
    logWebhookSignatureFailure(req, 'stripe');
    return res.status(400).json({
      success: false,
      error: 'Webhook Error: invalid signature',
    });
  }

  const connectedAccountId = getConnectedAccountId(event);
  const webhookMode = getStripeWebhookMode();
  const livemode = event?.livemode === true;
  const startedAt = Date.now();

  console.log(
    `[Stripe Webhook] Received event: ${event.type} | livemode=${livemode} | scope=${connectedAccountId ? `connected:${connectedAccountId}` : 'platform'}`
  );

  if (!shouldProcessByWebhookMode(webhookMode, livemode)) {
    console.log(
      `[Stripe Webhook] Skipping event ${event.type} due to STRIPE_WEBHOOK_MODE=${webhookMode} (event.livemode=${livemode})`
    );
    return res.json({
      received: true,
      skipped: true,
      reason: `webhook_mode_${webhookMode}_mismatch`,
      livemode,
      eventType: event.type,
      scope: connectedAccountId ? 'connected_account' : 'platform',
    });
  }

  try {
    const result = await executeTransaction(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');

      const reservation = await reserveStripeWebhookEvent(client as StripeWebhookLedgerClient, event);
      if (reservation.duplicate) {
        return { received: true, duplicate: true, eventType: event.type, eventId: event.id };
      }

      // Route to appropriate handler
      switch (event.type) {
        // ---- Checkout Events ----
        case WEBHOOK_EVENTS.CHECKOUT_COMPLETED:
          await handleCheckoutCompleted(event.data.object, client as StripeWebhookLedgerClient);
          break;

        case WEBHOOK_EVENTS.CHECKOUT_EXPIRED:
          await handleCheckoutExpired(event.data.object, client as StripeWebhookLedgerClient);
          break;

        // ---- Subscription Events ----
        case WEBHOOK_EVENTS.SUBSCRIPTION_CREATED:
          await handleSubscriptionCreated(event.data.object, client as StripeWebhookLedgerClient);
          break;

        case WEBHOOK_EVENTS.SUBSCRIPTION_UPDATED:
          await handleSubscriptionUpdated(event.data.object, client as StripeWebhookLedgerClient);
          break;

        case WEBHOOK_EVENTS.SUBSCRIPTION_DELETED:
          await handleSubscriptionDeleted(event.data.object, client as StripeWebhookLedgerClient);
          break;

        case WEBHOOK_EVENTS.SUBSCRIPTION_TRIAL_WILL_END:
          await handleSubscriptionTrialWillEnd(event.data.object, client as StripeWebhookLedgerClient);
          break;

        // ---- Invoice Events ----
        case WEBHOOK_EVENTS.INVOICE_PAID:
        case WEBHOOK_EVENTS.INVOICE_PAYMENT_SUCCEEDED:
          await handleInvoicePaid(event.data.object, client as StripeWebhookLedgerClient);
          break;

        case WEBHOOK_EVENTS.INVOICE_PAYMENT_FAILED:
          await handleInvoicePaymentFailed(event.data.object, client as StripeWebhookLedgerClient);
          break;

        // ---- Payment Intent Events (for one-time payments like buyout) ----
        case WEBHOOK_EVENTS.PAYMENT_INTENT_SUCCEEDED:
          if (connectedAccountId) {
            await handleConnectPaymentIntentSucceeded(event.data.object, connectedAccountId, livemode);
          } else {
            await handlePaymentIntentSucceeded(event.data.object, client as StripeWebhookLedgerClient);
          }
          break;

        case WEBHOOK_EVENTS.PAYMENT_INTENT_FAILED:
          await handlePaymentIntentFailed(event.data.object, client as StripeWebhookLedgerClient);
          break;

        case WEBHOOK_EVENTS.CHARGE_REFUNDED:
          await handleChargeRefunded(event.data.object, client as StripeWebhookLedgerClient);
          break;

        // ---- Connect events ----
        case WEBHOOK_EVENTS.PAYOUT_FAILED:
          await handleConnectPayoutFailed(event.data.object, connectedAccountId, livemode);
          break;

        case WEBHOOK_EVENTS.CONNECT_V2_ACCOUNT_CLOSED:
          await handleConnectAccountClosed(event.data.object, connectedAccountId, livemode);
          break;

        case WEBHOOK_EVENTS.CONNECT_V2_ACCOUNT_UPDATED:
          await handleConnectAccountUpdated(event.data.object, connectedAccountId, livemode);
          break;

        case WEBHOOK_EVENTS.CONNECT_V2_ACCOUNT_MERCHANT_CAPABILITY_STATUS_UPDATED:
        case WEBHOOK_EVENTS.CONNECT_V2_ACCOUNT_CUSTOMER_CAPABILITY_STATUS_UPDATED:
        case WEBHOOK_EVENTS.CONNECT_V2_ACCOUNT_RECIPIENT_CAPABILITY_STATUS_UPDATED:
          await handleConnectCapabilityStatusUpdated(event.type, event.data.object, connectedAccountId, livemode);
          break;

        case WEBHOOK_EVENTS.CONNECT_V2_ACCOUNT_PERSON_UPDATED:
          await handleConnectAccountPersonUpdated(event.data.object, connectedAccountId, livemode);
          break;

        default:
          console.log(`[Stripe Webhook] Unhandled event type: ${event.type}`);
      }

      await completeStripeWebhookEvent(client as StripeWebhookLedgerClient, String(event.id), Date.now() - startedAt);
      return { received: true, eventId: event.id };
    });

    return res.json(result);
  } catch (error: any) {
    const failedEventObject = event?.data?.object as any;
    const failedSubscriptionId = typeof failedEventObject?.subscription === 'string' ? failedEventObject.subscription : null;

    await failStripeWebhookEvent(
      String(event?.id || ''),
      String(event?.type || 'unknown'),
      event,
      error?.message || String(error || 'webhook-handler-failure'),
      livemode,
      connectedAccountId,
      failedSubscriptionId,
    ).catch(() => { });
    sanitizeAndLogError(`[Stripe Webhook] Error handling ${event.type}`, error, req);
    // Return 500 so Stripe retries; the durable ledger preserves failure details.
    res.status(500).json({
      received: true,
      error: 'Handler error logged',
    });
  }
};

function getStripeWebhookMode(): 'all' | 'live' | 'test' {
  const raw = String(process.env.STRIPE_WEBHOOK_MODE || 'all').trim().toLowerCase();
  if (raw === 'live' || raw === 'test' || raw === 'all') return raw;
  return 'all';
}

function shouldProcessByWebhookMode(mode: 'all' | 'live' | 'test', livemode: boolean): boolean {
  if (mode === 'all') return true;
  if (mode === 'live') return livemode;
  if (mode === 'test') return !livemode;
  return true;
}

function getConnectedAccountId(event: any): string | null {
  const fromClassicConnect = typeof event?.account === 'string' ? event.account : null;
  if (fromClassicConnect) return fromClassicConnect;
  const fromV2RelatedObject =
    typeof event?.related_object?.id === 'string'
      ? event.related_object.id
      : typeof event?.data?.object?.related_object?.id === 'string'
        ? event.data.object.related_object.id
        : null;
  return fromV2RelatedObject;
}

// ============================================================================
// WEBHOOK EVENT HANDLERS
// ============================================================================

/**
 * Handle successful checkout completion
 */
async function handleCheckoutCompleted(session: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Checkout Completed] Session: ${session.id}`);
  const db = _client ?? getPool();

  const userId = session.metadata?.userId || session.client_reference_id;
  const sessionPriceId = await getCheckoutSessionPriceId(session);
  const priceMatch = sessionPriceId ? findPlanByStripePriceId(sessionPriceId) : null;
  const tierKey = priceMatch?.planKey || null;
  const purchaseType = session.metadata?.purchase_type || session.metadata?.purchaseType;
  const metadataTierKey = session.metadata?.tier_key || session.metadata?.planKey || session.metadata?.plan_key;

  if (!userId) {
    console.error('[Checkout Completed] Missing userId in session metadata');
    return;
  }

  if (session.customer) {
    await db.query(
      `UPDATE users
       SET stripe_customer_id = COALESCE(stripe_customer_id, $2),
           updated_at = NOW()
       WHERE id = $1`,
      [userId, String(session.customer)]
    );
  }

  // Update payment record if it exists; otherwise create it (webhook can arrive before our DB write)
  await upsertPaymentBySessionIdTransactional(_client, {
    userId,
    tier: tierKey || metadataTierKey || 'unknown',
    sessionId: session.id,
    customerId: session.customer,
    subscriptionId: session.subscription,
    amountCents: session.amount_total,
    currency: session.currency,
    status: 'completed',
  });

  // One-time scan pack purchase (credit grant, no tier change)
  if (purchaseType === 'scan_pack') {
    const packKey = String(session.metadata?.pack_key || '');
    const userRecord = await User.findById(userId);
    const currentTier = String(userRecord?.tier || 'observer').toLowerCase();
    const bonusPercent = getPackBonusPercentForTier(currentTier);
    const grant = await grantPackCreditsFromCheckoutSession({
      userId,
      packKey,
      stripeSessionId: session.id,
      stripePaymentIntentId: session.payment_intent || null,
      amountCents: typeof session.amount_total === 'number' ? session.amount_total : null,
      currency: session.currency || 'usd',
      bonusPercent,
      bonusSource: bonusPercent > 0 ? `tier-pack-boost:${currentTier}` : 'standard-pack',
    }, _client as any);

    console.log(
      `[Checkout Completed] Scan pack processed for user ${userId}: granted=${grant.granted} +${grant.creditsAdded}, remaining=${grant.totalRemaining}`
    );
    return;
  }

  if (purchaseType === 'evidence_credit_pack') {
    const packKey = String(session.metadata?.pack_key || '');
    const grant = await grantEvidenceCreditPackFromCheckoutSession({
      userId,
      packKey,
      stripeSessionId: session.id,
      stripePaymentIntentId: session.payment_intent || null,
      amountCents: typeof session.amount_total === 'number' ? session.amount_total : null,
      currency: session.currency || 'usd',
    }, _client as any);

    console.log(
      `[Checkout Completed] Evidence credit pack processed for user ${userId}: granted=${grant.granted} +${grant.creditsAdded}, remaining=${grant.totalRemaining}`,
    );
    return;
  }

  // External agent suite purchase (credit grant, no canonical tier change)
  if (purchaseType === 'agent_suite_credits') {
    const planKey = String(session.metadata?.agent_suite_plan || '').trim().toLowerCase();
    const plan = getAgentSuitePlan(planKey);
    const credits = Number(session.metadata?.monthly_credits || plan?.monthlyCredits || 0);

    if (credits > 0) {
      await appendCreditLedgerEvent({
        userId,
        type: 'topup',
        delta: credits,
        source: 'stripe',
        requestId: `agent-suite:${session.id}`,
        stripeEventId: session.id,
        client: _client as any,
        metadata: {
          purchase_type: 'agent_suite_credits',
          agent_suite_plan: planKey || null,
          monthly_credits: credits,
          tools_access: Number(session.metadata?.tools_access || plan?.toolsAccess || 0),
          session_id: session.id,
        },
      });
      console.log(
        `[Checkout Completed] Agent suite credits granted for user ${userId}: +${credits} plan=${planKey || 'unknown'}`
      );
    } else {
      console.warn(
        `[Checkout Completed] Agent suite purchase missing credit quantity for user ${userId} session=${session.id}`
      );
    }
    return;
  }

  if (purchaseType === 'one_time' && tierKey === 'scorefix' && session.payment_status === 'paid') {
    const workspaceId = String(session.metadata?.workspaceId || session.metadata?.workspace_id || '').trim() || null;
    const purchasedAt = new Date();
    const expiresAt = new Date(purchasedAt.getTime() + (CANONICAL_BILLING_PLANS.scorefix.reAuditWindowDays || 30) * 86_400_000);
    await db.query(
      `INSERT INTO one_time_purchases (
         workspace_id, user_id, plan_key, stripe_customer_id, stripe_session_id,
         stripe_payment_intent_id, stripe_price_id, status, purchased_at, expires_at, metadata
       ) VALUES ($1, $2, 'scorefix', $3, $4, $5, $6, 'active', $7, $8, $9)
       ON CONFLICT (stripe_session_id)
       DO UPDATE SET status = 'active', expires_at = EXCLUDED.expires_at, updated_at = NOW()`,
      [workspaceId, userId, session.customer || null, session.id, session.payment_intent || null, sessionPriceId || null, purchasedAt.toISOString(), expiresAt.toISOString(), session.metadata || {}]
    );
    console.log(`[Checkout Completed] Score Fix entitlement active for user ${userId} until ${expiresAt.toISOString()}`);
    // The purchase includes 250 repair credits; each Auto Score Fix job costs 10.
    const grant = await grantScoreFixRepairCredits(
      { userId, purchaseRef: session.id, provider: 'stripe' },
      _client as any,
    );
    console.log(
      `[Checkout Completed] Score Fix credits for user ${userId}: granted=${grant.granted} +${grant.creditsAdded}, balance=${grant.totalRemaining}`
    );
    return;
  }

  // Update user tier for subscription checkout, only if payment was collected or not required (trial/coupon)
  const paymentStatus = session.payment_status; // 'paid' | 'unpaid' | 'no_payment_required'
  if (tierKey && (paymentStatus === 'paid' || paymentStatus === 'no_payment_required')) {
    const billingPeriod = String(session.metadata?.billing_period || 'monthly');
    await updateUserTierTransactional(userId, tierKey, session.subscription, billingPeriod, _client);

    if (session.subscription) {
      await upsertSubscriptionRecordTransactional({
        userId,
        stripeSubscriptionId: String(session.subscription),
        status: paymentStatus === 'paid' ? 'active' : 'trialing',
        priceId: null,
        currentPeriodEnd: null,
      }, _client);
    }

    // Mark trial as converted if user was on a trial
    handleTrialConversionFromStripe(userId, tierKey).catch((err: any) => {
      console.warn(`[Checkout Completed] Trial conversion tracking failed (non-fatal):`, err?.message);
    });
  } else if (tierKey) {
    console.warn(`[Checkout Completed] Skipping tier upgrade, payment_status=${paymentStatus}`, {
      sessionId: session.id, userId, tierKey,
    });
    return;
  }

  console.log(`[Checkout Completed] User ${userId} upgraded to ${tierKey} (payment_status=${paymentStatus})`);

  if (userId && tierKey) {
    createUserNotification({
      userId,
      eventType: 'plan_upgraded',
      title: `Upgraded to ${tierKey.charAt(0).toUpperCase() + tierKey.slice(1)}`,
      message: `Your plan has been upgraded to ${tierKey}. Enjoy your new features!`,
      metadata: { tier: tierKey, stripeSessionId: session.id },
      referenceId: `checkout.session:${session.id}`,
    }).catch((err: any) => { console.warn('[Checkout] Notification failed:', err?.message); });

    trackEvent(
      'plan_upgraded',
      {
        source: 'checkout.session.completed',
        tier: tierKey,
        stripeSessionId: String(session.id || ''),
        subscriptionId: String(session.subscription || ''),
      },
      userId,
    );

    // Send payment confirmation email (non-blocking)
    const user = await User.findById(userId);
    if (user?.email) {
      const amountCents = typeof session.amount_total === 'number' ? session.amount_total : 0;
      const amountFormatted = `$${(amountCents / 100).toFixed(2)}`;
      const billingPeriod = String(session.metadata?.billing_period || 'monthly');
      const tierLabel = tierKey.charAt(0).toUpperCase() + tierKey.slice(1);
      sendPaymentConfirmationEmail({
        to: user.email,
        userName: user.name,
        tierName: tierLabel,
        amountFormatted,
        billingPeriod,
        invoiceUrl: session.invoice ? null : null, // invoice URL not available on checkout session
        requestId: `checkout.session.completed:${session.id}`,
        userId,
        emailType: 'payment_confirmation',
      }).catch((err: any) => {
        console.error('[Checkout Completed] Payment confirmation email failed (non-fatal):', err?.message);
      });
    }
  }
}

/**
 * Handle expired checkout session
 */
async function handleCheckoutExpired(session: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Checkout Expired] Session: ${session.id}`);
  await markPaymentSessionFailedTransactional(_client, session.id);
}

/**
 * Handle new subscription created
 */
async function handleSubscriptionCreated(subscription: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Subscription Created] ID: ${subscription.id}`);
  const db = _client ?? getPool();

  const userId = subscription.metadata?.userId;
  const priceId = firstSubscriptionPriceId(subscription) || '';
  const canonicalPrice = findPlanByStripePriceId(priceId);
  const tierKey = canonicalPrice?.planKey || getTierFromPriceId(priceId) || subscription.metadata?.tier_key;
  const workspaceId = String(subscription.metadata?.workspaceId || subscription.metadata?.workspace_id || '').trim() || null;
  const stripeCustomerId = String(subscription.customer || '');

  if (userId && stripeCustomerId) {
    await db.query(
      `UPDATE users
       SET stripe_customer_id = COALESCE(stripe_customer_id, $2),
           stripe_subscription_id = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [userId, stripeCustomerId, String(subscription.id)]
    );
  }

  if (userId) {
    await upsertSubscriptionRecordTransactional({
      userId,
      workspaceId,
      stripeCustomerId,
      stripeSubscriptionId: String(subscription.id),
      status: mapSubscriptionStatus(subscription.status),
      priceId: priceId || null,
      planKey: tierKey || null,
      billingInterval: canonicalPrice?.interval || subscription.metadata?.billing_period || null,
      currentPeriodStart: stripeTimestamp(subscription.current_period_start),
      currentPeriodEnd: stripeTimestamp(subscription.current_period_end),
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      trialEnd: stripeTimestamp(subscription.trial_end),
    }, _client);
  }

  // Only upgrade tier for active or trialing subscriptions, skip incomplete/unpaid
  const safeStatuses = ['active', 'trialing'];
  if (userId && tierKey && safeStatuses.includes(subscription.status)) {
    const billingPeriod = String(subscription.metadata?.billing_period || 'monthly');
    await updateUserTierTransactional(userId, tierKey, subscription.id, billingPeriod, _client);

    // If the subscription starts in a trial, record trial_ends_at so the entitlement
    // guard can enforce the 14-day deadline.
    if (subscription.status === 'trialing' && subscription.trial_end) {
      const trialEndsAt = new Date(subscription.trial_end * 1000);
      await db.query(
        `UPDATE users SET trial_ends_at = $2, trial_used = TRUE, updated_at = NOW() WHERE id = $1`,
        [userId, trialEndsAt.toISOString()]
      );
      console.log(`[Subscription Created] User ${userId} started trial until ${trialEndsAt.toISOString()}`);
    }

    await upsertPaymentBySubscriptionIdTransactional(_client, {
      userId,
      tier: tierKey || 'unknown',
      subscriptionId: String(subscription.id),
      customerId: stripeCustomerId,
      subscriptionStatus: mapSubscriptionStatus(subscription.status),
      currentPeriodEnd: new Date(subscription.current_period_end * 1000),
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    });

    // Send subscription activated email (non-blocking)
    const user = await User.findById(userId);
    if (user?.email) {
      const tierLabel = tierKey.charAt(0).toUpperCase() + tierKey.slice(1);
      const tierLimits = getTierLimits(tierKey);
      const features: string[] = [
        `${tierLimits?.auditsPerMonth || '?'} scans per month`,
      ];
      if (tierKey === 'alignment') {
        features.push('Competitor tracking', 'Reverse engineering tools', 'Report exports & history');
      } else if (tierKey === 'signal') {
        features.push('Triple-Check AI (3-model validation)', 'Citation testing', 'API access & webhooks', 'White-label exports');
      }
      sendSubscriptionActivatedEmail({
        to: user.email,
        userName: user.name,
        tierName: tierLabel,
        features,
        requestId: `subscription.created:${subscription.id}`,
        userId,
        emailType: 'subscription_activated',
      }).catch((err: any) => {
        console.error('[Subscription Created] Activated email failed (non-fatal):', err?.message);
      });
    }
  }
}

/**
 * Handle subscription updates (upgrade, downgrade, status change)
 */
export async function handleSubscriptionUpdated(subscription: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Subscription Updated] ID: ${subscription.id}, Status: ${subscription.status}`);
  const db = _client ?? getPool();

  const userId = subscription.metadata?.userId;

  // Get the new tier from the Stripe-confirmed price, never from client input.
  const priceId = firstSubscriptionPriceId(subscription) || '';
  const canonicalPrice = findPlanByStripePriceId(priceId);
  const newTierKey = canonicalPrice?.planKey || getTierFromPriceId(priceId) || subscription.metadata?.tier_key;
  const workspaceId = String(subscription.metadata?.workspaceId || subscription.metadata?.workspace_id || '').trim() || null;
  const stripeCustomerId = String(subscription.customer || '');

  if (userId && stripeCustomerId) {
    await db.query(
      `UPDATE users
       SET stripe_customer_id = COALESCE(stripe_customer_id, $2),
           stripe_subscription_id = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [userId, stripeCustomerId, String(subscription.id)]
    );
  }

  if (userId) {
    await upsertSubscriptionRecordTransactional({
      userId,
      workspaceId,
      stripeCustomerId,
      stripeSubscriptionId: String(subscription.id),
      status: mapSubscriptionStatus(subscription.status),
      priceId: priceId || null,
      planKey: newTierKey || null,
      billingInterval: canonicalPrice?.interval || subscription.metadata?.billing_period || null,
      currentPeriodStart: stripeTimestamp(subscription.current_period_start),
      currentPeriodEnd: stripeTimestamp(subscription.current_period_end),
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      trialEnd: stripeTimestamp(subscription.trial_end),
    }, _client);
  }

  // Update payment record
  await upsertPaymentBySubscriptionIdTransactional(_client, {
    userId,
    tier: newTierKey || 'observer',
    subscriptionId: String(subscription.id),
    customerId: stripeCustomerId,
    subscriptionStatus: mapSubscriptionStatus(subscription.status),
    currentPeriodEnd: new Date(subscription.current_period_end * 1000),
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
  });

  // Handle status-based tier changes
  if (subscription.status === 'active' && userId && newTierKey) {
    const billingPeriod = String(subscription.metadata?.billing_period || 'monthly');
    await updateUserTierTransactional(userId, newTierKey, String(subscription.id), billingPeriod, _client);

    createUserNotification({
      userId,
      eventType: 'plan_upgraded',
      title: `Plan Updated`,
      message: `Your subscription is now active on the ${newTierKey} plan.`,
      metadata: { tier: newTierKey },
      referenceId: `subscription.updated:${subscription.id}`,
    }).catch((err: any) => { console.warn('[Subscription Updated] Notification failed:', err?.message); });

    trackEvent(
      'plan_upgraded',
      {
        source: 'customer.subscription.updated',
        tier: newTierKey,
        subscriptionId: String(subscription.id || ''),
        status: String(subscription.status || ''),
      },
      userId,
    );
  } else if (['canceled', 'unpaid', 'incomplete_expired'].includes(subscription.status) && userId) {
    // Hard-cancel statuses: downgrade immediately
    await updateUserTierTransactional(userId, 'observer', null, null, _client);
    await db.query(
      `UPDATE users SET trial_ends_at = NULL, updated_at = NOW() WHERE id = $1`,
      [userId]
    );
    createUserNotification({
      userId,
      eventType: 'plan_downgraded',
      title: 'Plan Downgraded',
      message: `Your subscription status changed to ${subscription.status}. You've been moved to the Observer plan.`,
      metadata: { reason: subscription.status },
      referenceId: `subscription.updated:${subscription.id}:downgrade`,
    }).catch((err: any) => { console.warn('[Subscription Updated] Downgrade notification failed:', err?.message); });
  } else if (subscription.status === 'past_due' && userId) {
    // Grace period: 3 days before downgrade. Notify immediately but don't revoke access yet.
    const gracePeriodDays = 3;
    const graceCutoff = new Date(Date.now() - gracePeriodDays * 24 * 60 * 60 * 1000);
    const subCurrentPeriodEnd = subscription.current_period_end
      ? new Date(subscription.current_period_end * 1000)
      : null;

    // Only downgrade if grace window has passed (current_period_end + 3 days ago)
    if (subCurrentPeriodEnd && subCurrentPeriodEnd < graceCutoff) {
      await updateUserTierTransactional(userId, 'observer', null, null, _client);
      await db.query(
        `UPDATE users SET trial_ends_at = NULL, updated_at = NOW() WHERE id = $1`,
        [userId]
      );
      createUserNotification({
        userId,
        eventType: 'plan_downgraded',
        title: 'Plan Downgraded',
        message: 'Your payment is overdue and the grace period has ended. You\'ve been moved to the Observer plan.',
        metadata: { reason: 'past_due_grace_expired' },
        referenceId: `subscription.updated:${subscription.id}:past_due_downgrade`,
      }).catch((err: any) => { console.warn('[Subscription Updated] Downgrade notification failed:', err?.message); });
    } else {
      // Within grace window — send warning but keep access
      createUserNotification({
        userId,
        eventType: 'payment_past_due',
        title: 'Payment Past Due',
        message: `Your payment failed. Please update your payment method within ${gracePeriodDays} days to keep your plan.`,
        metadata: { reason: 'past_due', grace_period_days: gracePeriodDays },
        referenceId: `subscription.updated:${subscription.id}:past_due`,
      }).catch((err: any) => { console.warn('[Subscription Updated] Past-due notification failed:', err?.message); });
    }
  }
}


async function handleSubscriptionTrialWillEnd(subscription: any, _client?: StripeWebhookLedgerClient) {
  const db = _client ?? getPool();
  const userId = subscription.metadata?.userId;
  if (!userId) return;
  const priceId = firstSubscriptionPriceId(subscription) || '';
  const canonicalPrice = findPlanByStripePriceId(priceId);
  await upsertSubscriptionRecordTransactional({
    userId,
    workspaceId: String(subscription.metadata?.workspaceId || subscription.metadata?.workspace_id || '').trim() || null,
    stripeCustomerId: String(subscription.customer || '') || null,
    stripeSubscriptionId: String(subscription.id),
    status: mapSubscriptionStatus(subscription.status),
    priceId: priceId || null,
    planKey: canonicalPrice?.planKey || getTierFromPriceId(priceId) || subscription.metadata?.tier_key || null,
    billingInterval: canonicalPrice?.interval || subscription.metadata?.billing_period || null,
    currentPeriodStart: stripeTimestamp(subscription.current_period_start),
    currentPeriodEnd: stripeTimestamp(subscription.current_period_end),
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    trialEnd: stripeTimestamp(subscription.trial_end),
  }, _client);
  await db.query(`UPDATE users SET trial_ends_at = $2, updated_at = NOW() WHERE id = $1`, [userId, stripeTimestamp(subscription.trial_end)]);
}

/**
 * Handle subscription deletion/cancellation
 */
export async function handleSubscriptionDeleted(subscription: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Subscription Deleted] ID: ${subscription.id}`);
  const db = _client ?? getPool();

  const userId = subscription.metadata?.userId;
  const priceId = firstSubscriptionPriceId(subscription) || '';
  const canonicalPrice = findPlanByStripePriceId(priceId);
  const workspaceId = String(subscription.metadata?.workspaceId || subscription.metadata?.workspace_id || '').trim() || null;

  // Update payment record
  await markPaymentSubscriptionCanceledTransactional(_client, String(subscription.id));

  // Downgrade user to free tier
  if (userId) {
    await upsertSubscriptionRecordTransactional({
      userId,
      workspaceId,
      stripeCustomerId: String(subscription.customer || '') || null,
      stripeSubscriptionId: String(subscription.id),
      status: 'canceled',
      priceId: priceId || null,
      planKey: canonicalPrice?.planKey || null,
      billingInterval: canonicalPrice?.interval || null,
      currentPeriodStart: stripeTimestamp(subscription.current_period_start),
      currentPeriodEnd: stripeTimestamp(subscription.current_period_end),
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      trialEnd: stripeTimestamp(subscription.trial_end),
    }, _client);
    await updateUserTierTransactional(userId, 'observer', null, null, _client);
    await db.query(
      `UPDATE users SET trial_ends_at = NULL, updated_at = NOW() WHERE id = $1`,
      [userId]
    );
    console.log(`[Subscription Deleted] User ${userId} downgraded to observer tier`);

    createUserNotification({
      userId,
      eventType: 'plan_canceled',
      title: 'Subscription Canceled',
      message: 'Your subscription has been canceled. You\'ve been moved to the free Observer plan.',
      metadata: { subscriptionId: subscription.id },
      referenceId: `subscription.deleted:${subscription.id}`,
    }).catch((err: any) => { console.warn('[Subscription Deleted] Notification failed:', err?.message); });

    // Send cancellation email (non-blocking)
    const user = await User.findById(userId);
    if (user?.email) {
      const tierKey = subscription.metadata?.tier_key || getTierFromPriceId(priceId) || 'unknown';
      const tierLabel = tierKey.charAt(0).toUpperCase() + tierKey.slice(1);
      sendSubscriptionCancelledEmail({
        to: user.email,
        userName: user.name,
        tierName: tierLabel,
        requestId: `subscription.deleted:${subscription.id}`,
        userId,
        emailType: 'subscription_cancelled',
      }).catch((err: any) => {
        console.error('[Subscription Deleted] Cancelled email failed (non-fatal):', err?.message);
      });
    }
  }
}

async function upsertSubscriptionRecordTransactional(args: {
  userId: string;
  workspaceId?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId: string;
  status: string;
  priceId: string | null;
  planKey?: string | null;
  billingInterval?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd?: boolean | null;
  trialEnd?: string | null;
}, client?: StripeWebhookLedgerClient) {
  const db = client ?? getPool();
  const canonical = args.priceId ? findPlanByStripePriceId(args.priceId) : null;
  const planKey = args.planKey || canonical?.planKey || null;
  const billingInterval = args.billingInterval || canonical?.interval || null;
  await db.query(
    `INSERT INTO subscriptions (
       user_id, workspace_id, stripe_customer_id, stripe_subscription_id, status,
       price_id, stripe_price_id, plan_key, billing_interval, current_period_start,
       current_period_end, cancel_at_period_end, trial_end, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8, $9, $10, $11, $12, NOW())
     ON CONFLICT (stripe_subscription_id)
     DO UPDATE SET workspace_id = COALESCE(EXCLUDED.workspace_id, subscriptions.workspace_id),
                   stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, subscriptions.stripe_customer_id),
                   status = EXCLUDED.status,
                   price_id = EXCLUDED.price_id,
                   stripe_price_id = EXCLUDED.stripe_price_id,
                   plan_key = COALESCE(EXCLUDED.plan_key, subscriptions.plan_key),
                   billing_interval = COALESCE(EXCLUDED.billing_interval, subscriptions.billing_interval),
                   current_period_start = COALESCE(EXCLUDED.current_period_start, subscriptions.current_period_start),
                   current_period_end = EXCLUDED.current_period_end,
                   cancel_at_period_end = EXCLUDED.cancel_at_period_end,
                   trial_end = COALESCE(EXCLUDED.trial_end, subscriptions.trial_end),
                   updated_at = NOW()`,
    [
      args.userId,
      args.workspaceId ?? null,
      args.stripeCustomerId ?? null,
      args.stripeSubscriptionId,
      args.status,
      args.priceId,
      planKey,
      billingInterval,
      args.currentPeriodStart ?? null,
      args.currentPeriodEnd,
      Boolean(args.cancelAtPeriodEnd),
      args.trialEnd ?? null,
    ]
  );
}

/**
 * Handle successful invoice payment
 */
export async function handleInvoicePaid(invoice: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Invoice Paid] ID: ${invoice.id}, Subscription: ${invoice.subscription}`);

  if (!invoice.subscription) return; // Skip one-time invoices

  // Record the successful payment
  await markInvoicePaidTransactional(_client, String(invoice.subscription), invoice.id);

  // Recurring external-agent plan renewals should mint monthly credits on each cycle.
  // Idempotency is guaranteed by request_id keyed to invoice.id.
  const billingReason = String(invoice?.billing_reason || '').toLowerCase();
  console.log('[handleInvoicePaid] billingReason:', billingReason);
  if (billingReason !== 'subscription_cycle') return;

  const db = _client ?? getPool();
  const paymentRowResult = await db.query(
    `SELECT user_id, tier
     FROM payments
     WHERE stripe_subscription_id = $1
     ORDER BY updated_at DESC
     LIMIT 1`,
    [String(invoice.subscription)],
  );
  const paymentRow = paymentRowResult.rows?.[0];
  console.log('[handleInvoicePaid] paymentRowResult.rows:', paymentRowResult.rows);
  if (!paymentRow?.user_id) return;

  const plan = getAgentSuitePlanFromPaymentTier(String(paymentRow.tier || ''));
  console.log('[handleInvoicePaid] resolved plan:', plan);
  if (!plan) return;

  // Ensure a ledger insert is attempted on the webhook DB client to maintain
  // transactional visibility for replayed Stripe events. Append below
  // still called (idempotent) to keep canonical flow.
  const manualInsert = await db.query(
    `INSERT INTO credit_ledger (id, user_id, type, delta, source, request_id, stripe_event_id, metadata)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, NULLIF($5, ''), NULLIF($6, ''), $7)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      String(paymentRow.user_id),
      'subscription_grant',
      Number(plan.monthlyCredits || 0),
      'stripe',
      `agent-suite-renewal:${String(invoice.id || '')}`,
      String(invoice.id || ''),
      JSON.stringify({
        purchase_type: 'agent_suite_credits',
        grant_reason: 'invoice.paid.subscription_cycle',
        invoice_id: String(invoice.id || ''),
        subscription_id: String(invoice.subscription || ''),
        agent_suite_plan: plan.key,
        monthly_credits: plan.monthlyCredits,
      }),
    ],
  );

  console.log('[handleInvoicePaid] manual credit_ledger insert result rows:', manualInsert.rows?.length || 0);

  console.log('[handleInvoicePaid] grant plan:', plan);

  const grant = await appendCreditLedgerEvent({
    userId: String(paymentRow.user_id),
    type: 'subscription_grant',
    delta: Number(plan.monthlyCredits || 0),
    source: 'stripe',
    requestId: `agent-suite-renewal:${String(invoice.id || '')}`,
    stripeEventId: String(invoice.id || ''),
    client: _client as any,
    metadata: {
      purchase_type: 'agent_suite_credits',
      grant_reason: 'invoice.paid.subscription_cycle',
      invoice_id: String(invoice.id || ''),
      subscription_id: String(invoice.subscription || ''),
      agent_suite_plan: plan.key,
      monthly_credits: plan.monthlyCredits,
    },
  });

  console.log('[handleInvoicePaid] appendCreditLedgerEvent result:', grant);

  if (grant.inserted) {
    console.log(
      `[Invoice Paid] Agent suite renewal credits granted for user ${paymentRow.user_id}: +${plan.monthlyCredits} (${plan.key}) invoice=${invoice.id}`,
    );
  }
}

/**
 * Handle failed invoice payment
 */
export async function handleInvoicePaymentFailed(invoice: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Invoice Payment Failed] ID: ${invoice.id}, Subscription: ${invoice.subscription}`);

  const subscriptionId = invoice.subscription;
  if (!subscriptionId) return;

  // Update payment record
  const payment = await markInvoicePaymentFailedTransactional(_client, subscriptionId, invoice.id);

  // Optionally restrict user access after failed payment
  if (payment?.user_id) {
    const userId = payment.user_id;
    console.log(`[Invoice Failed] User ${userId} has a failed payment`);

    // Downgrade user to observer if this is a repeated failure (attempt_count ≥ 3)
    // Stripe retries up to 3-4 times by default. After the 3rd attempt, restrict access
    // so users don't retain paid features indefinitely on a failed subscription.
    const attemptCount = typeof invoice.attempt_count === 'number' ? invoice.attempt_count : 1;
    if (attemptCount >= 3) {
      await updateUserTierTransactional(userId, 'observer', null, null, _client);
      console.warn(`[Invoice Failed] User ${userId} downgraded to observer after ${attemptCount} failed payment attempts`);
      createUserNotification({
        userId,
        eventType: 'payment_failed_downgrade',
        title: 'Account Downgraded',
        message: 'Your payment has failed multiple times. Your account has been moved to the free Observer plan. Please update your payment method to restore access.',
        metadata: { subscriptionId, invoiceId: invoice.id, attemptCount },
        referenceId: `invoice.payment_failed:${invoice.id}:downgrade`,
      }).catch((err: any) => { console.warn('[Invoice Failed] Downgrade notification failed:', err?.message); });
    }

    // Send payment failed email (non-blocking)
    const user = await User.findById(userId);
    if (user?.email) {
      const hostedInvoiceUrl = typeof invoice.hosted_invoice_url === 'string' ? invoice.hosted_invoice_url : null;
      sendPaymentFailedEmail({
        to: user.email,
        userName: user.name,
        invoiceUrl: hostedInvoiceUrl,
        requestId: `invoice.payment_failed:${invoice.id}`,
        userId,
        emailType: 'payment_failed',
      }).catch((err: any) => {
        console.error('[Invoice Failed] Payment failed email failed (non-fatal):', err?.message);
      });
    }
  }
}

/**
 * Handle successful one-time payment (e.g., buyout).
 * checkout.session.completed is the canonical grant path for all checkout flows;
 * this handler only fires for direct PaymentIntent creation (not checkout), so it
 * validates metadata carefully before acting.
 */
async function handlePaymentIntentSucceeded(paymentIntent: any, _client?: StripeWebhookLedgerClient) {
  const db = _client ?? getPool();
  const piId: string = String(paymentIntent.id || '');
  console.log(`[Payment Intent Succeeded] ID: ${piId}`);

  const userId: string | undefined = paymentIntent.metadata?.userId;
  const tierKey: string | undefined = paymentIntent.metadata?.tier_key;
  const amountReceived: number = paymentIntent.amount_received ?? 0;

  if (!userId || !tierKey) {
    // PI without user metadata — may be a Stripe Connect PI or unrelated charge; skip silently.
    return;
  }

  // Guard: only act on known one-time tier keys to prevent metadata spoofing
  const ONE_TIME_TIER_KEYS = ['buyout', 'scorefix'] as const;
  if (!ONE_TIME_TIER_KEYS.includes(tierKey as any)) {
    console.log(`[Payment Intent Succeeded] Ignoring unknown tier_key=${tierKey} for user=${userId}`);
    return;
  }

  if (amountReceived <= 0) {
    console.warn(`[Payment Intent Succeeded] Zero amount for PI=${piId} user=${userId} — skipping tier grant`);
    return;
  }

  // Record payment if not already present (keyed by stripe_last_event_id = PI id)
  await db.query(
    `INSERT INTO payments (user_id, tier, method, status, metadata, stripe_last_event_id, completed_at, updated_at)
     VALUES ($1, $2, 'stripe_payment_intent', 'completed', $3::jsonb, $4, NOW(), NOW())
     ON CONFLICT (stripe_last_event_id) WHERE stripe_last_event_id IS NOT NULL DO NOTHING`,
    [userId, tierKey, JSON.stringify({ paymentIntentId: piId, amountReceived }), piId]
  );

  if (tierKey === 'buyout') {
    await updateUserTierTransactional(userId, 'signal', null, null, _client);
    console.log(`[Buyout Complete] User ${userId} granted signal tier via PI ${piId}`);
  }
}

/**
 * Handle charge refunds (charge.refunded).
 * Reverses credit grants for one-time purchases; subscription refunds are handled
 * via subscription.deleted → observer downgrade, so we only act on one-time purchases here.
 */
async function handleChargeRefunded(charge: any, _client?: StripeWebhookLedgerClient) {
  const db = _client ?? getPool();
  const chargeId: string = String(charge.id || '');
  const piId: string = String(charge.payment_intent || '');
  const amountRefunded: number = charge.amount_refunded ?? 0;
  const fullyRefunded: boolean = charge.refunded === true;

  console.log(`[Charge Refunded] charge=${chargeId} pi=${piId} amount_refunded=${amountRefunded} fully=${fullyRefunded}`);

  if (!piId) return;

  // ScoreFix is a one-time add-on, not a tier: a full refund ends the add-on
  // and takes back the unspent repair credits, but leaves the subscription alone.
  if (fullyRefunded) {
    const scorefixPurchase = await db.query(
      `UPDATE one_time_purchases
          SET status = 'refunded', updated_at = NOW()
        WHERE stripe_payment_intent_id = $1 AND plan_key = 'scorefix' AND status <> 'refunded'
        RETURNING user_id, stripe_session_id`,
      [piId],
    );
    for (const row of scorefixPurchase.rows || []) {
      if (!row.user_id || !row.stripe_session_id) continue;
      const { revoked } = await revokeScoreFixRepairCredits(
        { userId: String(row.user_id), purchaseRef: String(row.stripe_session_id) },
        db as any,
      );
      console.log(`[Charge Refunded] Score Fix add-on refunded for user=${row.user_id}; revoked ${revoked} unspent credits`);
    }
  }

  // Look up the payment record tied to this PI
  const result = await db.query(
    `SELECT user_id, tier FROM payments
     WHERE metadata ->> 'paymentIntentId' = $1 AND status = 'completed'
     LIMIT 1`,
    [piId]
  );

  const payment = result.rows[0];
  if (!payment) {
    console.log(`[Charge Refunded] No completed payment found for PI=${piId} — nothing to reverse`);
    return;
  }

  const { user_id: userId, tier: tierKey } = payment;

  // Mark the payment as refunded
  await db.query(
    `UPDATE payments
     SET status = 'refunded', updated_at = NOW(),
         metadata = metadata || $2::jsonb
     WHERE metadata ->> 'paymentIntentId' = $1`,
    [piId, JSON.stringify({ refundedAt: new Date().toISOString(), amountRefunded, fullyRefunded })]
  );

  // For one-time purchases (buyout/scorefix), revoke entitlements on full refund
  if (fullyRefunded && ['buyout', 'signal'].includes(tierKey)) {
    await updateUserTierTransactional(userId, 'observer', null, null, _client);
    console.log(`[Charge Refunded] Revoked tier=${tierKey} for user=${userId} after full refund`);

    createUserNotification({
      userId,
      eventType: 'plan_downgraded',
      title: 'Refund Processed',
      message: 'Your refund has been processed. Your account has been moved to the Observer plan.',
      metadata: { reason: 'charge_refunded', chargeId, amountRefunded },
      referenceId: `charge.refunded:${chargeId}`,
    }).catch((err: any) => { console.warn('[Charge Refunded] Notification failed:', err?.message); });
  }

  if (fullyRefunded && tierKey === 'evidence_credit_pack') {
    const tx = await db.query(
      `SELECT user_id, pack_key, credits_added
         FROM scan_pack_transactions
        WHERE stripe_payment_intent_id = $1
        ORDER BY created_at DESC
        LIMIT 1`,
      [piId],
    );
    const row = tx.rows[0];
    if (!row) return;

    const purchasedBalance = await getAvailablePurchasedEvidenceCredits(userId);
    const grantedCredits = Math.max(0, Number(row.credits_added || 0));
    const removableCredits = Math.min(purchasedBalance, grantedCredits);
    const shortfall = Math.max(0, grantedCredits - removableCredits);

    if (removableCredits > 0) {
      await db.query(
        `INSERT INTO scan_pack_credits (user_id, credits_remaining)
         VALUES ($1, 0)
         ON CONFLICT (user_id) DO NOTHING`,
        [userId],
      );
      await db.query(
        `UPDATE scan_pack_credits
            SET credits_remaining = ROUND((GREATEST(credits_remaining - $2, 0))::numeric, 2),
                updated_at = NOW()
          WHERE user_id = $1`,
        [userId, removableCredits],
      );
      await appendCreditLedgerEvent({
        userId,
        type: 'refund',
        delta: -removableCredits,
        source: 'stripe',
        requestId: `evidence-pack:refund:${piId}`,
        metadata: {
          event: 'REFUND',
          chargeId,
          paymentIntentId: piId,
          packKey: String(row.pack_key || ''),
          grantedCredits,
          refundedCredits: removableCredits,
          shortfallAdjustment: shortfall,
        },
        client: db as any,
      });
    }

    if (shortfall > 0) {
      await appendCreditLedgerEvent({
        userId,
        type: 'adjustment',
        delta: 0,
        source: 'stripe',
        requestId: `evidence-pack:adjustment:${piId}`,
        metadata: {
          event: 'ADJUSTMENT',
          reason: 'refund_exceeded_unused_purchased_credits',
          chargeId,
          paymentIntentId: piId,
          packKey: String(row.pack_key || ''),
          shortfall,
        },
        client: db as any,
      }).catch(() => ({ inserted: false }));
    }
  }
}

/**
 * Handle failed one-time payment
 */
async function handlePaymentIntentFailed(paymentIntent: any, _client?: StripeWebhookLedgerClient) {
  console.log(`[Payment Intent Failed] ID: ${paymentIntent.id}`);
  const db = _client ?? getPool();

  // Update any associated payment record
  await db.query(
    `UPDATE payments
     SET status = 'failed',
         failed_at = NOW(),
         updated_at = NOW()
     WHERE metadata ->> 'paymentIntentId' = $1`,
    [paymentIntent.id]
  );
}

async function handleConnectAccountUpdated(accountEventObject: any, connectedAccountId: string | null, livemode: boolean) {
  const accountId = connectedAccountId || accountEventObject?.id || accountEventObject?.related_object?.id || 'unknown';
  console.log(
    `[Connect Webhook] account.updated | account=${accountId} | livemode=${livemode}`
  );
}

async function handleConnectCapabilityStatusUpdated(
  eventType: string,
  accountEventObject: any,
  connectedAccountId: string | null,
  livemode: boolean
) {
  const accountId = connectedAccountId || accountEventObject?.id || accountEventObject?.related_object?.id || 'unknown';
  console.log(
    `[Connect Webhook] capability_status_updated | event=${eventType} | account=${accountId} | livemode=${livemode}`
  );
}

async function handleConnectAccountClosed(accountEventObject: any, connectedAccountId: string | null, livemode: boolean) {
  const accountId = connectedAccountId || accountEventObject?.id || accountEventObject?.related_object?.id || 'unknown';
  console.log(
    `[Connect Webhook] account.closed | account=${accountId} | livemode=${livemode}`
  );
}

async function handleConnectAccountPersonUpdated(personEventObject: any, connectedAccountId: string | null, livemode: boolean) {
  const accountId = connectedAccountId || personEventObject?.account || personEventObject?.related_object?.id || 'unknown';
  const personId = personEventObject?.id || 'unknown';
  console.log(
    `[Connect Webhook] account_person.updated | account=${accountId} | person=${personId} | livemode=${livemode}`
  );
}

async function handleConnectPayoutFailed(payout: any, connectedAccountId: string | null, livemode: boolean) {
  const accountId = connectedAccountId || payout?.destination || payout?.account || 'unknown';
  console.warn(
    `[Connect Webhook] payout.failed | account=${accountId} | payout=${payout?.id || 'unknown'} | livemode=${livemode}`
  );
}

async function handleConnectPaymentIntentSucceeded(paymentIntent: any, connectedAccountId: string | null, livemode: boolean) {
  console.log(
    `[Connect Webhook] payment_intent.succeeded | account=${connectedAccountId || 'unknown'} | payment_intent=${paymentIntent?.id || 'unknown'} | livemode=${livemode}`
  );
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Update user's tier in the database
 */
async function updateUserTier(userId: string, tierKey: string, subscriptionId: string | null, billingPeriod: string | null = null) {
  const canonicalTier = canonicalizeBillingTier(tierKey);
  const existingUser = await User.findById(userId);
  const previousTier = String((existingUser as any)?.tier || 'observer').toLowerCase();
  const tierRank: Record<string, number> = {
    observer: 0,
    starter: 1,
    alignment: 2,
    signal: 3,
    agency: 4,
    scorefix: 5,
  };

  await User.findByIdAndUpdate(userId, {
    tier: canonicalTier,
    stripe_subscription_id: subscriptionId,
  });

  if (!TIER_LIMITS[canonicalTier as CanonicalTier]?.hasApiAccess) {
    try {
      await getPool().query(
        `UPDATE api_keys
         SET enabled = FALSE,
             expires_at = COALESCE(expires_at, NOW())
         WHERE user_id = $1 AND enabled = TRUE`,
        [userId]
      );
    } catch (error: any) {
      console.error(`[API Key Disable] Failed for user ${userId}:`, error?.message || error);
    }
  }

  if (canonicalTier === 'signal' || canonicalTier === 'scorefix') {
    const bonus = await grantInitialTierBonusIfEligible({
      userId,
      canonicalTier,
      billingPeriod,
    });
    if (bonus.granted) {
      console.log(
        `[Tier Bonus] user=${userId} tier=${canonicalTier} period=${bonus.billingPeriod} +${bonus.totalCreditsAdded} (base=${bonus.baseCredits}, bonus=${bonus.bonusCredits}, pct=${bonus.bonusPercent}%, milestone=${bonus.milestoneQualified})`
      );
    }
  }

  settleReferralCreditsIfEligible(userId).catch((err: any) => {
    console.error(`[Referral Settlement] Failed for user ${userId}:`, err?.message || err);
  });

  console.log(`[User Tier Updated] User: ${userId}, tier_key=${tierKey} → canonical=${canonicalTier}`);

  // SOC1: persist tier change to audit log
  try {
    const { logTierChange } = await import('../services/securityAuditService.js');
    await logTierChange(userId, '', tierKey, canonicalTier, 'stripe', {
      subscriptionId: subscriptionId || undefined,
      billingPeriod: billingPeriod || undefined,
    });
  } catch { /* audit log is non-critical */ }

  if (previousTier !== canonicalTier) {
    recordGrowthWorkflowEvent({
      userId,
      eventType: 'tier_changed',
      source: 'stripe_webhook',
      tier: canonicalTier,
      metadata: {
        previousTier,
        currentTier: canonicalTier,
        stripeTierKey: tierKey,
        subscriptionId: subscriptionId || null,
        billingPeriod: billingPeriod || null,
      },
    }).catch((err: any) => {
      console.warn('[Growth Brain] tier_changed event failed:', err?.message || err);
    });

    if ((tierRank[canonicalTier] ?? 0) > (tierRank[previousTier] ?? 0)) {
      recordGrowthWorkflowEvent({
        userId,
        eventType: 'upgrade_converted',
        source: 'stripe_webhook',
        tier: canonicalTier,
        metadata: {
          previousTier,
          currentTier: canonicalTier,
          stripeTierKey: tierKey,
          subscriptionId: subscriptionId || null,
          billingPeriod: billingPeriod || null,
        },
      }).catch((err: any) => {
        console.warn('[Growth Brain] upgrade_converted event failed:', err?.message || err);
      });

      emitAgencyEvent('tier.upgraded', {
        userId,
        fromTier: previousTier,
        toTier: canonicalTier,
        source: 'stripe_webhook',
      }).catch((err: any) => {
        console.warn('[Agency Event] tier.upgraded failed:', err?.message || err);
      });
    }
  }
}

async function updateUserTierTransactional(
  userId: string,
  tierKey: string,
  subscriptionId: string | null,
  billingPeriod: string | null = null,
  client?: StripeWebhookLedgerClient,
) {
  const db = client ?? getPool();
  const canonicalTier = canonicalizeBillingTier(tierKey);
  const userResult = await db.query(
    `SELECT tier FROM users WHERE id = $1 FOR UPDATE`,
    [userId],
  );
  const previousTier = String(userResult.rows[0]?.tier || 'observer').toLowerCase();

  await db.query(
    `UPDATE users
     SET tier = $2,
         stripe_subscription_id = $3,
         updated_at = NOW()
     WHERE id = $1`,
    [userId, canonicalTier, subscriptionId],
  );

  if (!TIER_LIMITS[canonicalTier as CanonicalTier]?.hasApiAccess) {
    try {
      await db.query(
        `UPDATE api_keys
         SET enabled = FALSE,
             expires_at = COALESCE(expires_at, NOW())
         WHERE user_id = $1 AND enabled = TRUE`,
        [userId],
      );
    } catch (error: any) {
      console.error(`[API Key Disable] Failed for user ${userId}:`, error?.message || error);
    }
  }

  console.log(`[User Tier Updated] User: ${userId}, tier_key=${tierKey} → canonical=${canonicalTier}`);

  if (previousTier !== canonicalTier) {
    recordGrowthWorkflowEvent({
      userId,
      eventType: 'tier_changed',
      source: 'stripe_webhook',
      tier: canonicalTier,
      metadata: {
        previousTier,
        currentTier: canonicalTier,
        stripeTierKey: tierKey,
        subscriptionId: subscriptionId || null,
        billingPeriod: billingPeriod || null,
      },
    }).catch((err: any) => {
      console.warn('[Growth Brain] tier_changed event failed:', err?.message || err);
    });

    if ((tierRankForTier(canonicalTier) ?? 0) > (tierRankForTier(previousTier) ?? 0)) {
      recordGrowthWorkflowEvent({
        userId,
        eventType: 'upgrade_converted',
        source: 'stripe_webhook',
        tier: canonicalTier,
        metadata: {
          previousTier,
          currentTier: canonicalTier,
          stripeTierKey: tierKey,
          subscriptionId: subscriptionId || null,
          billingPeriod: billingPeriod || null,
        },
      }).catch((err: any) => {
        console.warn('[Growth Brain] upgrade_converted event failed:', err?.message || err);
      });

      emitAgencyEvent('tier.upgraded', {
        userId,
        fromTier: previousTier,
        toTier: canonicalTier,
        source: 'stripe_webhook',
      }).catch((err: any) => {
        console.warn('[Agency Event] tier.upgraded failed:', err?.message || err);
      });
    }
  }
}

function tierRankForTier(tier: string): number {
  const rank: Record<string, number> = {
    observer: 0,
    starter: 1,
    alignment: 2,
    signal: 3,
    agency: 4,
    scorefix: 5,
  };

  return rank[String(tier || '').toLowerCase()] ?? 0;
}

async function upsertPaymentBySessionIdTransactional(
  client: StripeWebhookLedgerClient | undefined,
  args: {
    userId: string;
    tier: string;
    sessionId: string;
    customerId: string | null;
    subscriptionId: string | null;
    amountCents?: number | null;
    currency?: string | null;
    status: string;
  },
) {
  const db = client ?? getPool();
  const previousPayment = await db.query(
    `SELECT id, status, tier FROM payments WHERE stripe_session_id = $1 LIMIT 1`,
    [args.sessionId],
  );

  await db.query(
    `INSERT INTO payments (
       user_id, tier, method, status, stripe_session_id, stripe_customer_id,
       stripe_subscription_id, amount_cents, currency, completed_at, updated_at
     )
     VALUES ($1, $2, 'stripe', $3, $4, $5, $6, $7, COALESCE($8, 'usd'), NOW(), NOW())
     ON CONFLICT (stripe_session_id)
     DO UPDATE SET status = EXCLUDED.status,
                   tier = EXCLUDED.tier,
                   stripe_customer_id = EXCLUDED.stripe_customer_id,
                   stripe_subscription_id = EXCLUDED.stripe_subscription_id,
                   amount_cents = EXCLUDED.amount_cents,
                   currency = EXCLUDED.currency,
                   completed_at = EXCLUDED.completed_at,
                   updated_at = NOW()`,
    [args.userId, args.tier, args.status, args.sessionId, args.customerId, args.subscriptionId, args.amountCents ?? null, args.currency ?? 'usd'],
  );

  await recordPaymentMutation(db, {
    userId: args.userId,
    paymentId: previousPayment.rows[0]?.id ?? null,
    mutationType: 'payment_session_upserted',
    source: 'stripe',
    stripeSessionId: args.sessionId,
    stripeSubscriptionId: args.subscriptionId,
    previousStatus: previousPayment.rows[0]?.status ?? null,
    newStatus: args.status,
    previousTier: previousPayment.rows[0]?.tier ?? null,
    newTier: args.tier,
    metadata: {
      amountCents: args.amountCents ?? null,
      currency: args.currency ?? 'usd',
    },
  });
}

async function updatePaymentCustomerBackfillTransactional(
  client: StripeWebhookLedgerClient | undefined,
  args: {
    sessionId: string;
    customerId: string;
  },
) {
  const db = client ?? getPool();
  const previousPayment = await db.query(
    `SELECT id, stripe_customer_id, status, tier, user_id FROM payments WHERE stripe_session_id = $1 LIMIT 1`,
    [args.sessionId],
  );

  await db.query(
    `UPDATE payments
     SET stripe_customer_id = $2,
         updated_at = NOW()
     WHERE stripe_session_id = $1`,
    [args.sessionId, args.customerId],
  );

  const current = previousPayment.rows[0];
  if (current?.user_id) {
    await recordPaymentMutation(db, {
      userId: current.user_id,
      paymentId: current.id ?? null,
      mutationType: 'payment_customer_backfilled',
      source: 'portal',
      stripeSessionId: args.sessionId,
      previousStatus: current.status ?? null,
      newStatus: current.status ?? null,
      previousTier: current.tier ?? null,
      newTier: current.tier ?? null,
      metadata: {
        previousStripeCustomerId: current.stripe_customer_id ?? null,
        stripeCustomerId: args.customerId,
      },
    });
  }
}

async function markPaymentSessionFailedTransactional(
  client: StripeWebhookLedgerClient | undefined,
  sessionId: string,
) {
  const db = client ?? getPool();
  const previousPayment = await db.query(
    `SELECT id, status, tier, user_id FROM payments WHERE stripe_session_id = $1 LIMIT 1`,
    [sessionId],
  );
  await db.query(
    `UPDATE payments
     SET status = 'failed',
         failed_at = NOW(),
         updated_at = NOW()
     WHERE stripe_session_id = $1`,
    [sessionId],
  );

  const current = previousPayment.rows[0];
  if (current?.user_id) {
    await recordPaymentMutation(db, {
      userId: current.user_id,
      paymentId: current.id ?? null,
      mutationType: 'payment_session_failed',
      source: 'stripe_webhook',
      stripeSessionId: sessionId,
      previousStatus: current.status ?? null,
      newStatus: 'failed',
      previousTier: current.tier ?? null,
      newTier: current.tier ?? null,
    });
  }
}

async function upsertPaymentBySubscriptionIdTransactional(
  client: StripeWebhookLedgerClient | undefined,
  args: {
    userId: string;
    tier: string;
    subscriptionId: string;
    customerId: string | null;
    subscriptionStatus: string;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
  },
) {
  const db = client ?? getPool();
  const previousPayment = await db.query(
    `SELECT id, status, tier, user_id FROM payments WHERE stripe_subscription_id = $1 LIMIT 1`,
    [args.subscriptionId],
  );
  await db.query(
    `INSERT INTO payments (
       user_id, tier, method, status, stripe_customer_id, stripe_subscription_id,
       subscription_status, current_period_end, cancel_at_period_end,
       last_synced_at, updated_at
     )
     VALUES ($1, $2, 'stripe', $3, $4, $5, $6, $7, $8, NOW(), NOW())
     ON CONFLICT (stripe_subscription_id)
     DO UPDATE SET tier = EXCLUDED.tier,
                   status = EXCLUDED.status,
                   stripe_customer_id = EXCLUDED.stripe_customer_id,
                   subscription_status = EXCLUDED.subscription_status,
                   current_period_end = EXCLUDED.current_period_end,
                   cancel_at_period_end = EXCLUDED.cancel_at_period_end,
                   last_synced_at = NOW(),
                   updated_at = NOW()`,
    [args.userId, args.tier, args.subscriptionStatus, args.customerId, args.subscriptionId, args.subscriptionStatus, args.currentPeriodEnd, args.cancelAtPeriodEnd],
  );

  const current = previousPayment.rows[0];
  await recordPaymentMutation(db, {
    userId: args.userId,
    paymentId: current?.id ?? null,
    mutationType: 'payment_subscription_upserted',
    source: 'stripe',
    stripeSubscriptionId: args.subscriptionId,
    previousStatus: current?.status ?? null,
    newStatus: args.subscriptionStatus,
    previousTier: current?.tier ?? null,
    newTier: args.tier,
    metadata: {
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
      currentPeriodEnd: args.currentPeriodEnd ? args.currentPeriodEnd.toISOString() : null,
    },
  });
}

async function markPaymentSubscriptionCanceledTransactional(
  client: StripeWebhookLedgerClient | undefined,
  subscriptionId: string,
) {
  const db = client ?? getPool();
  const previousPayment = await db.query(
    `SELECT id, status, tier, user_id FROM payments WHERE stripe_subscription_id = $1 LIMIT 1`,
    [subscriptionId],
  );
  await db.query(
    `UPDATE payments
     SET subscription_status = 'canceled',
         canceled_at = NOW(),
         updated_at = NOW()
     WHERE stripe_subscription_id = $1`,
    [subscriptionId],
  );

  const current = previousPayment.rows[0];
  if (current?.user_id) {
    await recordPaymentMutation(db, {
      userId: current.user_id,
      paymentId: current.id ?? null,
      mutationType: 'payment_subscription_canceled',
      source: 'stripe_webhook',
      stripeSubscriptionId: subscriptionId,
      previousStatus: current.status ?? null,
      newStatus: 'canceled',
      previousTier: current.tier ?? null,
      newTier: current.tier ?? null,
    });
  }
}

async function markInvoicePaidTransactional(
  client: StripeWebhookLedgerClient | undefined,
  subscriptionId: string,
  invoiceId: string,
) {
  const db = client ?? getPool();
  const previousPayment = await db.query(
    `SELECT id, status, tier, user_id FROM payments WHERE stripe_subscription_id = $1 LIMIT 1`,
    [subscriptionId],
  );
  await db.query(
    `UPDATE payments
     SET last_payment_at = NOW(),
         last_invoice_id = $2,
         subscription_status = 'active',
         updated_at = NOW()
     WHERE stripe_subscription_id = $1`,
    [subscriptionId, invoiceId],
  );

  const current = previousPayment.rows[0];
  if (current?.user_id) {
    await recordPaymentMutation(db, {
      userId: current.user_id,
      paymentId: current.id ?? null,
      mutationType: 'invoice_paid',
      source: 'stripe_webhook',
      stripeSubscriptionId: subscriptionId,
      previousStatus: current.status ?? null,
      newStatus: 'active',
      previousTier: current.tier ?? null,
      newTier: current.tier ?? null,
      metadata: { invoiceId },
    });
  }
}

async function markInvoicePaymentFailedTransactional(
  client: StripeWebhookLedgerClient | undefined,
  subscriptionId: string,
  invoiceId: string,
) {
  const db = client ?? getPool();
  const previousPayment = await db.query(
    `SELECT id, status, tier, user_id FROM payments WHERE stripe_subscription_id = $1 LIMIT 1`,
    [subscriptionId],
  );
  const paymentResult = await db.query(
    `UPDATE payments
     SET subscription_status = 'past_due',
         last_failed_payment_at = NOW(),
         failed_invoice_id = $2,
         updated_at = NOW()
     WHERE stripe_subscription_id = $1
     RETURNING *`,
    [subscriptionId, invoiceId],
  );

  const current = previousPayment.rows[0];
  if (current?.user_id) {
    await recordPaymentMutation(db, {
      userId: current.user_id,
      paymentId: current.id ?? null,
      mutationType: 'invoice_payment_failed',
      source: 'stripe_webhook',
      stripeSubscriptionId: subscriptionId,
      previousStatus: current.status ?? null,
      newStatus: 'past_due',
      previousTier: current.tier ?? null,
      newTier: current.tier ?? null,
      metadata: { invoiceId },
    });
  }

  return paymentResult.rows[0] ?? null;
}

// ============================================================================
// PRICING INFO ENDPOINT (public)
// ============================================================================

export const getPricingInfo = async (req: Request, res: Response) => {
  try {
    // Only expose active consumer tiers
    const ACTIVE_TIERS = ['observer', 'starter', 'alignment', 'signal', 'scorefix'] as const;
    const uploadFilesByTier: Record<CanonicalTier, number> = {
      observer: 0,
      starter: 2,
      alignment: 5,
      signal: 10,
      scorefix: 15,
      agency: 25,
    };

    const buildTierFeatures = (tier: CanonicalTier): string[] => {
      if (tier === 'agency') return ['Agency plan is sold by agreement. Contact sales for portfolio-scale evidence operations.'];
      const plan = CANONICAL_BILLING_PLANS[tier as keyof typeof CANONICAL_BILLING_PLANS];
      if (!plan) return [];
      const features: string[] = [`${plan.auditLimit} audits / month`];
      if (plan.features.dimensionScores) features.push('All 10 scoring families (avs-v3)');
      if (plan.features.citeLedgerScore) features.push('Composite CITE LEDGER score');
      if (plan.features.bragEvidenceIds) features.push('Full BRAG evidence IDs');
      else features.push('BRAG evidence IDs locked');
      if (plan.features.priorityRankedFindings) features.push('Priority-ranked findings');
      if (plan.features.fixRecommendations) features.push('Fix recommendations');
      if (plan.features.competitorRetrievalAnalysis) features.push('Competitor retrieval analysis');
      else if (tier === 'observer' || tier === 'starter') features.push('Competitor analysis locked');
      if (plan.features.historicalScoreTracking) features.push('Historical score tracking');
      if (plan.features.priorityFixPacks) features.push('Priority fix packs');
      else if (tier === 'observer') features.push('Prioritized fix packs locked');
      if (plan.features.tripleCheckPipeline) features.push('Full Triple-Check pipeline (3 models)');
      else if (tier === 'alignment') features.push('Triple-Check consensus locked');
      if (plan.features.multiModelConsensus) features.push('Multi-model consensus');
      if (plan.features.whiteLabelReports) features.push('White-label reports');
      if (plan.features.apiAccess) features.push('API access');
      if (plan.features.githubAutofixPr) features.push('GitHub Autofix PR');
      else if (tier === 'starter' || tier === 'signal') features.push('GitHub PR generation locked');
      if (plan.features.schemaPatchFiles) features.push('Schema patch files');
      if (plan.features.singleUrlDeepAudit) features.push('Single-URL deep audit');
      if (plan.features.reAuditIncluded && plan.reAuditWindowDays) features.push(`${plan.reAuditWindowDays}-day re-audit included`);
      return features;
    };

    const isRealStripePriceId = (id: string | null | undefined): boolean =>
      typeof id === 'string' && /^price_[A-Za-z0-9]{14,}$/.test(id);

    const publicPricing = ACTIVE_TIERS.map((key) => {
      const config = (STRIPE_PRICING as any)[key];
      if (!config) return null;
      const tier = key as CanonicalTier;
      const limits = TIER_LIMITS[tier];

      const baselinePricing = CANONICAL_TIER_PRICING[tier];
      const monthlyAmount = config.amountCents ? config.amountCents / 100 : (baselinePricing.monthlyUsd || 0);
      const yearlyAmount = config.yearlyAmountCents ? config.yearlyAmountCents / 100 : (baselinePricing.yearlyUsd || 0);
      const oneTimeAmount = baselinePricing.oneTimeUsd || 0;
      const billingModel: TierBillingModel = config.mode === 'subscription'
        ? 'subscription'
        : config.mode === 'one_time' || config.mode === 'payment'
          ? 'one_time'
          : baselinePricing.billingModel;
      const isPaid = billingModel !== 'free';

      // stripeReady: true if at least one price ID is a real Stripe price (not a placeholder)
      const stripeReady = !isPaid || isRealStripePriceId(config.priceId) || isRealStripePriceId(config.yearlyPriceId);

      return {
        key,
        name: config.name,
        displayName: config.name,
        billingModel,
        stripeReady,
        pricing: {
          monthly: billingModel === 'subscription' && monthlyAmount > 0 ? { amount: monthlyAmount, formatted: `$${monthlyAmount}` } : null,
          yearly: billingModel === 'subscription' && yearlyAmount > 0 ? { amount: yearlyAmount, formatted: `$${yearlyAmount}` } : null,
          one_time: billingModel === 'one_time' && oneTimeAmount > 0 ? { amount: oneTimeAmount, formatted: `$${oneTimeAmount}` } : null,
        },
        features: buildTierFeatures(tier),
        limits: {
          scans_per_month: limits.scansPerMonth,
          pages_per_scan: limits.pagesPerScan,
          competitors: limits.competitors,
          cache_days: limits.cacheDays,
          exports: limits.hasExports,
          force_refresh: limits.hasForceRefresh,
          api_access: limits.hasApiAccess,
          white_label: limits.hasWhiteLabel,
          scheduled_rescans: limits.hasScheduledRescans,
          report_history: limits.hasReportHistory,
          shareable_link: limits.hasShareableLink,
        },
        isPaid,
      };
    }).filter(Boolean);

    res.json({
      success: true,
      tiers: publicPricing,
      defaultTier: 'observer',
      refund_policy: {
        subscription_refund_window_hours: 24,
        note: '24-hour refund window from payment date. No refund after code is pushed or a PR is confirmed.',
      },
      scan_packs: Object.values(SCAN_PACKS).map((pack) => ({
        key: pack.key,
        scans: pack.scans,
        amount_cents: pack.amountCents,
        amount_usd: pack.amountCents / 100,
        stripe_configured: Boolean(pack.priceId),
      })),
      evidence_credit_packs: Object.values(EVIDENCE_CREDIT_PACKS).map((pack) => ({
        key: pack.key,
        credits: pack.credits,
        amount_cents: pack.amountCents,
        amount_usd: pack.amountCents / 100,
        stripe_configured: Boolean(pack.priceId),
      })),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Failed to fetch pricing info',
      statusCode: 500,
    });
  }
};

export const getScanPackStatus = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const userTier = String(req.user?.tier || 'observer');
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Unauthorized', statusCode: 401 });
    }

    const remaining = await getAvailablePackCredits(userId);
    const bonusPercent = getPackBonusPercentForTier(userTier);
    const tierPacks = getScanPacksForTier(userTier);
    return res.json({
      success: true,
      packCreditsRemaining: remaining,
      scanPacks: tierPacks.map((pack) => ({
        key: pack.key,
        scans: pack.scans,
        amountCents: pack.amountCents,
        amountUsd: pack.amountCents / 100,
        bonusPercent,
        effectiveScans: getEffectivePackScans(pack.scans, bonusPercent),
        stripeConfigured: Boolean(pack.priceId),
      })),
    });
  } catch (error: any) {
    console.error('Get scan pack status error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch scan pack status',
      statusCode: 500,
    });
  }
};

export const getEvidenceCreditPackStatus = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const userTier = String(req.user?.tier || 'observer');
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Unauthorized', statusCode: 401 });
    }

    const remaining = await getAvailablePurchasedEvidenceCredits(userId);
    const packs = getEvidenceCreditPacksForTier(userTier);
    return res.json({
      success: true,
      purchasedEvidenceCreditsRemaining: remaining,
      evidenceCreditPacks: packs.map((pack) => ({
        key: pack.key,
        credits: pack.credits,
        amountCents: pack.amountCents,
        amountUsd: pack.amountCents / 100,
        stripeConfigured: Boolean(pack.priceId),
      })),
    });
  } catch (error: any) {
    console.error('Get evidence credit pack status error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch evidence credit pack status',
      statusCode: 500,
    });
  }
};

/**
 * Start a 14-day Alignment trial without requiring a credit card.
 * - Only allowed once per user (trial_used flag).
 * - Sets tier to 'alignment', trial_ends_at to NOW() + 14 days, trial_used = true.
 * - Allowlisted users don't need trials - they already have permanent access.
 */
export const startFreeTrial = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }

    const pool = getPool();
    const userRow = await pool.query(
      `SELECT trial_used, trial_ends_at, tier FROM users WHERE id = $1`,
      [userId]
    );

    if (!userRow.rows[0]) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const { trial_used, trial_ends_at, tier } = userRow.rows[0];

    // If trial already used (even if expired), prevent repeat
    if (trial_used) {
      return res.status(409).json({
        success: false,
        error: 'Free trial has already been used. Please subscribe to continue with Alignment.',
        code: 'TRIAL_ALREADY_USED',
      });
    }

    // If already on a paid tier with active subscription, no trial needed
    if (tier !== 'observer' && trial_ends_at === null) {
      return res.status(409).json({
        success: false,
        error: 'You already have an active subscription.',
        code: 'ALREADY_SUBSCRIBED',
      });
    }

    const trialEndsAt = new Date(new Date().getTime() + 14 * 24 * 60 * 60 * 1000);

    await pool.query(
      `UPDATE users
       SET tier = 'alignment',
           trial_ends_at = $2,
           trial_used = TRUE,
           trial_tier = 'alignment',
           trial_started_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [userId, trialEndsAt.toISOString()]
    );

    console.log(`[StartTrial] User ${userId} started 14-day Alignment trial, expires ${trialEndsAt.toISOString()}`);

    return res.json({
      success: true,
      trial: {
        active: true,
        tier: 'alignment',
        endsAt: trialEndsAt.toISOString(),
        daysRemaining: 14,
      },
    });
  } catch (error: any) {
    console.error('Start trial error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to start trial',
      statusCode: 500,
    });
  }
};
