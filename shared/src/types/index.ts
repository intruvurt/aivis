/* ========================= Product Definition (LOCKED) ========================= */
/**
 * AiVIS Cite Ledger , AI Citation Truth Engine
 *
 * SYSTEM OF RECORD: Whether AI models can cite you , with immutable ledger
 * evidence, not vanity analytics.
 *
 * CORE PIPELINE (canonical order, non-negotiable):
 *   URL input → evidence scan → citation resolution → immutable ledger commit
 *   → derived registry computation → action graph
 *
 * EVIDENCE LAYERS — data source taxonomy (4 external APIs, each feeds the ledger):
 *   Cloudflare  → behavior + traffic physics (AI crawler detection, cache trust)
 *   Geekflare   → technical citability (Lighthouse, TLS, load time, broken links)
 *   SERP + KG   → authority/entity validation (SERP presence, KG entity existence)
 *   GSC         → demand + intent drift (query decline, topic shift, demand gaps)
 *
 * SCORING CATEGORIES — the engine's 7 weighted dimensions (derived from ledger rows):
 *   Schema & Structured Data (20%) | Content Depth (18%) | Technical Trust (15%)
 *   Meta Tags & OG (15%)           | AI Readability (12%) | Heading Structure (10%)
 *   Security & Trust (10%)
 *
 * The "4 layers" above are INPUT taxonomy (data sources).
 * The "7 categories" are OUTPUT taxonomy (scoring dimensions).
 * They are complementary, not contradictory. Do not conflate them.
 *
 * 4-PART MOAT (what competitors cannot replicate):
 *   1. Deterministic execution  , same pipeline, same stage order, every time
 *   2. Immutable citation ledger , claims are audit-traceable after the fact
 *   3. Derived registry only     , no fabricated scores; all metrics from ledger rows
 *   4. Evidence-tied remediation , actions come from gaps, not generic advice
 *
 * NOT ABOUT:
 *   - Rankings, backlinks, or traditional SEO
 *   - Vanity analytics or dashboard impressions
 *   - Market demand or idea validation
 */

/**
 * Canonical positioning constants for AIVIS.
 * These are the source-of-truth strings used across marketing, API responses,
 * and system prompts. Do not duplicate or redefine elsewhere.
 */
export * from "./aiResponse.js";
export * from "./analytics.js";
export * from "./bragContract.js";
export * from "./citeLedger.js";
export * from "./error.js";
export * from "./googleAuth.js";
export * from "./integration.js";
export * from "./oauth.js";
export * from "./organization.js";
export * from "./policy.js";
export * from "./report.js";
export * from "./session.js";
export * from "./user.js";
export * from "./plans.js";
export type { Evidence } from "./evidence.js";
export type { AuditFinding } from "./audit.js";
export { CANONICAL_DIMENSIONS, CANONICAL_WEIGHTS, CANONICAL_DIMENSION_META } from './scoring.js';

// Telemetry types
export * from '../telemetry/types.js';

export const AIVIS_POSITIONING = {
    core_statement: 'AIVIS Cite Ledger is the system of record for whether AI models can cite you , with immutable ledger evidence, not vanity analytics.',
    tagline: 'Not where you rank. Whether AI will quote you at all.',
    product_class: 'AI Citation Truth Engine',
    evidence_layers: {
        cloudflare: 'Behavior + traffic physics layer , AI crawler detection, cache hit/latency reliability, trust gate scoring.',
        geekflare: 'Technical citability layer , Lighthouse, load time, TLS, broken links as AI-crawl readiness signals.',
        serp_kg: 'Authority + entity validation layer , SERP presence and Knowledge Graph entity confirmation.',
        gsc: 'Demand + intent drift layer , query decline, topic shift, demand-to-ledger gap mapping.',
    } as const,
    moat: [
        'Deterministic execution: same pipeline, same stage order, every time.',
        'Immutable citation ledger: every claim is audit-traceable after the fact.',
        'Derived registry only: no fabricated scores , all metrics computed from committed ledger rows.',
        'Evidence-tied remediation: every fix action is traceable to a specific ledger gap.',
    ] as const,
    operating_model: [
        'Input: URL + optional brand seed',
        'Evidence scan: run canonical pipeline, resolve cited vs uncited',
        'Truth record: commit scan_id + citation ledger rows',
        'Decision layer: derive registry, identify exact missing presence',
        'Action layer: generate fix actions linked to ledger evidence',
    ] as const,
    gtm_use_cases: [
        'Pre-launch AI readiness audit , technical + entity + citation baseline before publish',
        'Post-publish citation verification , confirm whether models actually cite you after launch',
        'Competitive displacement watch , surface where competitors are cited and you are not',
        'Always-on score repair (Scorefix) , recurring retention loop tied to citation decay',
    ] as const,
} as const;

/* ========================= Canonical tier system ========================= */

export type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

/**
 * Legacy tier aliases for backwards compatibility
 */
export type LegacyTier = 'free' | 'core' | 'premium';

/**
 * Public-facing tiers for marketing/UI
 * NOTE: UiTier is intentionally identical to CanonicalTier.
 * If UI naming ever diverges from canonical naming, update the
 * LEGACY_TO_UI_TIER map and canonicalTierFromUi() accordingly.
 */
export type UiTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

/** Convenience re-aliases for external consumers */
export type Tier = CanonicalTier;
export type { User } from './user.js';

/* ========================= Tier lookup maps ========================= */

const LEGACY_TO_UI_TIER: Readonly<Record<CanonicalTier | LegacyTier, UiTier>> = {
    // canonical pass-through
    observer: 'observer',
    starter: 'starter',
    alignment: 'alignment',
    signal: 'signal',
    agency: 'agency',
    scorefix: 'scorefix',
    // legacy aliases
    free: 'observer',
    core: 'alignment',
    premium: 'signal',
};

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
    scorefix: 'teams that cannot afford citation decay • CI/CD integration • always-on ledger repair',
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

/**
 * Valid tier strings accepted at runtime (includes legacy + canonical).
 * 'enterprise' and 'pro' are intentionally excluded - they have no defined
 * mapping and will be rejected by isAuthUser() rather than silently
 * falling through to 'observer'.
 */
const VALID_TIER_STRINGS: ReadonlySet<string> = new Set<CanonicalTier | LegacyTier>([
    'observer',
    'starter',
    'agency',
    'alignment',
    'signal',
    'scorefix',
    'free',
    'core',
    'premium',
]);

/* ========================= Tier utility functions ========================= */

/**
 * Converts canonical or legacy tier string to the corresponding UiTier.
 * Falls back to 'observer' for unrecognized values - log a warning in callers
 * if this fallback is reached unexpectedly.
 */
export function uiTierFromCanonical(tier: CanonicalTier | LegacyTier): UiTier {
    return LEGACY_TO_UI_TIER[tier] ?? 'observer';
}

/**
 * Converts UiTier to CanonicalTier.
 * UiTier === CanonicalTier today; this function exists as a seam in case
 * they diverge in future.
 */
export function canonicalTierFromUi(tier: UiTier): CanonicalTier {
    return tier;
}

/**
 * Get the human-readable display name for a tier (supports legacy).
 */
export function getTierDisplayName(tier: CanonicalTier | LegacyTier): string {
    return UI_DISPLAY_NAMES[uiTierFromCanonical(tier)] ?? UI_DISPLAY_NAMES.observer;
}

/**
 * Get the one-line positioning tagline for a canonical tier.
 */
export function getTierPositioning(tier: CanonicalTier): string {
    return TIER_POSITIONING[tier];
}

/**
 * Get the target audience descriptor for a canonical tier.
 */
export function getTierAudience(tier: CanonicalTier): string {
    return TIER_AUDIENCE[tier];
}

/**
 * Returns true if the user's tier meets or exceeds the required tier.
 */
export function meetsMinimumTier(
    userTier: CanonicalTier | LegacyTier,
    requiredTier: CanonicalTier
): boolean {
    const userRank = TIER_HIERARCHY[userTier] ?? 0;
    const requiredRank = TIER_HIERARCHY[requiredTier] ?? 0;
    return userRank >= requiredRank;
}

/* ========================= Tier feature limits ========================= */

export type TierLimitView = {
    label: string;
    auditsPerMonth: number | 'custom';
    reports: number | 'custom';
    scoreHistory: boolean;
    publicShareReports: boolean;
    tamAgent: 'none' | 'basic' | 'advanced';
    remediation: 'none' | 'guided' | 'advanced' | 'done-with-you';
};

// auditsPerMonth/reports MUST equal PRICING[tier].limits.scans. PRICING is declared
// later in this module (TDZ forbids referencing it here), so these literals are kept
// in lockstep by hand and verified by the pricing-contract test. Do NOT put a price
// (15/49/149) in auditsPerMonth , that was the prior drift bug (Signal showed 200/wrong).
export const CLIENT_TIER_LIMITS: Readonly<Record<UiTier, TierLimitView>> = {
    observer: { label: 'Observer', auditsPerMonth: 3, reports: 3, scoreHistory: false, publicShareReports: true, tamAgent: 'none', remediation: 'none' },
    starter: { label: 'Starter', auditsPerMonth: 30, reports: 30, scoreHistory: true, publicShareReports: true, tamAgent: 'basic', remediation: 'guided' },
    alignment: { label: 'Alignment', auditsPerMonth: 100, reports: 100, scoreHistory: true, publicShareReports: true, tamAgent: 'advanced', remediation: 'guided' },
    signal: { label: 'Signal', auditsPerMonth: 400, reports: 400, scoreHistory: true, publicShareReports: true, tamAgent: 'advanced', remediation: 'advanced' },
    agency: { label: 'Agency', auditsPerMonth: 'custom', reports: 'custom', scoreHistory: true, publicShareReports: true, tamAgent: 'advanced', remediation: 'advanced' },
    scorefix: { label: 'ScoreFix', auditsPerMonth: 250, reports: 250, scoreHistory: true, publicShareReports: true, tamAgent: 'advanced', remediation: 'done-with-you' },
};

export function getClientTierLimits(tier: CanonicalTier | LegacyTier | string | null | undefined): TierLimitView {
    if (!tier) return CLIENT_TIER_LIMITS.observer;
    const uiTier = uiTierFromCanonical(tier as CanonicalTier | LegacyTier);
    return CLIENT_TIER_LIMITS[uiTier] ?? CLIENT_TIER_LIMITS.observer;
}

export function getTierLabel(tier: CanonicalTier | LegacyTier | string | null | undefined): string {
    return getClientTierLimits(tier).label;
}

export function formatTierLimit(value: number | 'custom'): string {
    return value === 'custom' ? 'Custom' : String(value);
}
export interface TierLimits {
    /** -1 means unlimited */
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
    /** ScoreFix-exclusive: continuous background ledger scanning + drift detection */
    hasContinuousLedgerRepair: boolean;
    /** ScoreFix-exclusive: 6-hour watch-mode loop with auto-fix threshold */
    hasLedgerWatchMode: boolean;
    /** ScoreFix-exclusive: delta tracking across repair cycles */
    hasEvidenceDeltaTracking: boolean;
    hasTeamWorkspaces: boolean;
    maxScheduledRescans: number;
    allowedRescanFrequencies: readonly string[];
    maxApiKeys: number;
    maxWebhooks: number;
    maxReportDeliveries: number;
    maxTeamMembers: number;
    maxStoredAudits: number;
    /** Monthly API call quota for external API (0 = no API access, -1 = unlimited) */
    maxApiRequestsPerMonth: number;
    /** Agency / VaaS extras */
    hasAgencyDashboard: boolean;
    hasBulkFix: boolean;
    hasOrgBranding: boolean;
    hasEmbedWidgets: boolean;
    hasIndustryBenchmarks: boolean;
    hasCustomDomain: boolean;
    /** -1 = unlimited */
    maxProjects: number;
    /** Max query suggestions surfaced / stored per citation bundle (0 = observer default) */
    maxCitationQueries: number;
    /** Max citation probe tests per calendar month (0 = no access, -1 = unlimited) */
    maxCitationTestsPerMonth: number;
    /** Max AI tokens consumable per calendar day (protects against runaway costs; -1 = unlimited) */
    dailyAiTokenLimit: number;
}

/* ══════════════════════════════════════════════════════════════════════════
 * PRICING CONTRACT , SINGLE SOURCE OF TRUTH
 * ──────────────────────────────────────────────────────────────────────────
 * Every number that appears in UI, checkout, Stripe, PayPal, or limit
 * enforcement MUST be derived from this object. If a price or limit exists
 * anywhere else in the codebase, it is a bug.
 * ══════════════════════════════════════════════════════════════════════════ */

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
        /** Above 1,500 audits/mo is sold as a custom enterprise plan via sales. */
        unlimitedContactSales: true,
    },
    scorefix: {
        name: 'Score Fix',
        billing: { monthly: 299, yearly: 0, yearlyDiscount: 0 },
        credits: 250,
        /** Output range (code lines) varies by issue complexity , internal only */
        output: { low: 1000, medium: 700, high: 400 },
        // ScoreFix grants a 250-audit allowance (usable within the 30-day re-audit
        // window). This is the single source of truth for both TIER_LIMITS and the
        // canonical billing plan auditLimit.
        limits: { scans: 250, competitors: 10, citations: 250 },
    },
} as const;

/** Effective monthly price when billed annually (derived from PRICING) */
export function annualMonthlyPrice(tier: 'starter' | 'alignment' | 'signal'): number {
    const p = PRICING[tier].billing;
    return Math.round((p.yearly / 12) * 100) / 100;
}

export const TIER_LIMITS: Readonly<Record<CanonicalTier, TierLimits>> = {
    observer: {
        scansPerMonth: 3,
        pagesPerScan: 1,
        competitors: 0,
        cacheDays: 3,
        hasExports: false,
        hasForceRefresh: false,
        hasApiAccess: false,
        hasWhiteLabel: false,
        hasScheduledRescans: false,
        hasReportHistory: false,
        hasShareableLink: true,
        hasMentionDigests: false,
        hasNicheDiscovery: false,
        hasTripleCheck: false,
        hasAlertIntegrations: false,
        hasAutomationWorkflows: false,
        hasPriorityQueue: false,
        hasAutoFixPR: false,
        hasBatchRemediation: false,
        hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false,
        hasLedgerWatchMode: false,
        hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: false,
        maxScheduledRescans: 0,
        allowedRescanFrequencies: [],
        maxApiKeys: 0,
        maxWebhooks: 0,
        maxReportDeliveries: 0,
        maxTeamMembers: 1,
        maxStoredAudits: 10,
        maxApiRequestsPerMonth: 0,
        hasAgencyDashboard: false,
        hasBulkFix: false,
        hasOrgBranding: false,
        hasEmbedWidgets: false,
        hasIndustryBenchmarks: false,
        hasCustomDomain: false,
        maxProjects: 1,
        maxCitationQueries: 0,
        maxCitationTestsPerMonth: 0,
        dailyAiTokenLimit: -1,
    },
    starter: {
        scansPerMonth: 30,
        pagesPerScan: 3,
        competitors: 0,
        cacheDays: 14,
        hasExports: true,
        hasForceRefresh: true,
        hasApiAccess: true,
        hasWhiteLabel: false,
        hasScheduledRescans: false,
        hasReportHistory: true,
        hasShareableLink: true,
        hasMentionDigests: false,
        hasNicheDiscovery: false,
        hasTripleCheck: false,
        hasAlertIntegrations: false,
        hasAutomationWorkflows: false,
        hasPriorityQueue: false,
        hasAutoFixPR: false,
        hasBatchRemediation: false,
        hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false,
        hasLedgerWatchMode: false,
        hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: false,
        maxScheduledRescans: 0,
        allowedRescanFrequencies: [],
        maxApiKeys: 1,
        maxWebhooks: 1,
        maxReportDeliveries: 5,
        maxTeamMembers: 3,
        maxStoredAudits: 50,
        maxApiRequestsPerMonth: 10000,
        hasAgencyDashboard: false,
        hasBulkFix: false,
        hasOrgBranding: false,
        hasEmbedWidgets: false,
        hasIndustryBenchmarks: false,
        hasCustomDomain: false,
        maxProjects: 3,
        maxCitationQueries: 10,
        maxCitationTestsPerMonth: 5,
        dailyAiTokenLimit: 100000,
    },
    alignment: {
        scansPerMonth: 100,
        pagesPerScan: 5,
        competitors: 1,
        cacheDays: 30,
        hasExports: true,
        hasForceRefresh: true,
        hasApiAccess: true,
        hasWhiteLabel: false,
        hasScheduledRescans: false,
        hasReportHistory: true,
        hasShareableLink: true,
        hasMentionDigests: true,
        hasNicheDiscovery: true,
        hasTripleCheck: true,
        hasAlertIntegrations: true,
        hasAutomationWorkflows: true,
        hasPriorityQueue: true,
        hasAutoFixPR: false,
        hasBatchRemediation: false,
        hasEvidenceLinkedPRs: false,
        hasContinuousLedgerRepair: false,
        hasLedgerWatchMode: false,
        hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 1,
        allowedRescanFrequencies: ['daily', 'weekly'],
        maxApiKeys: 5,
        maxWebhooks: 5,
        maxReportDeliveries: 25,
        maxTeamMembers: 10,
        maxStoredAudits: 250,
        maxApiRequestsPerMonth: 50000,
        hasAgencyDashboard: false,
        hasBulkFix: false,
        hasOrgBranding: false,
        hasEmbedWidgets: false,
        hasIndustryBenchmarks: false,
        hasCustomDomain: false,
        maxProjects: 10,
        maxCitationQueries: 50,
        maxCitationTestsPerMonth: 20,
        dailyAiTokenLimit: 500000,
    },
    signal: {
        scansPerMonth: 400,
        pagesPerScan: 10,
        competitors: 10,
        cacheDays: 60,
        hasExports: true,
        hasForceRefresh: true,
        hasApiAccess: true,
        hasWhiteLabel: true,
        hasScheduledRescans: true,
        hasReportHistory: true,
        hasShareableLink: true,
        hasMentionDigests: true,
        hasNicheDiscovery: true,
        hasTripleCheck: true,
        hasAlertIntegrations: true,
        hasAutomationWorkflows: true,
        hasPriorityQueue: true,
        hasAutoFixPR: true,
        hasBatchRemediation: true,
        hasEvidenceLinkedPRs: true,
        hasContinuousLedgerRepair: false,
        hasLedgerWatchMode: false,
        hasEvidenceDeltaTracking: false,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 5,
        allowedRescanFrequencies: ['daily', 'weekly', 'monthly'],
        maxApiKeys: 20,
        maxWebhooks: 20,
        maxReportDeliveries: 100,
        maxTeamMembers: 50,
        maxStoredAudits: 1000,
        maxApiRequestsPerMonth: 250000,
        hasAgencyDashboard: false,
        hasBulkFix: true,
        hasOrgBranding: true,
        hasEmbedWidgets: true,
        hasIndustryBenchmarks: true,
        hasCustomDomain: false,
        maxProjects: 50,
        maxCitationQueries: 200,
        maxCitationTestsPerMonth: 100,
        dailyAiTokenLimit: 2000000,
    },
    agency: {
        scansPerMonth: 1500,
        pagesPerScan: 20,
        competitors: 50,
        cacheDays: 90,
        hasExports: true,
        hasForceRefresh: true,
        hasApiAccess: true,
        hasWhiteLabel: true,
        hasScheduledRescans: true,
        hasReportHistory: true,
        hasShareableLink: true,
        hasMentionDigests: true,
        hasNicheDiscovery: true,
        hasTripleCheck: true,
        hasAlertIntegrations: true,
        hasAutomationWorkflows: true,
        hasPriorityQueue: true,
        hasAutoFixPR: true,
        hasBatchRemediation: true,
        hasEvidenceLinkedPRs: true,
        hasContinuousLedgerRepair: true,
        hasLedgerWatchMode: true,
        hasEvidenceDeltaTracking: true,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 10,
        allowedRescanFrequencies: ['hourly', 'daily', 'weekly', 'monthly'],
        maxApiKeys: 200,
        maxWebhooks: 200,
        maxReportDeliveries: 1000,
        maxTeamMembers: 1000,
        maxStoredAudits: -1,
        maxApiRequestsPerMonth: -1,
        hasAgencyDashboard: true,
        hasBulkFix: true,
        hasOrgBranding: true,
        hasEmbedWidgets: true,
        hasIndustryBenchmarks: true,
        hasCustomDomain: true,
        maxProjects: -1,
        maxCitationQueries: -1,
        maxCitationTestsPerMonth: -1,
        dailyAiTokenLimit: -1,
    },
    scorefix: {
        scansPerMonth: 250,
        pagesPerScan: 5,
        competitors: 10,
        cacheDays: 30,
        hasExports: true,
        hasForceRefresh: true,
        hasApiAccess: true,
        hasWhiteLabel: false,
        hasScheduledRescans: true,
        hasReportHistory: true,
        hasShareableLink: true,
        hasMentionDigests: true,
        hasNicheDiscovery: true,
        hasTripleCheck: true,
        hasAlertIntegrations: true,
        hasAutomationWorkflows: true,
        hasPriorityQueue: true,
        hasAutoFixPR: true,
        hasBatchRemediation: true,
        hasEvidenceLinkedPRs: true,
        hasContinuousLedgerRepair: true,
        hasLedgerWatchMode: true,
        hasEvidenceDeltaTracking: true,
        hasTeamWorkspaces: true,
        maxScheduledRescans: 5,
        allowedRescanFrequencies: ['daily', 'weekly', 'monthly'],
        maxApiKeys: 50,
        maxWebhooks: 50,
        maxReportDeliveries: 250,
        maxTeamMembers: 250,
        maxStoredAudits: 5000,
        maxApiRequestsPerMonth: 1000000,
        hasAgencyDashboard: true,
        hasBulkFix: true,
        hasOrgBranding: true,
        hasEmbedWidgets: true,
        hasIndustryBenchmarks: true,
        hasCustomDomain: true,
        maxProjects: 1000,
        maxCitationQueries: 1000,
        maxCitationTestsPerMonth: 1000,
        dailyAiTokenLimit: -1,
    },
};
