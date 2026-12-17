/* Client-safe entry for @aivis/shared-types
 * Exports a minimal, type-friendly and runtime-safe subset of constants
 * used by the client. This file intentionally avoids re-exporting any
 * parent-level runtime modules (../*.js) to keep the client bundle
 * free of server-only dependencies.
 */

/* ----------------- Tier types & helpers ----------------- */
export type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';
export type LegacyTier = 'free' | 'core' | 'premium';
export type UiTier = CanonicalTier;

const LEGACY_TO_UI_TIER: Readonly<Record<CanonicalTier | LegacyTier, UiTier>> = {
    observer: 'observer',
    starter: 'starter',
    alignment: 'alignment',
    signal: 'signal',
    agency: 'agency',
    scorefix: 'scorefix',
    free: 'observer',
    core: 'alignment',
    premium: 'signal',
};

/* ----------------- Broad client-safe aliases for other shared types ----------------- */
export const TIER_HIERARCHY: Readonly<Record<CanonicalTier | LegacyTier, number>> = {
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

export function uiTierFromCanonical(tier: CanonicalTier | LegacyTier): UiTier {
    return LEGACY_TO_UI_TIER[tier] ?? 'observer';
}

export function meetsMinimumTier(userTier: CanonicalTier | LegacyTier, requiredTier: CanonicalTier): boolean {
    const userRank = TIER_HIERARCHY[userTier] ?? 0;
    const requiredRank = TIER_HIERARCHY[requiredTier] ?? 0;
    return userRank >= requiredRank;
}

/* ----------------- Pricing & Limits (client-safe copy) ----------------- */
export const PRICING = {
    observer: {
        name: 'Observer',
        billing: { monthly: 0, yearly: 0 },
        limits: { scans: 3, competitors: 0, citations: 0 },
    },
    starter: {
        name: 'Starter',
        billing: { monthly: 15, yearly: 140, yearlyDiscount: 0.10 },
        limits: { scans: 30, competitors: 0, citations: 0 },
    },
    alignment: {
        name: 'Alignment',
        billing: { monthly: 49, yearly: 348, yearlyDiscount: 0.10 },
        limits: { scans: 100, competitors: 1, citations: 50 },
    },
    signal: {
        name: 'Signal',
        billing: { monthly: 149, yearly: 1348, yearlyDiscount: 0.10 },
        limits: { scans: 400, competitors: 10, citations: 250 },
    },
    agency: {
        name: 'Agency (VaaS)',
        billing: { monthly: 999, yearly: 10198, yearlyDiscount: 0.10 },
        limits: { scans: 1500, competitors: 50, citations: 1000 },
        unlimitedContactSales: true,
    },
    scorefix: {
        name: 'Score Fix',
        billing: { monthly: 299, yearly: 0, yearlyDiscount: 0 },
        credits: 250,
        output: { low: 1000, medium: 700, high: 400 },
        limits: { scans: 250, competitors: 10, citations: 250 },
    },
} as const;

export interface TierLimits {
    scansPerMonth: number;
    pagesPerScan: number;
    competitors: number;
    cacheDays: number;
    hasExports: boolean;
    hasForceRefresh: boolean;
    hasApiAccess: boolean;
    hasWhiteLabel: boolean;
    hasScheduledRescans: boolean;
    hasReportHistory: boolean;
    hasShareableLink: boolean;
    hasMentionDigests: boolean;
    hasNicheDiscovery: boolean;
    hasTripleCheck: boolean;
    hasAlertIntegrations: boolean;
    hasAutomationWorkflows: boolean;
    hasPriorityQueue: boolean;
    hasAutoFixPR: boolean;
    hasBatchRemediation: boolean;
    hasEvidenceLinkedPRs: boolean;
    hasContinuousLedgerRepair: boolean;
    hasLedgerWatchMode: boolean;
    hasEvidenceDeltaTracking: boolean;
    hasTeamWorkspaces: boolean;
    maxScheduledRescans: number;
    allowedRescanFrequencies: readonly string[];
    maxApiKeys: number;
    maxWebhooks: number;
    maxReportDeliveries: number;
    maxTeamMembers: number;
    maxStoredAudits: number;
    maxApiRequestsPerMonth: number;
    hasAgencyDashboard: boolean;
    hasBulkFix: boolean;
    hasOrgBranding: boolean;
    hasEmbedWidgets: boolean;
    hasIndustryBenchmarks: boolean;
    hasCustomDomain: boolean;
    maxProjects: number;
    maxCitationQueries: number;
    maxCitationTestsPerMonth: number;
    dailyAiTokenLimit: number;
}

export const TIER_LIMITS: Readonly<Record<UiTier, TierLimits>> = {
    observer: {
        scansPerMonth: 3, pagesPerScan: 2, competitors: 0, cacheDays: 7,
        hasExports: false, hasForceRefresh: false, hasApiAccess: false, hasWhiteLabel: false,
        hasScheduledRescans: false, hasReportHistory: false, hasShareableLink: true,
        hasMentionDigests: false, hasNicheDiscovery: false, hasTripleCheck: false,
        hasAlertIntegrations: false, hasAutomationWorkflows: false, hasPriorityQueue: false,
        hasAutoFixPR: false, hasBatchRemediation: false, hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: false,
        maxScheduledRescans: 0, allowedRescanFrequencies: [] as readonly string[],
        maxApiKeys: 0, maxWebhooks: 0, maxReportDeliveries: 0, maxTeamMembers: 0, maxStoredAudits: 10,
        maxApiRequestsPerMonth: 0,
        hasAgencyDashboard: false, hasBulkFix: false, hasOrgBranding: false,
        hasEmbedWidgets: false, hasIndustryBenchmarks: false, hasCustomDomain: false, maxProjects: 0,
        maxCitationQueries: 10, maxCitationTestsPerMonth: 0, dailyAiTokenLimit: 50_000,
    },
    starter: {
        scansPerMonth: 30, pagesPerScan: 8, competitors: 0, cacheDays: 14,
        hasExports: true, hasForceRefresh: true, hasApiAccess: false, hasWhiteLabel: false,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: false,
        hasAlertIntegrations: false, hasAutomationWorkflows: false, hasPriorityQueue: false,
        hasAutoFixPR: false, hasBatchRemediation: false, hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 1, allowedRescanFrequencies: ['monthly'] as readonly string[],
        maxApiKeys: 0, maxWebhooks: 0, maxReportDeliveries: 2, maxTeamMembers: 2, maxStoredAudits: 25,
        maxApiRequestsPerMonth: 0,
        hasAgencyDashboard: false, hasBulkFix: false, hasOrgBranding: false,
        hasEmbedWidgets: false, hasIndustryBenchmarks: false, hasCustomDomain: false, maxProjects: 2,
        maxCitationQueries: 10, maxCitationTestsPerMonth: 0, dailyAiTokenLimit: 500_000,
    },
    alignment: {
        scansPerMonth: 100, pagesPerScan: 35, competitors: 1, cacheDays: 30,
        hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: false,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: false,
        hasAlertIntegrations: false, hasAutomationWorkflows: false, hasPriorityQueue: false,
        hasAutoFixPR: false, hasBatchRemediation: false, hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 2, allowedRescanFrequencies: ['weekly', 'monthly'] as readonly string[],
        maxApiKeys: 1, maxWebhooks: 2, maxReportDeliveries: 5, maxTeamMembers: 3, maxStoredAudits: 50,
        maxApiRequestsPerMonth: 500,
        hasAgencyDashboard: false, hasBulkFix: false, hasOrgBranding: false,
        hasEmbedWidgets: false, hasIndustryBenchmarks: false, hasCustomDomain: false, maxProjects: 3,
        maxCitationQueries: 50, maxCitationTestsPerMonth: 50, dailyAiTokenLimit: 2_000_000,
    },
    signal: {
        scansPerMonth: 400, pagesPerScan: 100, competitors: 10, cacheDays: 90,
        hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: false,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: true,
        hasAlertIntegrations: true, hasAutomationWorkflows: true, hasPriorityQueue: true,
        hasAutoFixPR: false, hasBatchRemediation: true, hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 20, allowedRescanFrequencies: ['daily', 'weekly', 'biweekly', 'monthly'] as readonly string[],
        maxApiKeys: 10, maxWebhooks: 20, maxReportDeliveries: 50, maxTeamMembers: 10, maxStoredAudits: 1000,
        maxApiRequestsPerMonth: 5000,
        hasAgencyDashboard: true, hasBulkFix: true, hasOrgBranding: true,
        hasEmbedWidgets: true, hasIndustryBenchmarks: true, hasCustomDomain: false, maxProjects: 25,
        maxCitationQueries: 200, maxCitationTestsPerMonth: 250, dailyAiTokenLimit: 5_000_000,
    },
    agency: {
        scansPerMonth: 1500, pagesPerScan: 200, competitors: 50, cacheDays: 90,
        hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: true,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: true,
        hasAlertIntegrations: true, hasAutomationWorkflows: true, hasPriorityQueue: true,
        hasAutoFixPR: false, hasBatchRemediation: true, hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: -1, allowedRescanFrequencies: ['daily', 'weekly', 'biweekly', 'monthly'] as readonly string[],
        maxApiKeys: 50, maxWebhooks: 100, maxReportDeliveries: -1, maxTeamMembers: 30, maxStoredAudits: -1,
        maxApiRequestsPerMonth: 20_000,
        hasAgencyDashboard: true, hasBulkFix: true, hasOrgBranding: true,
        hasEmbedWidgets: true, hasIndustryBenchmarks: true, hasCustomDomain: false, maxProjects: -1,
        maxCitationQueries: 200, maxCitationTestsPerMonth: 1000, dailyAiTokenLimit: -1,
    },
    scorefix: {
        scansPerMonth: 250, pagesPerScan: 220, competitors: 10, cacheDays: 90,
        hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: false,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: true,
        hasAlertIntegrations: true, hasAutomationWorkflows: true, hasPriorityQueue: true,
        hasAutoFixPR: true, hasBatchRemediation: true, hasEvidenceLinkedPRs: true,
        hasContinuousLedgerRepair: true, hasLedgerWatchMode: true, hasEvidenceDeltaTracking: true,
        hasTeamWorkspaces: true,
        maxScheduledRescans: -1, allowedRescanFrequencies: ['daily', 'weekly', 'biweekly', 'monthly'] as readonly string[],
        maxApiKeys: 5, maxWebhooks: 10, maxReportDeliveries: 50, maxTeamMembers: 10, maxStoredAudits: 500,
        maxApiRequestsPerMonth: 5000,
        hasAgencyDashboard: false, hasBulkFix: true, hasOrgBranding: false,
        hasEmbedWidgets: false, hasIndustryBenchmarks: true, hasCustomDomain: false, maxProjects: 10,
        maxCitationQueries: 400, maxCitationTestsPerMonth: 250, dailyAiTokenLimit: 15_000_000,
    },
};

export function getTierLimitsForUser(tier: CanonicalTier | LegacyTier): TierLimits {
    return TIER_LIMITS[uiTierFromCanonical(tier)];
}

export const getTierLimits = getTierLimitsForUser;

/* ----------------- Pricing-derived client helpers ----------------- */
export type TierBillingModel = 'free' | 'subscription' | 'one_time';

export interface TierPricing {
    monthlyUsd: number;
    yearlyUsd: number;
    oneTimeUsd: number;
    billingModel: TierBillingModel;
}

export const CANONICAL_TIER_PRICING: Readonly<Record<UiTier, TierPricing>> = {
    observer: { monthlyUsd: PRICING.observer.billing.monthly, yearlyUsd: PRICING.observer.billing.yearly, oneTimeUsd: 0, billingModel: 'free' },
    starter: { monthlyUsd: PRICING.starter.billing.monthly, yearlyUsd: PRICING.starter.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
    alignment: { monthlyUsd: PRICING.alignment.billing.monthly, yearlyUsd: PRICING.alignment.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
    signal: { monthlyUsd: PRICING.signal.billing.monthly, yearlyUsd: PRICING.signal.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
    agency: { monthlyUsd: PRICING.agency.billing.monthly, yearlyUsd: PRICING.agency.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
    scorefix: { monthlyUsd: 0, yearlyUsd: 0, oneTimeUsd: PRICING.scorefix.billing.monthly, billingModel: 'one_time' },
};

/* ----------------- Tier display + positioning helpers (client-safe) ----------------- */
const UI_DISPLAY_NAMES: Readonly<Record<UiTier, string>> = {
    observer: 'Observer (Free)',
    starter: 'Starter',
    alignment: 'Alignment (Core)',
    signal: 'Signal (Pro)',
    agency: 'Agency (VaaS)',
    scorefix: 'Score Fix',
};

const TIER_POSITIONING: Readonly<Record<CanonicalTier, string>> = {
    observer: 'free citation probe , see whether AI systems can parse and cite your page; immutable ledger record included',
    starter: 'full citation audit , complete evidence scan with prioritized fix actions tied to ledger gaps',
    alignment: 'structured citation engineering , turn evidence failures into citation-ready pages with step-by-step ledger-backed fixes',
    signal: 'triple-verified citation truth , triple-check consensus across 3 AI models with peer validation and score reconciliation',
    agency: 'multi-client citation operations , bulk evidence scanning, org-level citation registries, white-label ledger reports',
    scorefix: 'continuous citation repair , automated ledger monitoring, citation decay detection, and GitHub PR remediation tied to real evidence gaps',
};

const TIER_AUDIENCE: Readonly<Record<CanonicalTier, string>> = {
    observer: 'curious builders • founders testing the mirror • free forever',
    starter: 'solo founders • side-project owners • early-stage builders who need fixes not just scores',
    alignment: 'solo builders • early founders • no-code creators • production ready audits',
    signal: 'agencies • studios • internal teams • triple-verified citation truth',
    agency: 'digital agencies • VaaS operators • consultancies managing multi-client AI visibility',
    scorefix: 'teams that cannot afford citation decay • CI/CD integration • evidence-linked repair PRs',
};

export function getTierDisplayName(tier: CanonicalTier | LegacyTier): string {
    return UI_DISPLAY_NAMES[uiTierFromCanonical(tier as CanonicalTier | LegacyTier)] ?? UI_DISPLAY_NAMES.observer;
}

export function getTierPositioning(tier: CanonicalTier): string {
    return TIER_POSITIONING[tier];
}

export function getTierAudience(tier: CanonicalTier): string {
    return TIER_AUDIENCE[tier];
}

/* ----------------- Canonical scoring metadata (re-export safe file) ----------------- */
export { CANONICAL_DIMENSIONS, CANONICAL_DIMENSION_META, CANONICAL_WEIGHTS, CANONICAL_DIMENSION_LABELS, CANONICAL_DIMENSION_SHORT_LABELS } from '../../index.js';

/* ----------------- Execution class helpers (client) ----------------- */
export type AnalysisExecutionClass = 'LIVE' | 'DETERMINISTIC_FALLBACK' | 'SCRAPE_ONLY' | 'UPLOAD';

export function getAnalysisExecutionClass(result: AnalysisResponse): AnalysisExecutionClass {
    const r = result as unknown as Record<string, unknown>;
    const explicit = (r.analysis_integrity as Record<string, unknown> | undefined)?.execution_class ?? r.execution_class;
    if (explicit === 'LIVE' || explicit === 'DETERMINISTIC_FALLBACK' || explicit === 'SCRAPE_ONLY' || explicit === 'UPLOAD') return explicit as AnalysisExecutionClass;
    if ((result as any)?.scrape_warning) return 'SCRAPE_ONLY';
    if (((result as any)?.url || '').startsWith('upload://')) return 'UPLOAD';
    if ((result as any)?.visibility_score > 0) return 'LIVE';
    return 'DETERMINISTIC_FALLBACK';
}

/* ----------------- Scrape labels & pipeline ----------------- */
export type ScrapeMethod = 'http_fetch' | 'playwright' | 'browser_worker' | 'cf_browser_run' | 'geekflare_scrape' | 'firecrawl';
export const SCRAPE_METHOD_LABELS: Readonly<Record<ScrapeMethod, string>> = {
    http_fetch: 'HTTP Fetch',
    playwright: 'Playwright Browser',
    browser_worker: 'Browser Worker',
    cf_browser_run: 'CF Browser Run',
    geekflare_scrape: 'Geekflare JS Scrape',
    firecrawl: 'Firecrawl Full-Page Extract',
};
export const SCRAPE_PIPELINE_ORDER: readonly ScrapeMethod[] = [
    'http_fetch', 'playwright', 'geekflare_scrape', 'browser_worker', 'cf_browser_run'
] as const;

/* ----------------- BRAG + Support constants ----------------- */
export const BRAG_ACRONYM = 'BRAG';
export const BRAG_EXPANSION = 'Based-Retrieval-Auditable-Grading';
export const BRAG_TRAIL_LABEL = 'BRAG Trail';

export const META_TAG_CHAR_REQUIREMENTS = {
    title: { min: 52, max: 58 },
    description: { min: 155, max: 160 },
} as const;

export type SupportTicketCategory = 'general' | 'billing' | 'technical' | 'account' | 'audit_results' | 'api_integration' | 'feature_request' | 'bug_report';
export const SUPPORT_TICKET_CATEGORIES: ReadonlyArray<{ value: SupportTicketCategory; label: string }> = [
    { value: 'general', label: 'General' },
    { value: 'billing', label: 'Billing' },
    { value: 'technical', label: 'Technical' },
    { value: 'account', label: 'Account' },
    { value: 'audit_results', label: 'Audit Results' },
    { value: 'api_integration', label: 'API Integration' },
    { value: 'feature_request', label: 'Feature Request' },
    { value: 'bug_report', label: 'Bug Report' },
];

/* ----------------- Lightweight types used by client (approximate) ----------------- */
export type RecommendationPriority = 'high' | 'medium' | 'low';
export type RecommendationDifficulty = 'easy' | 'medium' | 'hard';
export interface Recommendation {
    id?: string;
    priority: RecommendationPriority;
    category: string;
    title: string;
    description: string;
    impact: string;
    difficulty: RecommendationDifficulty;
    implementation: string;
    estimatedTimeMinutes?: number;
}

export type SimulationRunResult = any;
export type AnalysisResponse = any;
export type ScanEvent = any;

/* ----------------- Lightweight citation / entity types (client-safe) ----------------- */
export type EntityRef = string;

export type CiteSourceType = 'web' | 'upload' | 'dataset' | 'manual' | string;

export interface CiteEntry {
    id: string; // deterministic citation id / hash
    url?: string;
    domain?: string;
    title?: string;
    snippet?: string;
    source?: CiteSourceType;
    timestamp?: number;
    [key: string]: any;
}

/* ----------------- Exports for client convenience ----------------- */
// Named exports are declared inline above; no additional re-exports required.
