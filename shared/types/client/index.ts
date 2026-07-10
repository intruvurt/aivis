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
        limits: { scans: 30, competitors: 0, citations: 5 },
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
        maxCitationQueries: 10, maxCitationTestsPerMonth: 5, dailyAiTokenLimit: 500_000,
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
        hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: true,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: true,
        hasAlertIntegrations: true, hasAutomationWorkflows: true, hasPriorityQueue: true,
        hasAutoFixPR: false, hasBatchRemediation: true, hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 4, allowedRescanFrequencies: ['daily', 'weekly', 'monthly'] as readonly string[],
        maxApiKeys: 5, maxWebhooks: 5, maxReportDeliveries: 25, maxTeamMembers: 10, maxStoredAudits: 500,
        maxApiRequestsPerMonth: 5000,
        hasAgencyDashboard: false, hasBulkFix: true, hasOrgBranding: false,
        hasEmbedWidgets: true, hasIndustryBenchmarks: true, hasCustomDomain: false, maxProjects: 10,
        maxCitationQueries: 250, maxCitationTestsPerMonth: 250, dailyAiTokenLimit: 4_000_000,
    },
    agency: {
        scansPerMonth: 1500, pagesPerScan: 250, competitors: 50, cacheDays: 180,
        hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: true,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: true,
        hasAlertIntegrations: true, hasAutomationWorkflows: true, hasPriorityQueue: true,
        hasAutoFixPR: false, hasBatchRemediation: true, hasEvidenceLinkedPRs: true,
        hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 10, allowedRescanFrequencies: ['daily', 'weekly', 'monthly'] as readonly string[],
        maxApiKeys: 20, maxWebhooks: 20, maxReportDeliveries: 200, maxTeamMembers: 200, maxStoredAudits: 5000,
        maxApiRequestsPerMonth: 50_000,
        hasAgencyDashboard: true, hasBulkFix: true, hasOrgBranding: true,
        hasEmbedWidgets: true, hasIndustryBenchmarks: true, hasCustomDomain: true, maxProjects: 200,
        maxCitationQueries: 1000, maxCitationTestsPerMonth: 1000, dailyAiTokenLimit: 20_000_000,
    },
    scorefix: {
        scansPerMonth: 250, pagesPerScan: 10, competitors: 10, cacheDays: 30,
        hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: false,
        hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
        hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: false,
        hasAlertIntegrations: false, hasAutomationWorkflows: false, hasPriorityQueue: true,
        hasAutoFixPR: false, hasBatchRemediation: false, hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: true, hasLedgerWatchMode: true, hasEvidenceDeltaTracking: true,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 5, allowedRescanFrequencies: ['weekly', 'monthly'] as readonly string[],
        maxApiKeys: 5, maxWebhooks: 5, maxReportDeliveries: 25, maxTeamMembers: 10, maxStoredAudits: 250,
        maxApiRequestsPerMonth: 10_000,
        hasAgencyDashboard: false, hasBulkFix: true, hasOrgBranding: false,
        hasEmbedWidgets: false, hasIndustryBenchmarks: false, hasCustomDomain: false, maxProjects: 5,
        maxCitationQueries: 250, maxCitationTestsPerMonth: 250, dailyAiTokenLimit: 10_000_000,
    },
};

export function getTierLimitsForUser(tier: CanonicalTier | LegacyTier): TierLimits {
    return TIER_LIMITS[uiTierFromCanonical(tier)];
}

export const getTierLimits = getTierLimitsForUser;

/* ----------------- Canonical scoring metadata (re-export safe file) ----------------- */
export { CANONICAL_DIMENSIONS, CANONICAL_DIMENSION_META, CANONICAL_WEIGHTS } from '../scoring.js';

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

/* ----------------- Exports for client convenience ----------------- */
export { PRICING };
export { TIER_LIMITS };
export { meetsMinimumTier };
export { getTierLimitsForUser, getTierLimits };
export { BRAG_ACRONYM, BRAG_EXPANSION, BRAG_TRAIL_LABEL, META_TAG_CHAR_REQUIREMENTS, SUPPORT_TICKET_CATEGORIES, SCRAPE_METHOD_LABELS, SCRAPE_PIPELINE_ORDER };

export default {} as const;
