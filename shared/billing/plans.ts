import { PRICING, type CanonicalTier } from '../types/index.js';

// ─── PLANS const — use instead of string literals everywhere ─────────────────
// Import this and write PLANS.SIGNAL, not 'signal'. Prevents typos and makes
// grep/refactor trivial. Value equals CanonicalTier — no runtime overhead.
export const PLANS = {
  OBSERVER: 'observer',
  STARTER: 'starter',
  ALIGNMENT: 'alignment',
  SIGNAL: 'signal',
  AGENCY: 'agency',
  SCOREFIX: 'scorefix',
} as const satisfies Record<string, CanonicalTier>;

export type BillingInterval = 'monthly' | 'yearly' | 'one_time';
export type PurchaseType = 'free' | 'subscription' | 'one_time';
export type UsageResetInterval = 'monthly';

export type BillingFeatureKey =
  | 'dimensionScores'
  | 'citeLedgerScore'
  | 'bragEvidenceIds'
  | 'competitorAnalysis'
  | 'competitorRetrievalAnalysis'
  | 'priorityFixPacks'
  | 'fixRecommendations'
  | 'priorityRankedFindings'
  | 'multiModelValidation'
  | 'multiModelConsensus'
  | 'tripleCheckConsensus'
  | 'tripleCheckPipeline'
  | 'whiteLabelReports'
  | 'apiAccess'
  | 'githubPrGeneration'
  | 'githubAutofixPr'
  | 'schemaPatchFiles'
  | 'historicalScoreTracking'
  | 'singleUrlDeepAudit'
  | 'prioritySupport'
  | 'reAuditIncluded';

export type BillingFeatures = Readonly<Record<BillingFeatureKey, boolean>>;

export type PlanKey = CanonicalTier;

export interface CanonicalBillingPlan {
  key: PlanKey;
  name: string;
  purchaseType: PurchaseType;
  priceMonthly: string | null;
  priceYearly: string | null;
  priceOneTime: string | null;
  amountMonthlyUsd: number;
  amountYearlyUsd: number;
  amountOneTimeUsd: number;
  auditLimit: number;
  resetInterval: UsageResetInterval;
  trialDays?: number;
  reAuditWindowDays?: number;
  features: BillingFeatures;
}

const FALSE_FEATURES: BillingFeatures = {
  dimensionScores: false,
  citeLedgerScore: false,
  bragEvidenceIds: false,
  competitorAnalysis: false,
  competitorRetrievalAnalysis: false,
  priorityFixPacks: false,
  fixRecommendations: false,
  priorityRankedFindings: false,
  multiModelValidation: false,
  multiModelConsensus: false,
  tripleCheckConsensus: false,
  tripleCheckPipeline: false,
  whiteLabelReports: false,
  apiAccess: false,
  githubPrGeneration: false,
  githubAutofixPr: false,
  schemaPatchFiles: false,
  historicalScoreTracking: false,
  singleUrlDeepAudit: false,
  prioritySupport: false,
  reAuditIncluded: false,
};

function env(...names: string[]): string | null {
  const processEnv = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env;
  for (const name of names) {
    const value = processEnv?.[name]?.trim();
    if (value) return value;
  }
  return null;
}

function features(enabled: Partial<Record<BillingFeatureKey, boolean>>): BillingFeatures {
  return Object.freeze({ ...FALSE_FEATURES, ...enabled });
}

let billingPlansCache: Readonly<Record<PlanKey, CanonicalBillingPlan>> | null = null;

function buildCanonicalBillingPlans(): Readonly<Record<PlanKey, CanonicalBillingPlan>> {
  return {
    observer: {
      key: 'observer',
      name: 'Observer',
      purchaseType: 'free',
      priceMonthly: null,
      priceYearly: null,
      priceOneTime: null,
      amountMonthlyUsd: 0,
      amountYearlyUsd: 0,
      amountOneTimeUsd: 0,
      auditLimit: 3,
      resetInterval: 'monthly',
      features: features({ dimensionScores: true, citeLedgerScore: true }),
    },
    starter: {
      key: 'starter',
      name: 'Starter',
      purchaseType: 'subscription',
      priceMonthly: env('STRIPE_PRICE_STARTER_MONTHLY', 'STRIPE_STARTER_MONTHLY_PRICE_ID'),
      priceYearly: env('STRIPE_PRICE_STARTER_YEARLY', 'STRIPE_STARTER_YEARLY_PRICE_ID'),
      priceOneTime: null,
      amountMonthlyUsd: PRICING.starter.billing.monthly,
      amountYearlyUsd: PRICING.starter.billing.yearly,
      amountOneTimeUsd: 0,
      auditLimit: 30,
      resetInterval: 'monthly',
      features: features({
        dimensionScores: true,
        citeLedgerScore: true,
        bragEvidenceIds: true,
        priorityRankedFindings: true,
        fixRecommendations: true,
      }),
    },
    alignment: {
      key: 'alignment',
      name: 'Alignment',
      purchaseType: 'subscription',
      priceMonthly: env('STRIPE_PRICE_ALIGNMENT_MONTHLY', 'STRIPE_ALIGNMENT_MONTHLY_PRICE_ID'),
      priceYearly: env('STRIPE_PRICE_ALIGNMENT_YEARLY', 'STRIPE_ALIGNMENT_YEARLY_PRICE_ID'),
      priceOneTime: null,
      amountMonthlyUsd: PRICING.alignment.billing.monthly,
      amountYearlyUsd: PRICING.alignment.billing.yearly,
      amountOneTimeUsd: 0,
      auditLimit: 100,
      resetInterval: 'monthly',
      trialDays: 14,
      features: features({
        dimensionScores: true,
        citeLedgerScore: true,
        bragEvidenceIds: true,
        competitorAnalysis: true,
        competitorRetrievalAnalysis: true,
        historicalScoreTracking: true,
        priorityFixPacks: true,
        priorityRankedFindings: true,
        fixRecommendations: true,
      }),
    },
    signal: {
      key: 'signal',
      name: 'Signal',
      purchaseType: 'subscription',
      priceMonthly: env('STRIPE_PRICE_SIGNAL_MONTHLY', 'STRIPE_SIGNAL_MONTHLY_PRICE_ID'),
      priceYearly: env('STRIPE_PRICE_SIGNAL_YEARLY', 'STRIPE_SIGNAL_YEARLY_PRICE_ID'),
      priceOneTime: null,
      amountMonthlyUsd: PRICING.signal.billing.monthly,
      amountYearlyUsd: PRICING.signal.billing.yearly,
      amountOneTimeUsd: 0,
      auditLimit: 400,
      resetInterval: 'monthly',
      features: features({
        dimensionScores: true,
        citeLedgerScore: true,
        bragEvidenceIds: true,
        competitorAnalysis: true,
        competitorRetrievalAnalysis: true,
        historicalScoreTracking: true,
        priorityFixPacks: true,
        priorityRankedFindings: true,
        fixRecommendations: true,
        multiModelValidation: true,
        multiModelConsensus: true,
        tripleCheckConsensus: true,
        tripleCheckPipeline: true,
        whiteLabelReports: true,
        apiAccess: true,
      }),
    },
    agency: {
      key: 'agency',
      name: 'Agency (VaaS)',
      purchaseType: 'subscription',
      priceMonthly: env('STRIPE_PRICE_AGENCY_MONTHLY', 'STRIPE_AGENCY_MONTHLY_PRICE_ID'),
      priceYearly: env('STRIPE_PRICE_AGENCY_YEARLY', 'STRIPE_AGENCY_YEARLY_PRICE_ID'),
      priceOneTime: null,
      amountMonthlyUsd: PRICING.agency.billing.monthly,
      amountYearlyUsd: PRICING.agency.billing.yearly,
      amountOneTimeUsd: 0,
      auditLimit: PRICING.agency.limits.scans,
      resetInterval: 'monthly',
      features: features({
        dimensionScores: true,
        citeLedgerScore: true,
        bragEvidenceIds: true,
        competitorAnalysis: true,
        competitorRetrievalAnalysis: true,
        historicalScoreTracking: true,
        priorityFixPacks: true,
        priorityRankedFindings: true,
        fixRecommendations: true,
        multiModelValidation: true,
        multiModelConsensus: true,
        tripleCheckConsensus: true,
        tripleCheckPipeline: true,
        whiteLabelReports: true,
        apiAccess: true,
        githubPrGeneration: true,
        githubAutofixPr: true,
        schemaPatchFiles: true,
      }),
    },
    scorefix: {
      key: 'scorefix',
      name: 'Score Fix',
      purchaseType: 'one_time',
      priceMonthly: null,
      priceYearly: null,
      priceOneTime: env('STRIPE_PRICE_SCOREFIX_ONETIME', 'STRIPE_SCOREFIX_PRICE_ID'),
      amountMonthlyUsd: 0,
      amountYearlyUsd: 0,
      amountOneTimeUsd: PRICING.scorefix.billing.monthly,
      // Score Fix is a one-time product with a 250-audit allowance (PRICING is the
      // source of truth; matches legacy TIER_LIMITS enforcement), usable within the
      // 30-day re-audit window. Not a recurring subscription.
      auditLimit: PRICING.scorefix.limits.scans,
      resetInterval: 'monthly',
      reAuditWindowDays: 30,
      features: features({
        dimensionScores: true,
        citeLedgerScore: true,
        bragEvidenceIds: true,
        priorityRankedFindings: true,
        fixRecommendations: true,
        priorityFixPacks: true,
        multiModelValidation: true,
        multiModelConsensus: true,
        tripleCheckConsensus: true,
        tripleCheckPipeline: true,
        singleUrlDeepAudit: true,
        githubAutofixPr: true,
        schemaPatchFiles: true,
        prioritySupport: true,
        reAuditIncluded: true,
      }),
    },
  };
}

function getCachedBillingPlans(): Readonly<Record<PlanKey, CanonicalBillingPlan>> {
  if (!billingPlansCache) {
    billingPlansCache = buildCanonicalBillingPlans();
  }
  return billingPlansCache;
}

const lazyBillingPlans = {} as Record<PlanKey, CanonicalBillingPlan>;
Object.defineProperties(lazyBillingPlans, {
  observer: { enumerable: true, get: () => getCachedBillingPlans().observer },
  starter: { enumerable: true, get: () => getCachedBillingPlans().starter },
  alignment: { enumerable: true, get: () => getCachedBillingPlans().alignment },
  signal: { enumerable: true, get: () => getCachedBillingPlans().signal },
  agency: { enumerable: true, get: () => getCachedBillingPlans().agency },
  scorefix: { enumerable: true, get: () => getCachedBillingPlans().scorefix },
});

export const CANONICAL_BILLING_PLANS: Readonly<Record<PlanKey, CanonicalBillingPlan>> = lazyBillingPlans;

export const BILLING_FEATURE_REQUIRED_PLAN: Readonly<Record<BillingFeatureKey, PlanKey>> = {
  dimensionScores: 'observer',
  citeLedgerScore: 'observer',
  bragEvidenceIds: 'starter',
  priorityRankedFindings: 'starter',
  fixRecommendations: 'starter',
  competitorAnalysis: 'alignment',
  competitorRetrievalAnalysis: 'alignment',
  historicalScoreTracking: 'alignment',
  priorityFixPacks: 'alignment',
  multiModelValidation: 'signal',
  multiModelConsensus: 'signal',
  tripleCheckConsensus: 'signal',
  tripleCheckPipeline: 'signal',
  whiteLabelReports: 'signal',
  apiAccess: 'signal',
  githubPrGeneration: 'scorefix',
  githubAutofixPr: 'scorefix',
  schemaPatchFiles: 'scorefix',
  singleUrlDeepAudit: 'scorefix',
  prioritySupport: 'scorefix',
  reAuditIncluded: 'scorefix',
};

export function getPlan(planKey: string | null | undefined): CanonicalBillingPlan | null {
  if (!planKey) return null;
  const key = String(planKey).trim().toLowerCase() as PlanKey;
  return CANONICAL_BILLING_PLANS[key] ?? null;
}

export function getPlanPriceId(planKey: string, interval: BillingInterval): string | null {
  const plan = getPlan(planKey);
  if (!plan) return null;
  if (plan.purchaseType === 'one_time') return interval === 'one_time' ? plan.priceOneTime : null;
  if (plan.purchaseType === 'free') return null;
  return interval === 'yearly' ? plan.priceYearly : plan.priceMonthly;
}

export function findPlanByStripePriceId(priceId: string | null | undefined): { planKey: PlanKey; interval: BillingInterval } | null {
  if (!priceId) return null;
  for (const plan of Object.values(CANONICAL_BILLING_PLANS)) {
    if (plan.priceMonthly === priceId) return { planKey: plan.key, interval: 'monthly' };
    if (plan.priceYearly === priceId) return { planKey: plan.key, interval: 'yearly' };
    if (plan.priceOneTime === priceId) return { planKey: plan.key, interval: 'one_time' };
  }
  return null;
}

export function hasPlanFeature(planKey: string | null | undefined, featureKey: BillingFeatureKey): boolean {
  return Boolean(getPlan(planKey)?.features[featureKey]);
}
