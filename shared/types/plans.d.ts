export interface PlanRecord {
    id: string;
    name: string;
    tier: string;
    monthlyLimit?: number;
    description?: string;
}
export declare const DEFAULT_PLANS: PlanRecord[];
export declare function planById(id: string): PlanRecord | undefined;
export declare function isValidTier(t: string): boolean;
export type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';
export type BillingPlanIds = {
    priceMonthly?: string | null;
    priceYearly?: string | null;
    priceOneTime?: string | null;
};
export type BillingFeatureKey = 'dimensionScores' | 'citeLedgerScore' | 'bragEvidenceIds' | 'priorityRankedFindings' | 'fixRecommendations' | 'multiModelValidation' | 'githubPrGeneration' | 'competitorRetrievalAnalysis' | 'historicalScoreTracking' | 'priorityFixPacks' | 'tripleCheckConsensus' | 'tripleCheckPipeline' | 'multiModelConsensus' | 'whiteLabelReports' | 'apiAccess' | 'singleUrlDeepAudit' | 'githubAutofixPr' | 'schemaPatchFiles' | 'reAuditIncluded';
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
export declare const CANONICAL_BILLING_PLANS: Readonly<Record<CanonicalTier, LegacyPlanShape>>;
export declare const LEGACY_FEATURE_MIN_TIER: Readonly<Record<string, CanonicalTier>>;
export declare function getRequiredPlanForBillingFeature(featureKey: string): CanonicalTier | undefined;
export declare function hasPlanFeature(planKey: string, featureKey: string): boolean;
export declare function findPlanByStripePriceId(priceId: string): {
    planKey: string;
    interval: 'monthly' | 'yearly' | 'one_time';
} | null;
export declare function getPlanPriceId(tier: string, mode?: 'monthly' | 'yearly' | 'one_time'): string | null;
export declare function getPlan(planKey: string): LegacyPlanShape | null;
