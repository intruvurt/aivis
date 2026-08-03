/**
 * Stripe Configuration for AiVIS Cite Ledger
 * 
 * This file contains all Stripe-related configuration including:
 * - Price IDs and lookup keys
 * - Tier metadata and limits
 * - Checkout session helpers
 */

import { PRICING, TIER_LIMITS, uiTierFromCanonical } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
import { CANONICAL_BILLING_PLANS, canonicalizeBillingTier, getPlanPriceId, findPlanByStripePriceId } from '@aivis/shared-types/server';

// ============================================================================
// STRIPE PRICE CONFIGURATION  (all amounts derived from PRICING contract)
// ============================================================================

export const STRIPE_PRICING = {
  // FREE TIER (no Stripe involvement)
  free: {
    name: 'Free',
    lookupKey: null,
    priceId: null,
    amountCents: 0,
    mode: null,
    metadata: {
      tier_key: 'free',
      audits_per_month: PRICING?.observer?.limits?.scans ?? 0,
      projects_max: TIER_LIMITS?.observer?.maxProjects ?? 0,
    },
  },

  // OBSERVER TIER (Free)
  observer: {
    name: PRICING?.observer?.name ?? 'Observer',
    lookupKey: null,
    priceId: null,
    amountCents: 0,
    mode: 'freemium',
    metadata: {
      tier_key: 'observer',
      audits_per_month: PRICING?.observer?.limits?.scans ?? 0,
      competitors: PRICING?.observer?.limits?.competitors ?? 0,
      citation_queries: PRICING?.observer?.limits?.citations ?? 0,
      projects_max: TIER_LIMITS?.observer?.maxProjects ?? 0,
    },
  },

  // STARTER TIER, $15/month or $140/year
  starter: {
    name: PRICING?.starter?.name ?? 'Starter',
    lookupKey: 'starter_monthly',
    priceId: CANONICAL_BILLING_PLANS.starter.priceMonthly,
    amountCents: (PRICING?.starter?.billing?.monthly ?? 0) * 100,
    yearlyPriceId: CANONICAL_BILLING_PLANS.starter.priceYearly,
    yearlyAmountCents: (PRICING?.starter?.billing?.yearly ?? 0) * 100,
    mode: 'subscription',
    metadata: {
      tier_key: 'starter',
      audits_per_month: PRICING?.starter?.limits?.scans ?? 0,
      competitors: PRICING?.starter?.limits?.competitors ?? 0,
      citation_queries: PRICING?.starter?.limits?.citations ?? 0,
      projects_max: TIER_LIMITS?.starter?.maxProjects ?? 0,
      report_history: TIER_LIMITS?.starter?.hasReportHistory ?? false,
      shareable_link: TIER_LIMITS?.starter?.hasShareableLink ?? false,
    },
  },

  // ALIGNMENT TIER, $49/month or $348/year
  alignment: {
    name: PRICING?.alignment?.name ?? 'Alignment',
    lookupKey: 'alignment_monthly',
    priceId: CANONICAL_BILLING_PLANS.alignment.priceMonthly,
    amountCents: (PRICING?.alignment?.billing?.monthly ?? 0) * 100,
    yearlyPriceId: CANONICAL_BILLING_PLANS.alignment.priceYearly,
    yearlyAmountCents: (PRICING?.alignment?.billing?.yearly ?? 0) * 100,
    mode: 'subscription',
    metadata: {
      tier_key: 'alignment',
      audits_per_month: PRICING?.alignment?.limits?.scans ?? 0,
      competitors: PRICING?.alignment?.limits?.competitors ?? 0,
      citation_queries: PRICING?.alignment?.limits?.citations ?? 0,
      projects_max: TIER_LIMITS?.alignment?.maxProjects ?? 0,
      team_members: TIER_LIMITS?.alignment?.maxTeamMembers ?? 0,
      mention_digests: true,
      reverse_engineer: true,
      niche_discovery: true,
    },
  },

  // SIGNAL TIER, $149/month or $1,348/year
  signal: {
    name: PRICING?.signal?.name ?? 'Signal',
    lookupKey: 'signal_monthly',
    priceId: CANONICAL_BILLING_PLANS.signal.priceMonthly,
    amountCents: (PRICING?.signal?.billing?.monthly ?? 0) * 100,
    yearlyPriceId: CANONICAL_BILLING_PLANS.signal.priceYearly,
    yearlyAmountCents: (PRICING?.signal?.billing?.yearly ?? 0) * 100,
    mode: 'subscription',
    metadata: {
      tier_key: 'signal',
      audits_per_month: PRICING?.signal?.limits?.scans ?? 0,
      competitors: PRICING?.signal?.limits?.competitors ?? 0,
      citation_queries: PRICING?.signal?.limits?.citations ?? 0,
      projects_max: TIER_LIMITS?.signal?.maxProjects ?? 0,
      team_members: TIER_LIMITS?.signal?.maxTeamMembers ?? 0,
      api_access: true,
      white_label: true,
      triple_check: true,
      alert_integrations: true,
      automation_workflows: true,
      priority_queue: true,
    },
  },

  // AGENCY TIER, $999/month or $10,198/year
  // NOTE: amountCents/yearlyAmountCents derive from PRICING, but the actual charge
  // uses the canonical billing plan price ID (STRIPE_PRICE_AGENCY_* or the
  // legacy STRIPE_AGENCY_*_PRICE_ID aliases). Update those Stripe price objects
  // to $999 / $10,198 or checkout will still bill the old amount.
  agency: {
    name: PRICING?.agency?.name ?? 'Agency',
    lookupKey: 'agency_monthly',
    priceId: CANONICAL_BILLING_PLANS.agency.priceMonthly,
    amountCents: (PRICING?.agency?.billing?.monthly ?? 0) * 100,
    yearlyPriceId: CANONICAL_BILLING_PLANS.agency.priceYearly,
    yearlyAmountCents: (PRICING?.agency?.billing?.yearly ?? 0) * 100,
    mode: 'subscription',
    metadata: {
      tier_key: 'agency',
      audits_per_month: PRICING?.agency?.limits?.scans ?? 0,
      competitors: PRICING?.agency?.limits?.competitors ?? 0,
      citation_queries: PRICING?.agency?.limits?.citations ?? 0,
      projects_max: TIER_LIMITS?.agency?.maxProjects ?? 0,
      team_members: TIER_LIMITS?.agency?.maxTeamMembers ?? 0,
      api_access: true,
      white_label: false,
      triple_check: true,
      agency_dashboard: true,
      bulk_fix: true,
      org_branding: true,
    },
  },

  // SCOREFIX, $299 one-time add-on, 250 repair credits (not a subscription)
  scorefix: {
    name: PRICING?.scorefix?.name ?? 'Scorefix',
    lookupKey: 'scorefix_onetime',
    priceId: CANONICAL_BILLING_PLANS.scorefix.priceOneTime,
    amountCents: (PRICING?.scorefix?.billing?.monthly ?? 0) * 100,
    mode: 'one_time',
    metadata: {
      tier_key: 'scorefix',
      audits_per_month: PRICING?.scorefix?.limits?.scans ?? 0,
      competitors: PRICING?.scorefix?.limits?.competitors ?? 0,
      citation_queries: PRICING?.scorefix?.limits?.citations ?? 0,
      projects_max: TIER_LIMITS?.scorefix?.maxProjects ?? 0,
      team_members: TIER_LIMITS?.scorefix?.maxTeamMembers ?? 0,
      api_access: true,
      white_label: TIER_LIMITS?.scorefix?.hasWhiteLabel ?? false,
      scorefix_mode: true,
      continuous_ledger_repair: true,
      ledger_watch_mode: true,
      evidence_delta_tracking: true,
      auto_pr: true,
      batch_remediation: true,
      evidence_linked_prs: true,
      repair_interval_hours: 6,
      max_prs_per_week: 5,
    },
  },
};

// ============================================================================
// TIER LOOKUP HELPERS
// ============================================================================

/**
 * Get tier configuration by tier key
 */
export function getTierConfig(tierKey: string): any {
  const canonicalTier = canonicalizeBillingTier(tierKey);
  return STRIPE_PRICING[canonicalTier as keyof typeof STRIPE_PRICING] || null;
}

/**
 * Get tier key from Stripe price ID
 */
export function getTierFromPriceId(priceId: string) {
  const canonicalMatch = findPlanByStripePriceId(priceId);
  if (canonicalMatch) return canonicalMatch.planKey;
  for (const [tierKey, config] of Object.entries(STRIPE_PRICING)) {
    if (
      (config as any).priceId === priceId ||
      (config as any).yearlyPriceId === priceId ||
      (config as any).setupPriceId === priceId
    ) {
      return tierKey;
    }
  }
  return null;
}

/**
 * Get tier key from Stripe lookup key
 */
export function getTierFromLookupKey(lookupKey: string) {
  for (const [tierKey, config] of Object.entries(STRIPE_PRICING)) {
    if ((config as any).lookupKey === lookupKey || (config as any).setupLookupKey === lookupKey) {
      return tierKey;
    }
  }
  return null;
}

/**
 * Check if a tier requires a subscription
 */
export function isSubscriptionTier(tierKey: string) {
  const config = getTierConfig(tierKey);
  return config?.mode === 'subscription';
}

/**
 * Check if a tier is a one-time payment
 */
export function isOneTimePayment(tierKey: string) {
  const config = getTierConfig(tierKey);
  return config?.mode === 'one_time';
}

// ============================================================================
// CHECKOUT SESSION BUILDERS
// ============================================================================

/**
 * Build line items for Stripe Checkout based on tier
 */
export function buildLineItems(tierKey: string, billingPeriod = 'monthly') {
  const canonicalTier = canonicalizeBillingTier(tierKey);
  const config = getTierConfig(canonicalTier) as any;
  if (!config) {
    throw new Error(`Invalid tier: ${tierKey}`);
  }

  // Determine which price ID to use from the canonical billing plan contract.
  let priceId = getPlanPriceId(canonicalTier, config.mode === 'one_time' ? 'one_time' : (billingPeriod === 'yearly' ? 'yearly' : 'monthly'));
  if (!priceId) {
    priceId = config.mode === 'one_time'
      ? config.priceId
      : billingPeriod === 'yearly' && config.yearlyPriceId
        ? config.yearlyPriceId
        : config.priceId;
  }

  if (!priceId) {
    throw new Error(`Missing price ID for tier ${tierKey} with billing period ${billingPeriod}`);
  }

  return [
    {
      price: priceId,
      quantity: 1,
    },
  ];
}

/**
 * Build checkout session options
 */
export function buildCheckoutOptions({ tierKey, userId, customerEmail, brandDomain, successUrl, cancelUrl, billingPeriod = 'monthly' }: { tierKey: string; userId?: string; customerEmail?: string; brandDomain?: string; successUrl?: string; cancelUrl?: string; billingPeriod?: string }) {
  const canonicalTier = canonicalizeBillingTier(tierKey);
  const config = getTierConfig(canonicalTier) as any;
  if (!config) {
    throw new Error(`Invalid tier: ${tierKey}`);
  }
  const normalizedBillingPeriod = String(billingPeriod || 'monthly').toLowerCase() === 'yearly'
    ? 'yearly'
    : 'monthly';

  const options: Record<string, any> = {
    payment_method_types: ['card'],
    line_items: buildLineItems(canonicalTier, normalizedBillingPeriod),
    mode: config.mode === 'one_time' ? 'payment' : config.mode,
    success_url: successUrl || `${process.env.FRONTEND_URL}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: cancelUrl || `${process.env.FRONTEND_URL}/payment-canceled`,
    client_reference_id: userId,
    metadata: {
      userId: userId,
      workspaceId: undefined,
      tier: canonicalTier,
      tier_key: canonicalTier,
      planKey: canonicalTier,
      plan_key: canonicalTier,
      interval: config.mode === 'one_time' ? 'one_time' : normalizedBillingPeriod,
      billing_period: normalizedBillingPeriod,
      purchaseType: config.mode === 'one_time' ? 'one_time' : 'subscription',
      purchase_type: config.mode === 'one_time' ? 'one_time' : 'subscription',
      ...config.metadata,
    },
  };

  // Add customer email if provided
  if (customerEmail) {
    options.customer_email = customerEmail;
  }

  // For subscriptions, allow promotion codes and set billing
  if (config.mode === 'subscription') {
    options.allow_promotion_codes = true;
    options.billing_address_collection = 'auto';
    options.subscription_data = {
      metadata: {
        userId: userId,
        tier: canonicalTier,
        tier_key: canonicalTier,
        planKey: canonicalTier,
        plan_key: canonicalTier,
        interval: normalizedBillingPeriod,
        billing_period: normalizedBillingPeriod,
        purchaseType: 'subscription',
        purchase_type: 'subscription',
      },
    };

    if (String(tierKey || '').toLowerCase() === 'alignment' && CANONICAL_BILLING_PLANS.alignment.trialDays) {
      options.subscription_data.trial_period_days = CANONICAL_BILLING_PLANS.alignment.trialDays;
    }
  }

  return options;
}

// ============================================================================
// TIER LIMITS FOR ENFORCEMENT
// ============================================================================

/**
 * Get usage limits for a tier
 */
export function getTierLimits(tierKey: string) {
  const normalizedTier = uiTierFromCanonical((String(tierKey || 'observer').toLowerCase() as CanonicalTier | LegacyTier));
  const canonicalLimits = TIER_LIMITS[normalizedTier];
  const config = getTierConfig(normalizedTier);
  if (!config || !canonicalLimits) {
    // Default to free tier limits
    return {
      auditsPerMonth: 3,
      projectsMax: 1,
      includesSla: false,
      whiteLabel: false,
      sourceCodeAccess: false,
    };
  }

  return {
    auditsPerMonth: canonicalLimits.scansPerMonth,
    projectsMax: canonicalLimits.maxProjects,
    includesSla: config.metadata.includes_sla || false,
    whiteLabel: canonicalLimits.hasWhiteLabel,
    sourceCodeAccess: config.metadata.source_code_access || false,
    customDomain: canonicalLimits.hasCustomDomain,
  };
}

// ============================================================================
// WEBHOOK EVENT TYPES
// ============================================================================

/**
 * Stripe webhook events we handle
 */
export const WEBHOOK_EVENTS = {
  // Checkout events
  CHECKOUT_COMPLETED: 'checkout.session.completed',
  CHECKOUT_EXPIRED: 'checkout.session.expired',

  // Subscription events
  SUBSCRIPTION_CREATED: 'customer.subscription.created',
  SUBSCRIPTION_UPDATED: 'customer.subscription.updated',
  SUBSCRIPTION_DELETED: 'customer.subscription.deleted',
  SUBSCRIPTION_TRIAL_WILL_END: 'customer.subscription.trial_will_end',

  // Invoice events
  INVOICE_PAID: 'invoice.paid',
  INVOICE_PAYMENT_SUCCEEDED: 'invoice.payment_succeeded',
  INVOICE_PAYMENT_FAILED: 'invoice.payment_failed',

  // Connect/common payout events
  PAYOUT_FAILED: 'payout.failed',

  // Payment intent events (for one-time payments)
  PAYMENT_INTENT_SUCCEEDED: 'payment_intent.succeeded',
  PAYMENT_INTENT_FAILED: 'payment_intent.payment_failed',

  // Refund events
  CHARGE_REFUNDED: 'charge.refunded',

  // Connect Accounts v2 events
  CONNECT_V2_ACCOUNT_CLOSED: 'v2.core.account.closed',
  CONNECT_V2_ACCOUNT_UPDATED: 'v2.core.account.updated',
  CONNECT_V2_ACCOUNT_MERCHANT_CAPABILITY_STATUS_UPDATED: 'v2.core.account[configuration.merchant].capability_status_updated',
  CONNECT_V2_ACCOUNT_CUSTOMER_CAPABILITY_STATUS_UPDATED: 'v2.core.account[configuration.customer].capability_status_updated',
  CONNECT_V2_ACCOUNT_RECIPIENT_CAPABILITY_STATUS_UPDATED: 'v2.core.account[configuration.recipient].capability_status_updated',
  CONNECT_V2_ACCOUNT_PERSON_UPDATED: 'v2.core.account_person.updated',
};

function isStripeTierCheckoutEnabled(tierKey: string): boolean {
  const envKey = `ENABLE_STRIPE_${String(tierKey || '').toUpperCase()}_CHECKOUT`;
  const raw = process.env[envKey];

  // Core self-serve tiers are required by default.
  if (raw == null) {
    return tierKey === 'starter' || tierKey === 'alignment' || tierKey === 'signal' || tierKey === 'agency';
  }

  const normalized = String(raw).trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

/**
 * Map subscription status to internal tier status
 */
export function mapSubscriptionStatus(stripeStatus: string) {
  const statusMap: Record<string, string> = {
    active: 'active',
    trialing: 'trialing',
    past_due: 'past_due',
    canceled: 'canceled',
    unpaid: 'suspended',
    incomplete: 'pending',
    incomplete_expired: 'expired',
    paused: 'paused',
  };
  return statusMap[stripeStatus] || 'unknown';
}

/**
 * Validate Stripe price configuration
 * Returns diagnostic info about configured prices
 */
export function validateStripeConfig(): {
  isValid: boolean;
  missingPrices: string[];
  configuredPrices: Record<string, { monthly?: string; yearly?: string }>;
  warnings: string[];
} {
  const result = {
    isValid: true,
    missingPrices: [] as string[],
    configuredPrices: {} as Record<string, { monthly?: string; yearly?: string }>,
    warnings: [] as string[],
  };

  for (const [tierKey, config] of Object.entries(STRIPE_PRICING)) {
    const tier = config as any;

    // Skip free/observer tiers
    if (!tier.mode || tier.mode === 'freemium') {
      continue;
    }

    const checkoutEnabled = isStripeTierCheckoutEnabled(tierKey);

    // Check monthly/onetime price
    if (tier.priceId) {
      if (typeof tier.priceId !== 'string' || !tier.priceId.startsWith('price_')) {
        const label = tier.mode === 'one_time' ? `${tierKey}_onetime` : `${tierKey}_monthly`;
        if (checkoutEnabled) {
          result.missingPrices.push(`${label}: invalid format (${tier.priceId})`);
          result.isValid = false;
        } else {
          result.warnings.push(`${label}: invalid format (${tier.priceId}) (checkout disabled)`);
        }
      } else {
        if (!result.configuredPrices[tierKey]) {
          result.configuredPrices[tierKey] = {};
        }
        result.configuredPrices[tierKey].monthly = tier.priceId;
      }
    } else if (tier.mode === 'subscription') {
      if (checkoutEnabled) {
        result.missingPrices.push(`${tierKey}_monthly: not configured`);
        result.isValid = false;
      } else {
        result.warnings.push(
          `${tierKey}_monthly: not configured (checkout disabled; set ENABLE_STRIPE_${tierKey.toUpperCase()}_CHECKOUT=true to require this tier)`
        );
      }
    } else if (tier.mode === 'one_time') {
      if (checkoutEnabled) {
        result.missingPrices.push(`${tierKey}_onetime: not configured`);
        result.isValid = false;
      } else {
        result.warnings.push(`${tierKey}_onetime: not configured (checkout disabled)`);
      }
    }

    // Check yearly price
    if (tier.yearlyPriceId) {
      if (typeof tier.yearlyPriceId !== 'string' || !tier.yearlyPriceId.startsWith('price_')) {
        result.warnings.push(`${tierKey}_yearly: invalid format (${tier.yearlyPriceId})`);
      } else {
        if (!result.configuredPrices[tierKey]) {
          result.configuredPrices[tierKey] = {};
        }
        result.configuredPrices[tierKey].yearly = tier.yearlyPriceId;
      }
    } else if (tier.mode === 'subscription') {
      if (checkoutEnabled) {
        result.warnings.push(`${tierKey}_yearly: not configured (monthly fallback will be used)`);
      }
    } else if (tier.mode === 'one_time') {
      // One-time purchases don't have yearly variants
    }
  }

  return result;
}

export type TierKey = keyof typeof STRIPE_PRICING;

export default STRIPE_PRICING;

