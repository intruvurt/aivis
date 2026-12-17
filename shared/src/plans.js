// Compatibility layer for legacy server code/tests that expect a
// CANONICAL_BILLING_PLANS object with `auditLimit`, `features`,
// `trialDays`, `reAuditWindowDays`, and purchaseType for ScoreFix.
// This module intentionally stays small and explicit so tests can
// import it without pulling heavy runtime deps.

export * from "../types/plans.js";

function envFirst(...keys) {
  for (const k of keys) {
    if (process.env[k]) return process.env[k];
  }
  return null;
}

const PRICE_FROM_ENV = {
  starter: {
    priceMonthly: envFirst(
      "STRIPE_PRICE_STARTER_MONTHLY",
      "STRIPE_STARTER_MONTHLY_PRICE_ID",
      "STRIPE_STARTER_MONTHLY_PRICE",
    ),
    priceYearly: envFirst(
      "STRIPE_PRICE_STARTER_YEARLY",
      "STRIPE_STARTER_YEARLY_PRICE_ID",
      "STRIPE_STARTER_YEARLY_PRICE",
    ),
  },
  alignment: {
    priceMonthly: envFirst(
      "STRIPE_PRICE_ALIGNMENT_MONTHLY",
      "STRIPE_ALIGNMENT_MONTHLY_PRICE_ID",
      "STRIPE_ALIGNMENT_MONTHLY_PRICE",
    ),
    priceYearly: envFirst(
      "STRIPE_PRICE_ALIGNMENT_YEARLY",
      "STRIPE_ALIGNMENT_YEARLY_PRICE_ID",
      "STRIPE_ALIGNMENT_YEARLY_PRICE",
    ),
  },
  signal: {
    priceMonthly: envFirst(
      "STRIPE_PRICE_SIGNAL_MONTHLY",
      "STRIPE_SIGNAL_MONTHLY_PRICE_ID",
      "STRIPE_SIGNAL_MONTHLY_PRICE",
    ),
    priceYearly: envFirst(
      "STRIPE_PRICE_SIGNAL_YEARLY",
      "STRIPE_SIGNAL_YEARLY_PRICE_ID",
      "STRIPE_SIGNAL_YEARLY_PRICE",
    ),
  },
  agency: {
    priceMonthly: envFirst(
      "STRIPE_PRICE_AGENCY_MONTHLY",
      "STRIPE_AGENCY_MONTHLY_PRICE_ID",
      "STRIPE_AGENCY_MONTHLY_PRICE",
    ),
    priceYearly: envFirst(
      "STRIPE_PRICE_AGENCY_YEARLY",
      "STRIPE_AGENCY_YEARLY_PRICE_ID",
      "STRIPE_AGENCY_YEARLY_PRICE",
    ),
  },
  scorefix: {
    priceOneTime: envFirst(
      "STRIPE_PRICE_SCOREFIX_ONETIME",
      "STRIPE_SCOREFIX_PRICE_ID",
      "STRIPE_SCOREFIX_PRICE_ID",
    ),
  },
};

// Audit limits derived from the canonical PRICING contract (kept explicit
// here to avoid a dependency cycle during early bootstrap/tests).
const AUDIT_LIMITS = {
  observer: 3,
  starter: 30,
  alignment: 100,
  signal: 400,
  agency: 1500,
  scorefix: 250,
};

// Minimal legacy feature map used by server code/tests. Map feature keys
// to booleans per plan. These are conservative and intentionally simple.
const SUBSCRIPTION_LADDER = ["observer", "starter", "alignment", "signal", "agency"];

function buildFeaturesFor(tier) {
  const f = {
    // Common witness features
    dimensionScores: true,
    citeLedgerScore: true,

    // Starter-capabilities
    bragEvidenceIds: false,
    priorityRankedFindings: false,
    fixRecommendations: false,
    multiModelValidation: false,
    githubPrGeneration: false,

    // Alignment-capabilities
    competitorRetrievalAnalysis: false,
    historicalScoreTracking: false,
    priorityFixPacks: false,
    tripleCheckConsensus: false,

    // Signal-capabilities
    tripleCheckPipeline: false,
    multiModelConsensus: false,
    whiteLabelReports: false,
    apiAccess: false,

    // Scorefix-capabilities
    singleUrlDeepAudit: false,
    githubAutofixPr: false,
    schemaPatchFiles: false,
    reAuditIncluded: false,
  };

  // Subscription tiers are cumulative: each tier keeps every feature of the
  // tiers below it. (Before 15 Dec 2026 each block only applied to its own
  // tier, so Alignment, Signal and Agency lost Starter features such as
  // bragEvidenceIds, and Agency had none of the paid features at all.)
  // Score Fix is a one-time product with its own set and is not on the ladder.
  const rank = SUBSCRIPTION_LADDER.indexOf(tier);
  if (rank >= SUBSCRIPTION_LADDER.indexOf("starter")) {
    f.bragEvidenceIds = true;
    f.priorityRankedFindings = true;
    f.fixRecommendations = true;
  }
  if (rank >= SUBSCRIPTION_LADDER.indexOf("alignment")) {
    f.competitorRetrievalAnalysis = true;
    f.historicalScoreTracking = true;
    f.priorityFixPacks = true;
    f.apiAccess = true;
  }
  if (rank >= SUBSCRIPTION_LADDER.indexOf("signal")) {
    f.tripleCheckConsensus = true;
    f.tripleCheckPipeline = true;
    f.multiModelConsensus = true;
  }
  if (rank >= SUBSCRIPTION_LADDER.indexOf("agency")) {
    // White-label branding is an Agency-only feature (product decision 15 Dec 2026).
    f.whiteLabelReports = true;
  }
  if (tier === "scorefix") {
    f.singleUrlDeepAudit = true;
    f.githubAutofixPr = true;
    f.schemaPatchFiles = true;
    f.reAuditIncluded = true;
  }

  return f;
}

export const CANONICAL_BILLING_PLANS = {
  observer: {
    id: "observer",
    auditLimit: AUDIT_LIMITS.observer,
    evidenceCreditLimit: AUDIT_LIMITS.observer,
    features: buildFeaturesFor("observer"),
    purchaseType: "subscription",
    priceMonthly: null,
    priceYearly: null,
  },
  starter: {
    id: "starter",
    auditLimit: AUDIT_LIMITS.starter,
    evidenceCreditLimit: AUDIT_LIMITS.starter,
    features: buildFeaturesFor("starter"),
    purchaseType: "subscription",
    priceMonthly: PRICE_FROM_ENV.starter.priceMonthly ?? null,
    priceYearly: PRICE_FROM_ENV.starter.priceYearly ?? null,
  },
  alignment: {
    id: "alignment",
    auditLimit: AUDIT_LIMITS.alignment,
    evidenceCreditLimit: AUDIT_LIMITS.alignment,
    features: buildFeaturesFor("alignment"),
    trialDays: 14,
    purchaseType: "subscription",
    priceMonthly: PRICE_FROM_ENV.alignment.priceMonthly ?? null,
    priceYearly: PRICE_FROM_ENV.alignment.priceYearly ?? null,
  },
  signal: {
    id: "signal",
    auditLimit: AUDIT_LIMITS.signal,
    evidenceCreditLimit: AUDIT_LIMITS.signal,
    features: buildFeaturesFor("signal"),
    purchaseType: "subscription",
    priceMonthly: PRICE_FROM_ENV.signal.priceMonthly ?? null,
    priceYearly: PRICE_FROM_ENV.signal.priceYearly ?? null,
  },
  agency: {
    id: "agency",
    auditLimit: AUDIT_LIMITS.agency,
    evidenceCreditLimit: AUDIT_LIMITS.agency,
    features: buildFeaturesFor("agency"),
    purchaseType: "subscription",
    priceMonthly: PRICE_FROM_ENV.agency.priceMonthly ?? null,
    priceYearly: PRICE_FROM_ENV.agency.priceYearly ?? null,
  },
  scorefix: {
    id: "scorefix",
    auditLimit: AUDIT_LIMITS.scorefix,
    evidenceCreditLimit: AUDIT_LIMITS.scorefix,
    features: buildFeaturesFor("scorefix"),
    purchaseType: "one_time",
    reAuditWindowDays: 30,
    priceOneTime: PRICE_FROM_ENV.scorefix.priceOneTime ?? null,
  },
};

// Simple tier hierarchy for meetsMinimumTier checks used by hasPlanFeature
// Also exported so server consumers can import it directly.
export const TIER_HIERARCHY = {
  observer: 0,
  starter: 1,
  alignment: 2,
  signal: 3,
  agency: 4,
  scorefix: 5,
  free: 0,
  core: 2,
  premium: 3,
};

function meetsMinimumTier(userTier, requiredTier) {
  const userRank = TIER_HIERARCHY[userTier] ?? 0;
  const reqRank = TIER_HIERARCHY[requiredTier] ?? 0;
  return userRank >= reqRank;
}

// Map legacy feature keys to the minimum required canonical plan
const LEGACY_FEATURE_MIN_TIER = {
  dimensionScores: "observer",
  citeLedgerScore: "observer",
  bragEvidenceIds: "starter",
  competitorAnalysis: "alignment",
  priorityFixPacks: "alignment",
  fixRecommendations: "starter",
  multiModelValidation: "agency",
  githubPrGeneration: "agency",
  competitorRetrievalAnalysis: "alignment",
  historicalScoreTracking: "alignment",
  tripleCheckConsensus: "signal",
  tripleCheckPipeline: "signal",
  multiModelConsensus: "signal",
  whiteLabelReports: "agency",
  apiAccess: "alignment",
  singleUrlDeepAudit: "scorefix",
  githubAutofixPr: "scorefix",
  schemaPatchFiles: "scorefix",
  reAuditIncluded: "scorefix",
  priorityRankedFindings: "starter",
};

export function hasPlanFeature(planKey, featureKey) {
  // If the explicit features object includes the key, respect it.
  const plan = CANONICAL_BILLING_PLANS[planKey];
  if (
    plan &&
    plan.features &&
    Object.prototype.hasOwnProperty.call(plan.features, featureKey)
  ) {
    return Boolean(plan.features[featureKey]);
  }

  // Fall back to the minimum-tier mapping
  const required = LEGACY_FEATURE_MIN_TIER[featureKey];
  if (!required) return false;
  return meetsMinimumTier(planKey, required);
}

export function findPlanByStripePriceId(priceId) {
  if (!priceId) return null;
  for (const tier of Object.keys(CANONICAL_BILLING_PLANS)) {
    const entry = CANONICAL_BILLING_PLANS[tier];
    if (!entry) continue;
    if (entry.priceMonthly === priceId)
      return { planKey: tier, interval: "monthly" };
    if (entry.priceYearly === priceId)
      return { planKey: tier, interval: "yearly" };
    if (entry.priceOneTime === priceId)
      return { planKey: tier, interval: "one_time" };
  }
  return null;
}

export function getPlanPriceId(tier, mode = "monthly") {
  const entry = CANONICAL_BILLING_PLANS[tier];
  if (!entry) return null;
  if (mode === "monthly") return entry.priceMonthly ?? null;
  if (mode === "yearly") return entry.priceYearly ?? null;
  return entry.priceOneTime ?? null;
}

export default CANONICAL_BILLING_PLANS;

// Backwards-compatible helper expected by server code/tests
export function getPlan(planKey) {
  if (!planKey) return null;
  return CANONICAL_BILLING_PLANS[String(planKey)] || null;
}

// Export meetsMinimumTier for runtime consumers (server imports it directly)
export { meetsMinimumTier };

// ── CANONICAL PRICING CONTRACT ────────────────────────────────────────────────
// Single source of truth for all billing numbers consumed by server runtime
// (stripeConfig.ts, pricingRoutes, etc.). Values mirror shared/src/types/index.ts
// PRICING const — if you change prices there, update this block too.
// ── CANONICAL TIER PRICING (derived from PRICING) ──────────────────────────
// Flat structure used by paymentController for billing UI and Stripe amount
// fallbacks. billingModel drives subscription vs one_time display logic.
export const CANONICAL_TIER_PRICING = {
  observer: {
    monthlyUsd: 0,
    yearlyUsd: 0,
    oneTimeUsd: 0,
    billingModel: "free",
  },
  starter: {
    monthlyUsd: 15,
    yearlyUsd: 140,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
  alignment: {
    monthlyUsd: 49,
    yearlyUsd: 348,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
  signal: {
    monthlyUsd: 149,
    yearlyUsd: 1348,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
  agency: {
    monthlyUsd: 999,
    yearlyUsd: 10198,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
  scorefix: {
    monthlyUsd: 0,
    yearlyUsd: 0,
    oneTimeUsd: 299,
    billingModel: "one_time",
  },
};

export const PRICING = {
  observer: {
    name: "Observer",
    billing: { monthly: 0, yearly: 0 },
    limits: { scans: 3, competitors: 0, citations: 0 },
  },
  starter: {
    name: "Starter",
    billing: { monthly: 15, yearly: 140, yearlyDiscount: 0.1 },
    limits: { scans: 30, competitors: 0, citations: 0 },
  },
  alignment: {
    name: "Alignment",
    billing: { monthly: 49, yearly: 348, yearlyDiscount: 0.1 },
    limits: { scans: 100, competitors: 1, citations: 50 },
  },
  signal: {
    name: "Signal",
    billing: { monthly: 149, yearly: 1348, yearlyDiscount: 0.1 },
    limits: { scans: 400, competitors: 10, citations: 250 },
  },
  agency: {
    name: "Agency (VaaS)",
    billing: { monthly: 999, yearly: 10198, yearlyDiscount: 0.1 },
    limits: { scans: 1500, competitors: 50, citations: 1000 },
    unlimitedContactSales: true,
  },
  scorefix: {
    name: "Score Fix",
    billing: { monthly: 299, yearly: 0, yearlyDiscount: 0 },
    credits: 250,
    output: { low: 1000, medium: 700, high: 400 },
    limits: { scans: 250, competitors: 10, citations: 250 },
  },
};

// Meta tag character requirements for SEO optimization
export const META_TAG_CHAR_REQUIREMENTS = {
  title: { min: 52, max: 58 },
  description: { min: 155, max: 160 },
};
