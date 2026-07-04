import { type CanonicalTier } from '../types/index.js';
export declare const PLANS: {
    readonly OBSERVER: "observer";
    readonly STARTER: "starter";
    readonly ALIGNMENT: "alignment";
    readonly SIGNAL: "signal";
    readonly AGENCY: "agency";
    readonly SCOREFIX: "scorefix";
};
export type BillingInterval = 'monthly' | 'yearly' | 'one_time';
export type PurchaseType = 'free' | 'subscription' | 'one_time';
export type UsageResetInterval = 'monthly';
export type BillingFeatureKey = 'dimensionScores' | 'citeLedgerScore' | 'bragEvidenceIds' | 'competitorAnalysis' | 'competitorRetrievalAnalysis' | 'priorityFixPacks' | 'fixRecommendations' | 'priorityRankedFindings' | 'multiModelValidation' | 'multiModelConsensus' | 'tripleCheckConsensus' | 'tripleCheckPipeline' | 'whiteLabelReports' | 'apiAccess' | 'githubPrGeneration' | 'githubAutofixPr' | 'schemaPatchFiles' | 'historicalScoreTracking' | 'singleUrlDeepAudit' | 'prioritySupport' | 'reAuditIncluded';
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
export declare const CANONICAL_BILLING_PLANS: Readonly<Record<PlanKey, CanonicalBillingPlan>>;
export declare const BILLING_FEATURE_REQUIRED_PLAN: Readonly<Record<BillingFeatureKey, PlanKey>>;
export declare function getPlan(planKey: string | null | undefined): CanonicalBillingPlan | null;
export declare function getPlanPriceId(planKey: string, interval: BillingInterval): string | null;
export declare function findPlanByStripePriceId(priceId: string | null | undefined): {
    planKey: PlanKey;
    interval: BillingInterval;
} | null;
export declare function hasPlanFeature(planKey: string | null | undefined, featureKey: BillingFeatureKey): boolean;
//# sourceMappingURL=plans.d.ts.map