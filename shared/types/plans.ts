// Minimal plans/type exports required by shared/types/index.ts and the client build.
// This file intentionally avoids exporting the `Plan` or `CanonicalTier` symbols
// to prevent duplicate export collisions with other modules (e.g. `entitlements`).
// Use `PlanRecord` here for client-side representations.

// Minimal plan record used by client lists
export interface PlanRecord {
    id: string;
    name: string;
    tier: string;
    monthlyLimit?: number;
    description?: string;
}

export const DEFAULT_PLANS: PlanRecord[] = [
    { id: 'observer', name: 'Observer (Free)', tier: 'observer', monthlyLimit: 3 },
    { id: 'starter', name: 'Starter', tier: 'starter', monthlyLimit: 30 },
    { id: 'alignment', name: 'Alignment', tier: 'alignment', monthlyLimit: 100 },
    { id: 'signal', name: 'Signal', tier: 'signal', monthlyLimit: 400 },
    { id: 'agency', name: 'Agency', tier: 'agency', monthlyLimit: 1500 },
    { id: 'scorefix', name: 'Scorefix', tier: 'scorefix', monthlyLimit: 250 },
];

export function planById(id: string): PlanRecord | undefined {
    return DEFAULT_PLANS.find((p) => p.id === id);
}

export function isValidTier(t: string): boolean {
    return ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'].includes(t);
}

/* ---------------------------------------------------------------------------
 * Legacy billing compatibility exports
 * Server code and tests expect a rich `CANONICAL_BILLING_PLANS` shape and
 * helpers like `hasPlanFeature`, `findPlanByStripePriceId`, and
 * `getPlanPriceId`. Provide a small, explicit compatibility surface here.
 * -------------------------------------------------------------------------*/

export type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

export type BillingPlanIds = {
    priceMonthly?: string | null;
    priceYearly?: string | null;
    priceOneTime?: string | null;
};

export type BillingFeatureKey =
    | 'dimensionScores'
    | 'citeLedgerScore'
    | 'bragEvidenceIds'
    | 'priorityRankedFindings'
    | 'fixRecommendations'
    | 'multiModelValidation'
    | 'githubPrGeneration'
    | 'competitorRetrievalAnalysis'
    | 'historicalScoreTracking'
    | 'priorityFixPacks'
    | 'tripleCheckConsensus'
    | 'tripleCheckPipeline'
    | 'multiModelConsensus'
    | 'whiteLabelReports'
    | 'apiAccess'
    | 'singleUrlDeepAudit'
    | 'githubAutofixPr'
    | 'schemaPatchFiles'
    | 'reAuditIncluded';

export type PlanFeatures = Record<BillingFeatureKey, boolean>;

/** Billing cycle used by checkout/entitlement code. */
export type BillingInterval = 'monthly' | 'yearly' | 'one_time';

/** Canonical plan key alias (mirrors CanonicalTier). */
export type PlanKey = CanonicalTier;

/** Alias for the strict per-plan feature flag map. */
export type BillingFeatures = PlanFeatures;

export interface LegacyPlanShape extends BillingPlanIds {
    id: string;
    auditLimit: number;
    evidenceCreditLimit: number;
    features: PlanFeatures;
    purchaseType?: 'subscription' | 'one_time';
    trialDays?: number;
    reAuditWindowDays?: number;
}

function envFirst(...keys: string[]): string | null {
    for (const k of keys) {
        if (process.env[k]) return process.env[k] as string;
    }
    return null;
}

const PRICE_FROM_ENV: Record<string, Partial<BillingPlanIds>> = {
    starter: {
        priceMonthly: envFirst('STRIPE_PRICE_STARTER_MONTHLY', 'STRIPE_STARTER_MONTHLY_PRICE_ID', 'STRIPE_STARTER_MONTHLY_PRICE'),
        priceYearly: envFirst('STRIPE_PRICE_STARTER_YEARLY', 'STRIPE_STARTER_YEARLY_PRICE_ID', 'STRIPE_STARTER_YEARLY_PRICE'),
    },
    alignment: {
        priceMonthly: envFirst('STRIPE_PRICE_ALIGNMENT_MONTHLY', 'STRIPE_ALIGNMENT_MONTHLY_PRICE_ID', 'STRIPE_ALIGNMENT_MONTHLY_PRICE'),
        priceYearly: envFirst('STRIPE_PRICE_ALIGNMENT_YEARLY', 'STRIPE_ALIGNMENT_YEARLY_PRICE_ID', 'STRIPE_ALIGNMENT_YEARLY_PRICE'),
    },
    signal: {
        priceMonthly: envFirst('STRIPE_PRICE_SIGNAL_MONTHLY', 'STRIPE_SIGNAL_MONTHLY_PRICE_ID', 'STRIPE_SIGNAL_MONTHLY_PRICE'),
        priceYearly: envFirst('STRIPE_PRICE_SIGNAL_YEARLY', 'STRIPE_SIGNAL_YEARLY_PRICE_ID', 'STRIPE_SIGNAL_YEARLY_PRICE'),
    },
    agency: {
        priceMonthly: envFirst('STRIPE_PRICE_AGENCY_MONTHLY', 'STRIPE_AGENCY_MONTHLY_PRICE_ID', 'STRIPE_AGENCY_MONTHLY_PRICE'),
        priceYearly: envFirst('STRIPE_PRICE_AGENCY_YEARLY', 'STRIPE_AGENCY_YEARLY_PRICE_ID', 'STRIPE_AGENCY_YEARLY_PRICE'),
    },
    scorefix: {
        priceOneTime: envFirst('STRIPE_PRICE_SCOREFIX_ONETIME', 'STRIPE_SCOREFIX_PRICE_ID', 'STRIPE_SCOREFIX_PRICE_ID'),
    },
};

const AUDIT_LIMITS: Record<CanonicalTier, number> = {
    observer: 3,
    starter: 30,
    alignment: 100,
    signal: 400,
    agency: 1500,
    scorefix: 250,
};

// Subscription ladder, lowest first. Score Fix is a one-time product with its
// own feature set and is deliberately not on this ladder.
const SUBSCRIPTION_LADDER: readonly CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal', 'agency'];

function buildFeaturesFor(tier: CanonicalTier): PlanFeatures {
    const f: PlanFeatures = {
        dimensionScores: true,
        citeLedgerScore: true,

        bragEvidenceIds: false,
        priorityRankedFindings: false,
        fixRecommendations: false,
        multiModelValidation: false,
        githubPrGeneration: false,

        competitorRetrievalAnalysis: false,
        historicalScoreTracking: false,
        priorityFixPacks: false,
        tripleCheckConsensus: false,

        tripleCheckPipeline: false,
        multiModelConsensus: false,
        whiteLabelReports: false,
        apiAccess: false,

        singleUrlDeepAudit: false,
        githubAutofixPr: false,
        schemaPatchFiles: false,
        reAuditIncluded: false,
    };

    // Subscription tiers are cumulative: each tier keeps every feature of the
    // tiers below it. (Before 15 Dec 2026 each block only applied to its own
    // tier, so Alignment, Signal and Agency lost Starter features such as
    // bragEvidenceIds, and Agency had none of the paid features at all.)
    const rank = SUBSCRIPTION_LADDER.indexOf(tier);
    if (rank >= SUBSCRIPTION_LADDER.indexOf('starter')) {
        f.bragEvidenceIds = true;
        f.priorityRankedFindings = true;
        f.fixRecommendations = true;
    }
    if (rank >= SUBSCRIPTION_LADDER.indexOf('alignment')) {
        f.competitorRetrievalAnalysis = true;
        f.historicalScoreTracking = true;
        f.priorityFixPacks = true;
        f.apiAccess = true;
    }
    if (rank >= SUBSCRIPTION_LADDER.indexOf('signal')) {
        f.tripleCheckConsensus = true;
        f.tripleCheckPipeline = true;
        f.multiModelConsensus = true;
    }
    if (rank >= SUBSCRIPTION_LADDER.indexOf('agency')) {
        // White-label branding is an Agency-only feature (product decision 15 Dec 2026).
        f.whiteLabelReports = true;
    }
    if (tier === 'scorefix') {
        f.singleUrlDeepAudit = true;
        f.githubAutofixPr = true;
        f.schemaPatchFiles = true;
        f.reAuditIncluded = true;
    }
    return f;
}

export const CANONICAL_BILLING_PLANS: Readonly<Record<CanonicalTier, LegacyPlanShape>> = {
    observer: {
        id: 'observer',
        auditLimit: AUDIT_LIMITS.observer,
        evidenceCreditLimit: AUDIT_LIMITS.observer,
        features: buildFeaturesFor('observer'),
        purchaseType: 'subscription',
    },
    starter: {
        id: 'starter',
        auditLimit: AUDIT_LIMITS.starter,
        evidenceCreditLimit: AUDIT_LIMITS.starter,
        features: buildFeaturesFor('starter'),
        purchaseType: 'subscription',
        priceMonthly: PRICE_FROM_ENV.starter.priceMonthly ?? null,
        priceYearly: PRICE_FROM_ENV.starter.priceYearly ?? null,
    },
    alignment: {
        id: 'alignment',
        auditLimit: AUDIT_LIMITS.alignment,
        evidenceCreditLimit: AUDIT_LIMITS.alignment,
        features: buildFeaturesFor('alignment'),
        trialDays: 14,
        purchaseType: 'subscription',
        priceMonthly: PRICE_FROM_ENV.alignment.priceMonthly ?? null,
        priceYearly: PRICE_FROM_ENV.alignment.priceYearly ?? null,
    },
    signal: {
        id: 'signal',
        auditLimit: AUDIT_LIMITS.signal,
        evidenceCreditLimit: AUDIT_LIMITS.signal,
        features: buildFeaturesFor('signal'),
        purchaseType: 'subscription',
        priceMonthly: PRICE_FROM_ENV.signal.priceMonthly ?? null,
        priceYearly: PRICE_FROM_ENV.signal.priceYearly ?? null,
    },
    agency: {
        id: 'agency',
        auditLimit: AUDIT_LIMITS.agency,
        evidenceCreditLimit: AUDIT_LIMITS.agency,
        features: buildFeaturesFor('agency'),
        purchaseType: 'subscription',
        priceMonthly: PRICE_FROM_ENV.agency.priceMonthly ?? null,
        priceYearly: PRICE_FROM_ENV.agency.priceYearly ?? null,
    },
    scorefix: {
        id: 'scorefix',
        auditLimit: AUDIT_LIMITS.scorefix,
        evidenceCreditLimit: AUDIT_LIMITS.scorefix,
        features: buildFeaturesFor('scorefix'),
        purchaseType: 'one_time',
        reAuditWindowDays: 30,
        priceOneTime: PRICE_FROM_ENV.scorefix.priceOneTime ?? null,
    },
};

const TIER_HIERARCHY: Record<string, number> = {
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

const BILLING_TIER_ALIASES: Readonly<Record<string, CanonicalTier>> = {
    observer: 'observer',
    starter: 'starter',
    alignment: 'alignment',
    signal: 'signal',
    agency: 'agency',
    scorefix: 'scorefix',
    free: 'observer',
    core: 'alignment',
    premium: 'signal',
    business: 'signal',
    enterprise: 'signal',
    whitelabel: 'signal',
    buyout: 'signal',
    pro: 'alignment',
};

export function canonicalizeBillingTier(tier: string | null | undefined): CanonicalTier {
    const normalized = String(tier ?? '').trim().toLowerCase();
    if (!normalized) return 'observer';
    return BILLING_TIER_ALIASES[normalized] ?? 'observer';
}

function meetsMinimumTier(userTier: string, requiredTier: string) {
    const userRank = TIER_HIERARCHY[userTier] ?? 0;
    const reqRank = TIER_HIERARCHY[requiredTier] ?? 0;
    return userRank >= reqRank;
}

export const LEGACY_FEATURE_MIN_TIER: Readonly<Record<string, CanonicalTier>> = {
    dimensionScores: 'observer',
    citeLedgerScore: 'observer',
    bragEvidenceIds: 'starter',
    competitorAnalysis: 'alignment',
    priorityFixPacks: 'alignment',
    fixRecommendations: 'starter',
    multiModelValidation: 'agency',
    githubPrGeneration: 'agency',
    competitorRetrievalAnalysis: 'alignment',
    historicalScoreTracking: 'alignment',
    tripleCheckConsensus: 'signal',
    tripleCheckPipeline: 'signal',
    multiModelConsensus: 'signal',
    whiteLabelReports: 'agency',
    apiAccess: 'alignment',
    singleUrlDeepAudit: 'scorefix',
    githubAutofixPr: 'scorefix',
    schemaPatchFiles: 'scorefix',
    reAuditIncluded: 'scorefix',
    priorityRankedFindings: 'starter',
};

export function getRequiredPlanForBillingFeature(featureKey: string): CanonicalTier | undefined {
    return LEGACY_FEATURE_MIN_TIER[featureKey];
}

export function hasPlanFeature(planKey: string, featureKey: string): boolean {
    const plan = (CANONICAL_BILLING_PLANS as Record<string, any>)[planKey];
    if (plan && plan.features && Object.prototype.hasOwnProperty.call(plan.features, featureKey)) {
        return Boolean(plan.features[featureKey]);
    }
    const required = LEGACY_FEATURE_MIN_TIER[featureKey];
    if (!required) return false;
    return meetsMinimumTier(planKey, required);
}

export function findPlanByStripePriceId(priceId: string): { planKey: string; interval: 'monthly' | 'yearly' | 'one_time' } | null {
    if (!priceId) return null;
    for (const tier of Object.keys(CANONICAL_BILLING_PLANS)) {
        const entry = (CANONICAL_BILLING_PLANS as Record<string, any>)[tier];
        if (!entry) continue;
        if (entry.priceMonthly === priceId) return { planKey: tier, interval: 'monthly' };
        if (entry.priceYearly === priceId) return { planKey: tier, interval: 'yearly' };
        if (entry.priceOneTime === priceId) return { planKey: tier, interval: 'one_time' };
    }
    return null;
}

export function getPlanPriceId(tier: string, mode: 'monthly' | 'yearly' | 'one_time' = 'monthly'): string | null {
    const entry = (CANONICAL_BILLING_PLANS as Record<string, any>)[tier];
    if (!entry) return null;
    if (mode === 'monthly') return entry.priceMonthly ?? null;
    if (mode === 'yearly') return entry.priceYearly ?? null;
    return entry.priceOneTime ?? null;
}

export function getPlan(planKey: string): LegacyPlanShape | null {
    return (CANONICAL_BILLING_PLANS as Record<string, any>)[planKey] ?? null;
}

