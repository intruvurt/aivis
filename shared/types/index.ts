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
 * SCORING CATEGORIES — the engine's 10 AVS-V3 weighted dimensions (derived from ledger rows):
 *   Schema & Structured Data (18%) | Entity & Heading Signals (14%) | Authority/E-E-A-T (12%)
 *   Meta Tags & OG (10%)           | Content Depth (10%)            | Crawlability/Bot Access (8%)
 *   Renderability/Page Speed (8%)  | Citation Signal Quality (8%)   | Indexability/Link Graph (6%)
 *   Security & Trust (6%)
 *
 * The "4 layers" above are INPUT taxonomy (data sources).
 * The "10 categories" are OUTPUT taxonomy (scoring dimensions).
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
 * Canonical positioning constants for AiVIS Cite Ledger.
 * These are the source-of-truth strings used across marketing, API responses,
 * and system prompts. Do not duplicate or redefine elsewhere.
 */
export * from "./aiResponse";
export * from "./analytics";
export * from "./bragContract";
export * from "../auditDegradation";
export * from "./citeLedger";
export * from "./error";
export * from "./googleAuth";
export * from "./integration";
export * from "./oauth";
export * from "./organization";
export * from "./policy";
export * from "./report";
export * from "./session";
export * from "./user";
export * from "./probeLab";
export * from "./plans";
export type {
  BillingInterval,
  BillingFeatureKey,
  BillingFeatures,
  PlanKey,
  LegacyPlanShape,
} from "./plans";
// Re-export canonical entity and intent from src/ (compiled to dist/)
export * from "../src/canonicalEntity";
export * from "../src/canonicalIntent";
// Re-export billing constants from the package runtime location.
export { BILLING_FEATURE_REQUIRED_PLAN } from "../src/billing";
export * from "../queryTrustTypes";
export type { AuditFinding } from "./audit";
export type { ObservabilityEvent } from "../auditObservability";
export type { RedisClient as CacheRedisClient } from "../serviceAvailability";
export { CANONICAL_DIMENSIONS, CANONICAL_WEIGHTS, CANONICAL_DIMENSION_META, CANONICAL_DIMENSION_LABELS, CANONICAL_DIMENSION_SHORT_LABELS } from '../src/scoring';
export type { CanonicalDimensionMeta, CanonicalDimension } from '../src/scoring';

// BIX action registry — typed contract for every target-dependent action.
export {
  BIX_ACTIONS,
  getBixAction,
  bixActionRequiresTarget,
} from './bixActions';
export type {
  BixInvocationState,
  BixStreamEvent,
  BixTargetSource,
  BixTargetSuggestion,
  BixTargetResolution,
  BixAuthorizationPolicy,
  BixBudgetPolicy,
  BixActionDefinition,
} from './bixActions';

// Telemetry types
export * from './telemetry/types';

// Scraper evidence pipeline types — canonical evidence contract for the scraper
export {
  type EvidenceStatus,
  type Evidence as ScraperEvidence,
  type SignalType,
  type FieldResolution,
  type JsonLdNode,
  type SemanticExtraction,
  type SitemapUrl,
  type PageIdentity,
  type AccuracyGates,
  type ScrapeStage,
  type StageResult,
  type TierSignalScrapeResult,
  type EvidencePipelineResult,
} from './scraperEvidence';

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
    'Score repair PRs (Scorefix) , evidence-linked fixes for citation decay',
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
export type User = AuthUser;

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

export const UI_DISPLAY_NAMES: Readonly<Record<UiTier, string>> = {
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
  /** ScoreFix-exclusive: reserved for a 6-hour watch loop (not built yet; no worker reads it) */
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
    scansPerMonth: PRICING.observer.limits.scans, pagesPerScan: 2, competitors: 0, cacheDays: 7,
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
    maxCitationQueries: 10, maxCitationTestsPerMonth: PRICING.observer.limits.citations,
    dailyAiTokenLimit: 50_000,
  },
  starter: {
    scansPerMonth: PRICING.starter.limits.scans, pagesPerScan: 8, competitors: 0, cacheDays: 14,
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
    maxCitationQueries: 10, maxCitationTestsPerMonth: PRICING.starter.limits.citations,
    dailyAiTokenLimit: 500_000,
  },
  alignment: {
    scansPerMonth: PRICING.alignment.limits.scans, pagesPerScan: 35, competitors: 1, cacheDays: 30,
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
    maxCitationQueries: 50, maxCitationTestsPerMonth: PRICING.alignment.limits.citations,
    dailyAiTokenLimit: 2_000_000,
  },
  signal: {
    scansPerMonth: PRICING.signal.limits.scans, pagesPerScan: 100, competitors: 10, cacheDays: 90,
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
    maxCitationQueries: 200, maxCitationTestsPerMonth: PRICING.signal.limits.citations,
    dailyAiTokenLimit: 5_000_000,
  },
  agency: {
    scansPerMonth: PRICING.agency.limits.scans, pagesPerScan: 200, competitors: 50, cacheDays: 90,
    hasExports: true, hasForceRefresh: true, hasApiAccess: true, hasWhiteLabel: true,
    hasScheduledRescans: true, hasReportHistory: true, hasShareableLink: true,
    hasMentionDigests: true, hasNicheDiscovery: true, hasTripleCheck: true,
    hasAlertIntegrations: true, hasAutomationWorkflows: true, hasPriorityQueue: true,
    hasAutoFixPR: false, hasBatchRemediation: true, hasEvidenceLinkedPRs: false,
    hasContinuousLedgerRepair: false, hasLedgerWatchMode: false, hasEvidenceDeltaTracking: false,
    hasTeamWorkspaces: true,
    maxScheduledRescans: -1, allowedRescanFrequencies: ['daily', 'weekly', 'biweekly', 'monthly'] as readonly string[],
    maxApiKeys: 50, maxWebhooks: 100, maxReportDeliveries: -1, maxTeamMembers: 30, maxStoredAudits: -1,
    maxApiRequestsPerMonth: 20000,
    hasAgencyDashboard: true, hasBulkFix: true, hasOrgBranding: true,
    hasEmbedWidgets: true, hasIndustryBenchmarks: true, hasCustomDomain: false /* not built yet; do not advertise */, maxProjects: -1,
    maxCitationQueries: 200, maxCitationTestsPerMonth: PRICING.agency.limits.citations,
    dailyAiTokenLimit: -1,
  },
  scorefix: {
    scansPerMonth: PRICING.scorefix.limits.scans, pagesPerScan: 220, competitors: 10, cacheDays: 90,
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
    maxCitationQueries: 400, maxCitationTestsPerMonth: PRICING.scorefix.limits.citations,
    dailyAiTokenLimit: 15_000_000,
  },
} as const;

export interface InterpretationDriftPolicy {
  enabled: boolean;
  /** Maximum interpretation snapshots per tenant per week (per user+workspace). */
  weeklySnapshotCap: number;
  warningThreshold: number;
  criticalThreshold: number;
  /** Competitor substitution drift at/above this threshold triggers misunderstanding alerts. */
  competitorSubstitutionThreshold: number;
}

export const INTERPRETATION_DRIFT_POLICY: Readonly<Record<CanonicalTier, InterpretationDriftPolicy>> = {
  observer: {
    enabled: false,
    weeklySnapshotCap: 0,
    warningThreshold: 0.35,
    criticalThreshold: 0.55,
    competitorSubstitutionThreshold: 0.6,
  },
  starter: {
    enabled: true,
    weeklySnapshotCap: 4,
    warningThreshold: 0.3,
    criticalThreshold: 0.5,
    competitorSubstitutionThreshold: 0.55,
  },
  alignment: {
    enabled: true,
    weeklySnapshotCap: 20,
    warningThreshold: 0.25,
    criticalThreshold: 0.42,
    competitorSubstitutionThreshold: 0.45,
  },
  signal: {
    enabled: true,
    weeklySnapshotCap: 80,
    warningThreshold: 0.2,
    criticalThreshold: 0.35,
    competitorSubstitutionThreshold: 0.35,
  },
  agency: {
    enabled: true,
    weeklySnapshotCap: 250,
    warningThreshold: 0.18,
    criticalThreshold: 0.3,
    competitorSubstitutionThreshold: 0.3,
  },
  scorefix: {
    enabled: true,
    weeklySnapshotCap: 120,
    warningThreshold: 0.18,
    criticalThreshold: 0.3,
    competitorSubstitutionThreshold: 0.28,
  },
} as const;

/**
 * Get feature limits for a tier, with legacy tier support.
 */
export function getTierLimitsForUser(tier: CanonicalTier | LegacyTier): TierLimits {
  return TIER_LIMITS[uiTierFromCanonical(tier)];
}

/** Alias for getTierLimitsForUser */
export const getTierLimits = getTierLimitsForUser;

/**
 * Get feature limits adjusted for trial users (50% of numeric caps).
 * Boolean features remain unchanged; only numeric limits are halved.
 */
export function getTrialAdjustedLimits(tier: CanonicalTier | LegacyTier): TierLimits {
  const base = getTierLimitsForUser(tier);
  return {
    ...base,
    scansPerMonth: Math.max(1, Math.floor(base.scansPerMonth * TRIAL_LIMIT_MODIFIER)),
    pagesPerScan: Math.max(1, Math.floor(base.pagesPerScan * TRIAL_LIMIT_MODIFIER)),
    maxScheduledRescans: Math.floor(base.maxScheduledRescans * TRIAL_LIMIT_MODIFIER),
    maxApiKeys: Math.floor(base.maxApiKeys * TRIAL_LIMIT_MODIFIER),
    maxWebhooks: Math.floor(base.maxWebhooks * TRIAL_LIMIT_MODIFIER),
    maxReportDeliveries: Math.floor(base.maxReportDeliveries * TRIAL_LIMIT_MODIFIER),
    maxTeamMembers: Math.floor(base.maxTeamMembers * TRIAL_LIMIT_MODIFIER),
    maxStoredAudits: Math.floor(base.maxStoredAudits * TRIAL_LIMIT_MODIFIER),
    maxApiRequestsPerMonth: Math.floor(base.maxApiRequestsPerMonth * TRIAL_LIMIT_MODIFIER),
    maxProjects: Math.floor(base.maxProjects * TRIAL_LIMIT_MODIFIER),
  };
}

/* ── Tier pricing (derived from PRICING) ────────────────────────────────── */
export type TierBillingModel = 'free' | 'subscription' | 'one_time';

export interface TierPricing {
  monthlyUsd: number;
  yearlyUsd: number;
  oneTimeUsd: number;
  billingModel: TierBillingModel;
}

export const CANONICAL_TIER_PRICING: Readonly<Record<CanonicalTier, TierPricing>> = {
  observer: { monthlyUsd: PRICING.observer.billing.monthly, yearlyUsd: PRICING.observer.billing.yearly, oneTimeUsd: 0, billingModel: 'free' },
  starter: { monthlyUsd: PRICING.starter.billing.monthly, yearlyUsd: PRICING.starter.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
  alignment: { monthlyUsd: PRICING.alignment.billing.monthly, yearlyUsd: PRICING.alignment.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
  signal: { monthlyUsd: PRICING.signal.billing.monthly, yearlyUsd: PRICING.signal.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
  scorefix: { monthlyUsd: 0, yearlyUsd: 0, oneTimeUsd: PRICING.scorefix.billing.monthly, billingModel: 'one_time' },
  agency: { monthlyUsd: PRICING.agency.billing.monthly, yearlyUsd: PRICING.agency.billing.yearly, oneTimeUsd: 0, billingModel: 'subscription' },
};

/* Billing plans and compatibility helpers are provided by ./plans.ts
   (re-exported near the top of this module). Keep the canonical
   billing shapes and helpers centralized there to avoid duplicate
   definitions and type drift. */

/* ── Analysis execution class ───────────────────────────────────────────── */
export type AnalysisExecutionClass = 'LIVE' | 'DETERMINISTIC_FALLBACK' | 'SCRAPE_ONLY' | 'UPLOAD';

export function getAnalysisExecutionClass(result: AnalysisResponse): AnalysisExecutionClass {
  const r = result as unknown as Record<string, unknown>;
  const explicit =
    (r.analysis_integrity as Record<string, unknown> | undefined)?.execution_class ??
    r.execution_class;
  if (
    explicit === 'LIVE' ||
    explicit === 'DETERMINISTIC_FALLBACK' ||
    explicit === 'SCRAPE_ONLY' ||
    explicit === 'UPLOAD'
  ) return explicit as AnalysisExecutionClass;
  if (result.scrape_warning) return 'SCRAPE_ONLY';
  if ((result.url || '').startsWith('upload://')) return 'UPLOAD';
  if (result.visibility_score > 0) return 'LIVE';
  return 'DETERMINISTIC_FALLBACK';
}

/* ── Tool credit costs ──────────────────────────────────────────────────── */
export type ToolAction = 'citation_query' | 'reverse_engineer' | 'mention_scan' | 'competitor_scan' | 'mention_juice';

export interface ToolCreditRule {
  freeMonthly: Readonly<Record<CanonicalTier, number>>;
  creditCost: number;
}

export const TOOL_CREDIT_COSTS: Readonly<Record<ToolAction, ToolCreditRule>> = {
  citation_query: { freeMonthly: { observer: 0, starter: 0, alignment: 5, signal: 20, scorefix: 10, agency: 50 }, creditCost: 1 },
  reverse_engineer: { freeMonthly: { observer: 0, starter: 0, alignment: 3, signal: 10, scorefix: 5, agency: 20 }, creditCost: 2 },
  mention_scan: { freeMonthly: { observer: 0, starter: 0, alignment: 3, signal: 10, scorefix: 5, agency: 20 }, creditCost: 1 },
  competitor_scan: { freeMonthly: { observer: 0, starter: 0, alignment: 2, signal: 5, scorefix: 3, agency: 10 }, creditCost: 2 },
  mention_juice: { freeMonthly: { observer: 0, starter: 0, alignment: 3, signal: 10, scorefix: 5, agency: 20 }, creditCost: 1 },
};

/* ── Milestones ─────────────────────────────────────────────────────────── */
export type MilestoneKey =
  | 'first_audit'
  | 'power_scanner_25'
  | 'century_club_100'
  | 'score_improver_10'
  | 'citation_hunter_10'
  | 'competitor_watcher_3'
  | 'streak_7_days'
  | 'referral_star_3';

export interface MilestoneDefinition {
  key: MilestoneKey;
  label: string;
  description: string;
  icon: string;
  creditReward: number;
}

export const MILESTONES: readonly MilestoneDefinition[] = [
  { key: 'first_audit', label: 'First Audit', description: 'Run your first AI visibility audit', icon: '🔍', creditReward: 1 },
  { key: 'power_scanner_25', label: 'Power Scanner', description: 'Complete 25 audits', icon: '⚡', creditReward: 3 },
  { key: 'century_club_100', label: 'Century Club', description: 'Complete 100 audits', icon: '🏆', creditReward: 5 },
  { key: 'score_improver_10', label: 'Score Improver', description: 'Improve a site score by 10+ points', icon: '📈', creditReward: 2 },
  { key: 'citation_hunter_10', label: 'Citation Hunter', description: 'Run 10 citation tests', icon: '📝', creditReward: 2 },
  { key: 'competitor_watcher_3', label: 'Competitor Watcher', description: 'Track 3 competitors', icon: '🥊', creditReward: 2 },
  { key: 'streak_7_days', label: '7-Day Streak', description: 'Use the platform 7 consecutive days', icon: '🔥', creditReward: 3 },
  { key: 'referral_star_3', label: 'Referral Star', description: 'Successfully refer 3 users', icon: '⭐', creditReward: 5 },
];

/* ── Private exposure scan packaging ────────────────────────────────────── */
export interface PrivateExposureTierPackaging {
  available: boolean;
  label: string;
  maxTargetsPerScan: number;
  description: string;
}

export const PRIVATE_EXPOSURE_SCAN_PACKAGING: Readonly<Record<CanonicalTier, PrivateExposureTierPackaging>> = {
  observer: { available: false, label: 'Not available', maxTargetsPerScan: 0, description: 'Upgrade to Starter or Alignment to access Private Exposure Scans.' },
  starter: { available: false, label: 'Not available', maxTargetsPerScan: 0, description: 'Upgrade to Alignment to access Private Exposure Scans.' },
  alignment: { available: true, label: 'Standard', maxTargetsPerScan: 3, description: 'Run private exposure scans on up to 3 targets per request.' },
  signal: { available: true, label: 'Advanced', maxTargetsPerScan: 10, description: 'Full private exposure scanning with up to 10 targets per request.' },
  scorefix: { available: true, label: 'Premium', maxTargetsPerScan: 20, description: 'Unlimited private exposure scanning logic.' },
  agency: { available: true, label: 'Agency', maxTargetsPerScan: 50, description: 'Full private exposure scanning for agency clients.' },
};

/* ========================= AI Platform scores ========================= */

export interface AIPlatformScores {
  chatgpt: number;
  perplexity: number;
  google_ai: number;
  claude: number;
}

export function validateAIPlatformScores(scores: AIPlatformScores): boolean {
  return Object.values(scores).every(
    (score) => typeof score === 'number' && score >= 0 && score <= 100
  );
}

/* ========================= Recommendations ========================= */

export type RecommendationPriority = 'high' | 'medium' | 'low';
export type RecommendationDifficulty = 'easy' | 'medium' | 'hard';

/**
 * Remediation confidence tier — answers the reviewer critique that "autonomous
 * remediation is high-risk … generating PR-ready fixes without confidence
 * scoring, rollback, and approval workflows can create customer liability."
 *
 *   'suggestion'      — model-generated hint with no evidence anchor or with
 *                       only a weak heuristic match. UI must label as advisory
 *                       and never present a one-click apply / open-PR flow.
 *   'draft_patch'     — evidence-anchored (≥1 valid evidence_id) AND survived
 *                       the BRAG validation gate (brag_id present). Safe to
 *                       surface as a draft change set; requires explicit human
 *                       review before merge.
 *   'verified_patch'  — draft_patch criteria + the optional `verified_*`
 *                       guards below are satisfied (a deterministic post-fix
 *                       rescan or explicit human/automation approval was
 *                       recorded). Only this tier may auto-open a PR.
 *
 * The tier is COMPUTED deterministically from the other Recommendation fields
 * via `computeRemediationTier()` (see server/src/services/remediationConfidence.ts).
 * It is never freely assigned by an LLM.
 */
export type RemediationTier = 'suggestion' | 'draft_patch' | 'verified_patch';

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
  resources?: string[];
  /** BRAG: IDs of scraped evidence fields that justify this recommendation */
  evidence_ids?: string[];
  /** BRAG validation gate ID , only present if this recommendation passed the gate */
  brag_id?: string;
  /** Consequence framing: what happens if user ignores this (survival language) */
  consequenceStatement?: string;
  /** Estimated % visibility loss if not fixed (e.g. "18-32%") */
  estimatedVisibilityLoss?: string;
  /** Scorefix category for auto-PR routing */
  scorefix_category?: string;
  /**
   * Exact content the user should add to their page to fix this issue.
   * May be a sentence, paragraph, schema block, or HTML snippet.
   * When present, this is displayed verbatim as a copy-pasteable fix.
   */
  suggested_content?: string;
  /**
   * Deterministic confidence tier — see RemediationTier. Computed by
   * computeRemediationTier(); never set freely by an LLM. Renderers MUST
   * gate one-click / open-PR affordances on `verified_patch` only.
   */
  remediation_tier?: RemediationTier;
  /** Numeric 0..1 the tier was derived from (for audit + diffability). */
  remediation_confidence?: number;
  /** Set true once a deterministic post-fix rescan has confirmed the fix. */
  verified_by_rescan?: boolean;
  /** Set true once a human (or trusted automation) has approved auto-apply. */
  verified_by_approval?: boolean;
  /** Evidence verification status for BRAG trail display */
  verification_status?: 'verified' | 'partial' | 'unverified';
  /** Number of evidence refs that have been verified */
  verified_evidence_count?: number;
  /** Total evidence refs linked to this recommendation */
  total_evidence_refs?: number;
  /** Estimated numeric point gain from this fix (0–100 scale, for roadmap display) */
  estimated_score_improvement?: number;
}

/* ========================= Content & structural analysis ========================= */

export interface ReviewSentimentDetail {
  excerpt: string;
  sentiment: 'positive' | 'neutral' | 'negative';
}

export interface ReviewSentimentResult {
  /** 0–100 where 50 is neutral */
  score: number;
  overall?: 'positive' | 'neutral' | 'negative';
  details: ReviewSentimentDetail[];
}

export interface ContentAnalysis {
  word_count: number;
  headings: {
    h1: number;
    h2: number;
    h3: number;
  };
  has_proper_h1: boolean;
  has_meta_description?: boolean;
  faq_count: number;
  review_sentiment?: ReviewSentimentResult;
  readability_score?: number;
  /**
   * Keyword density map populated by AI pipeline output.
   * Keys are keyword strings; values are 0–1 density ratios.
   * Validated at ingestion before storage; do not trust raw AI output without check.
   */
  keyword_density?: Record<string, number>;
}

export type JavaScriptSiteClassification =
  | 'static_indexable'
  | 'hybrid_rendered'
  | 'csr_dependent_spa'
  | 'crawler_invisible_mode';

export interface JavaScriptDetectionReport {
  html_presence_scan: {
    html_content_ratio: number;
    has_primary_content_in_html: boolean;
    server_rendered_entities: string[];
  };
  js_dependency_detection: {
    js_dependency_score: number;
    framework_signatures: string[];
    shell_dom_detected: boolean;
  };
  hydration_completion_detection: {
    hydration_delta: number;
    critical_content_loaded_late: boolean;
    blocked_by_execution_time: boolean;
  };
  crawl_simulation_js: {
    visible_after_500ms: string[];
    visible_after_1500ms: string[];
    lost_content_percentage: number;
    crawl_fallback_triggered: boolean;
  };
  render_blocking_detection: {
    render_blocking_score: number;
    critical_path_js: boolean;
    first_contentful_text_delay_ms: number;
  };
  classification: JavaScriptSiteClassification;
  js_risk_score: number;
}

export interface SchemaMarkup {
  json_ld_count: number;
  has_organization_schema: boolean;
  has_faq_schema: boolean;
  schema_types: string[];
  validation_errors?: string[];
  schema_score?: {
    total: number;
    validity: { score: number; max: number; details: string[] };
    typeCoverage: { score: number; max: number; details: string[] };
    propertyCompleteness: { score: number; max: number; details: string[] };
    entityGraph: { score: number; max: number; details: string[] };
    contentAlignment: { score: number; max: number; details: string[] };
    advancedVocabulary: { score: number; max: number; details: string[] };
    relationshipDepth: { score: number; max: number; details: string[] };
    bestPractices: { score: number; max: number; details: string[] };
    evidenceSummary: string[];
    declaredIds: string[];
    crossReferences: string[];
    issues: string[];
  };
}

export interface CitationStrength {
  domain: string;
  strength: 'high' | 'medium' | 'low' | 'unknown';
  notes?: string;
}

export interface DomainIntelligence {
  domain: string;
  page_title: string;
  page_description: string;
  canonical_url: string;
  language: string;
  robots: string;
  primary_topics: string[];
  citation_domains?: string[];
  citation_strength?: CitationStrength[];
  /** 0–100; higher = clearer About/brand description for AI extractability */
  entity_clarity_score?: number;
  entity_clarity_excerpt?: string;
  open_graph?: {
    title?: string;
    description?: string;
    image?: string;
  };
}

export interface TechnicalSignals {
  response_time_ms: number;
  status_code: number;
  content_length: number;
  image_count: number;
  link_count: number;
  https_enabled: boolean;
  has_canonical?: boolean;
  has_robots_txt?: boolean;
  mobile_friendly?: boolean;
  has_viewport_meta?: boolean;
}

/* ========================= Crypto intelligence ========================= */

export interface CryptoAddressInfo {
  address: string;
  chain: 'ethereum' | 'bitcoin' | 'solana' | string;
  balance?: string;
  balanceUsd?: string;
  txCount?: number;
  isContract?: boolean;
  tokenName?: string;
  tokenSymbol?: string;
  tags?: string[];
  error?: string;
}

export interface CryptoIntelligence {
  has_crypto_signals: boolean;
  summary: string;
  detected_assets: string[];
  keywords: string[];
  wallet_addresses: string[];
  sentiment: 'positive' | 'neutral' | 'negative';
  risk_notes: string[];
  chain_networks?: string[];
  /** Live on-chain enrichment - only present when API keys are configured */
  onchain_data?: CryptoAddressInfo[];
  /** Whether live on-chain data was successfully fetched */
  onchain_enriched?: boolean;
  /** Feature is experimental - UI must show appropriate disclaimer */
  experimental?: true;
}

/* ========================= Audit grading & highlights ========================= */

export type AuditGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface CategoryGrade {
  grade: AuditGrade;
  label: string;
  /** 0–100 backing score */
  score: number;
  summary: string;
  strengths: string[];
  improvements: string[];
  /** Optional machine-readable category identifier */
  category?: string;
}

export interface ContentHighlight {
  area: 'heading' | 'meta' | 'schema' | 'content' | 'technical' | 'readability';
  /** Actual text from the page or a structural observation */
  found: string;
  status: 'good' | 'warning' | 'critical' | 'missing';
  /** Brief explanation of why this matters for AI visibility */
  note: string;
  /** BRAG: ID of the specific scraped evidence field this is drawn from */
  source_id?: string;
}

export interface AuditVersion {
  /** Monotonically increasing audit version for this URL */
  version: number;
  /** ISO timestamp */
  timestamp: string;
  /** Unique audit ID (request_id) */
  audit_id: string;
  /** Pipeline models used */
  models: string[];
}

/* ========================= Keyword intelligence ========================= */

export interface KeywordIntelligence {
  keyword: string;
  intent: 'informational' | 'commercial' | 'navigational' | 'transactional';
  volume_tier: 'low' | 'medium' | 'high' | 'very_high';
  competition: 'low' | 'medium' | 'high';
  /** 0–100 opportunity score */
  opportunity: number;
  trend: 'rising' | 'stable' | 'declining';
}

/* ========================= Triple-check AI pipeline ========================= */

export interface TripleCheckSummary {
  ai1_score: number;
  /** Negative value = score was reduced by peer critique */
  ai2_adjustment: number;
  ai3_validated: boolean;
  confidence: 'high' | 'medium' | 'low';
  /** Peer-review critique text from AI-2 */
  ai2_critique?: string;
  /** Final verdict text from AI-3 validator */
  ai3_verdict?: string;
  /** Final blended score after peer adjustment */
  final_score?: number;
}

export type AVSPillarKey = 'crawlability' | 'comprehension' | 'authority' | 'freshness';

export interface AVSPillarScore {
  key: AVSPillarKey;
  label: string;
  weightPercent: number;
  maxPoints: number;
  score: number;
  normalizedScore: number;
  signalCount: number;
  evidenceIds: string[];
  summary: string;
  confidence: number;
}

export interface AVSReason {
  pillar: AVSPillarKey;
  issue: string;
  impact: number;
  evidenceIds: string[];
  rationale: string;
}

export interface AVSConfidenceSummary {
  score: number;
  label: 'high' | 'medium' | 'low';
  components: {
    dataCompleteness: number;
    crawlDepth: number;
    evidenceAgreement: number;
  };
  basis: string;
}

export interface AVSScoreSummary {
  name: 'AI Visibility Score';
  methodology: string;
  pillars: Record<AVSPillarKey, AVSPillarScore>;
  reasons: AVSReason[];
  confidence: AVSConfidenceSummary;
}

/* ========================= Core analysis response ========================= */

export interface RecommendationEvidenceSummary {
  evidence_coverage_percent: number;
  evidence_ref_integrity_percent: number;
}

export interface GeoSignalProfile {
  source_verified: boolean;
  signal_consistent: boolean;
  fact_unique: boolean;
  relationship_anchored: boolean;
  information_gain: string;
}

export interface ContradictionReport {
  status: string;
  blocker_count: number;
}

export interface RagPipelineSourceCandidate {
  url: string;
  title: string;
  rank: number;
  pre_decision: string;
  pre_trust_score: number;
  final_decision: string;
  trust_score: number;
  reason_flags: string[];
  lighthouse_eligible: boolean;
  format_used?: string;
}

export interface RagPipelineTrustScoreComponent {
  search?: number;
  content?: number;
  structure?: number;
  risk?: number;
  [key: string]: number | undefined;
}

export interface RagPipelineTrustItem {
  url: string;
  trust_score: number;
  decision: 'accept' | 'partial' | 'reject';
  reason_flags: string[];
  components?: RagPipelineTrustScoreComponent;
}

export interface RagPipelinePayload {
  scan_id?: string;
  execution_class?: 'full' | 'partial' | 'no_results';
  source_candidates?: RagPipelineSourceCandidate[];
  discarded_sources?: Array<Record<string, unknown>>;
  trust_sources?: {
    items: RagPipelineTrustItem[];
    summary: {
      accepted: number;
      partial: number;
      rejected: number;
    };
  };
  graph_summary?: Record<string, unknown>;
  entity_scores?: Array<Record<string, unknown>>;
}

export type CitationStateBand = 'citable' | 'emerging' | 'uncited';

export interface StrategicOperatingStage {
  stage: 'detect' | 'resolve' | 'act' | 'verify' | 'monitor';
  status: 'healthy' | 'watch' | 'critical';
  rationale: string;
  corrective_action?: string;
}

export interface StrategicActionPath {
  title: string;
  priority: RecommendationPriority;
  category: string;
  expected_citation_lift: string;
  implementation: string;
}

export interface StrategicBreakdown {
  category: 'ai_citation_intelligence';
  positioning: {
    core_question: string;
    value_proposition: string;
  };
  master_system?: {
    version: string;
    tagline: string;
    score_weights: {
      schema_structured_data: number;
      entity_heading_signals: number;
      authority_eeat: number;
      meta_tags_open_graph: number;
      content_depth: number;
      crawlability_bot_access: number;
      renderability_page_speed: number;
      citation_signal_quality: number;
      indexability_link_graph: number;
      security_trust_signals: number;
    };
    source_policy: {
      minimum_sources_required: number;
      active_sources: number;
      requirement_met: boolean;
    };
    output_modes: Array<{
      key: 'instant_audit' | 'continuous_monitoring' | 'content_optimizer';
      enabled: boolean;
    }>;
    module_scores: Array<{
      key:
      | 'schema_structured_data'
      | 'entity_heading_signals'
      | 'authority_eeat'
      | 'meta_tags_open_graph'
      | 'content_depth'
      | 'crawlability_bot_access'
      | 'renderability_page_speed'
      | 'citation_signal_quality'
      | 'indexability_link_graph'
      | 'security_trust_signals';
      label: string;
      weight: number;
      score: number;
      status: 'healthy' | 'watch' | 'critical';
      explanation: string;
    }>;
  };
  citation_state: {
    overall: CitationStateBand;
    average_engine_score: number;
    engine_states: Record<keyof AIPlatformScores, CitationStateBand>;
    uncited_engines: Array<keyof AIPlatformScores>;
  };
  api_signal_coverage: {
    cloudflare_bot_signals: boolean;
    knowledge_graph_signals: boolean;
    query_demand_signals: boolean;
    serp_answer_signals: boolean;
    technical_health_signals: boolean;
    active_count?: number;
    minimum_required?: number;
    requirement_met?: boolean;
  };
  operating_model: StrategicOperatingStage[];
  corrective_action_paths: StrategicActionPath[];
  generated_at: string;
}

/**
 * Law 1 (No Audit Without Evidence) + Law 2 (Synthetic Must Never Masquerade
 * As Production). The components every forensic audit must produce. If any is
 * missing the audit is NON_FORENSIC and must not be silently treated as real.
 */
export const REQUIRED_FORENSIC_COMPONENTS = [
  'audit_id',
  'evidence_bundle',
  'raw_capture',
  'model_output',
  'brag_chain',
  'hash',
] as const;
export type ForensicComponent = (typeof REQUIRED_FORENSIC_COMPONENTS)[number];

export type ForensicStatus = 'FORENSIC' | 'NON_FORENSIC';
/** PRODUCTION = real captured audit. SYNTHETIC = fallback/mock/simulated. */
export type EvidenceProvenanceTag = 'PRODUCTION' | 'SYNTHETIC';

/**
 * Canonical, verbatim labels that MUST accompany any synthetic result in every
 * surface (UI, API, exports, PDFs). Do not paraphrase — these strings are the
 * contract that prevents synthetic output from masquerading as production.
 */
export const SYNTHETIC_LABELS = [
  'SYNTHETIC',
  'NOT SUITABLE FOR SCORING',
  'NOT INCLUDED IN LEDGER',
] as const;

/**
 * Provenance + forensic-status stamp attached to every audit result.
 * `suitable_for_scoring` and `included_in_ledger` are false whenever the result
 * is synthetic or non-forensic — downstream scoring/ledger writes MUST honor them.
 */
export interface AuditProvenance {
  provenance: EvidenceProvenanceTag;
  forensic_status: ForensicStatus;
  /** Components from REQUIRED_FORENSIC_COMPONENTS that were absent (drives NON_FORENSIC). */
  missing_components: ForensicComponent[];
  /** Human-readable reason a result is synthetic (e.g. "all AI providers failed; deterministic fallback"). */
  synthetic_reason: string | null;
  suitable_for_scoring: boolean;
  included_in_ledger: boolean;
  /** Verbatim labels to render wherever the result appears (empty for clean production results). */
  labels: string[];
}

export interface AnalysisResponse {
  visibility_score: number;
  /** Law 1/2 provenance + forensic-status stamp. Absent only on legacy cached payloads. */
  provenance?: AuditProvenance;
  /** Top-level score derivation source for UI transparency across preview/cache/live paths. */
  score_source?:
  | 'preview'
  | 'cache_hit'
  | 'evidence'
  | 'ai_fallback'
  | 'deterministic'
  | 'deterministic_fallback'
  | 'hard_guard_zero';
  avs?: AVSScoreSummary;

  /**
   * Legacy/UI aliases - retained for backwards compatibility with older
   * components. Prefer visibility_score and typed fields above in new code.
   */
  overallScore?: number;
  verdict?: string;
  categories?: unknown[];
  criticalFixes?: unknown[];
  quickWins?: unknown[];
  metadata?: Record<string, unknown>;

  ai_platform_scores: AIPlatformScores;
  /**
   * Provenance of ai_platform_scores:
   *  - 'measured': real per-engine citation test results (live LLM probes)
   *  - 'partial': measured for some engines, estimated for the rest
   *  - 'estimated': readiness model derived from on-page evidence; NO live probes ran
   *  - 'real': Signal+ tier real platform tests (Claude web_fetch, Perplexity Sonar, etc)
   * Emitted by auditWorker (loadMeasuredPlatformScores). Absent on legacy payloads.
   */
  ai_platform_basis?: 'measured' | 'partial' | 'estimated' | 'real';
  /**
   * Real platform test results (Signal+ tier only).
   * Contains actual citation verification via Claude web_fetch, Perplexity Sonar, etc.
   * Populated asynchronously after initial audit completes.
   */
  ai_platform_scores_real?: AIPlatformScores;
  /**
   * Live AI answer check for this audit (multi-model probe). Attached after the
   * audit is saved, so it can be absent on the first response and present on
   * reload. Rates are 0-100 percentages of judged model answers.
   */
  /** Background live probe state: running until it saves, then ready/unavailable/failed. */
  citation_measurement_status?: 'running' | 'ready' | 'unavailable' | 'failed' | 'not_run';
  /**
   * Every evidence item collected for this audit (bounded copies of the
   * scraped values), so findings can show their proof, e.g. the actual H1s.
   */
  evidence_records?: Array<{
    evidence_id: string;
    key: string;
    label: string;
    category: string;
    status: string;
    value: unknown;
    notes: string[];
    selector?: string;
    source?: string;
  }>;
  citation_measurement?: {
    measured_at: string;
    method: 'multi_model' | 'single_model';
    citation_test_id: string;
    queries_tested: number;
    answers_judged: number;
    answers_mentioning: number;
    mention_rate_pct: number;
    citation_rate_pct: number | null;
    models_attempted: number | null;
    models_responded: number | null;
    per_model_mention_rate_pct: Record<string, number>;
    basis: 'measured' | 'partial' | 'insufficient_quorum';
    /** True when reused from an earlier probe of the same URL (probes are rate-limited per URL). */
    reused?: boolean;
  };
  /**
   * Heuristic prediction scores (always populated).
   * Based on page structure analysis, not live platform testing.
   * Compared against real scores to validate prediction accuracy.
   */
  ai_platform_scores_predicted?: AIPlatformScores;
  recommendations: Recommendation[];

  schema_markup: SchemaMarkup;
  content_analysis: ContentAnalysis;

  summary: string;
  key_takeaways: string[];
  topical_keywords: string[];
  keyword_intelligence?: KeywordIntelligence[];
  brand_entities: string[];

  domain_intelligence: DomainIntelligence;
  technical_signals: TechnicalSignals;
  crypto_intelligence: CryptoIntelligence;

  url: string;
  analyzed_at: string;

  category_grades?: CategoryGrade[];
  content_highlights?: ContentHighlight[];
  audit_version?: AuditVersion;

  processing_time_ms?: number;
  cached?: boolean;
  cache_age_seconds?: number | null;
  analysis_version?: string;
  triple_check_summary?: TripleCheckSummary;
  /** Set when AI provider timed out and result is scrape-only (score will be 0) */
  scrape_warning?: string;
  /** Set when the page returned very little server-rendered content (JS SPA detected) */
  thin_content_warning?: string;
  request_id?: string;
  timeline_scan_id?: string;
  rag_pipeline?: RagPipelinePayload;
  /** Structured executive summary (intro, findings, priority order, closing) generated alongside the analysis. */
  text_summary?: TextSummary;
  /** Per-model methodology benchmark scores; `used_in_pipeline` flags models that actually scored this audit. */
  ai_model_scores?: Array<{
    model_id?: string;
    model_label: string;
    score: number;
    tier_scope?: string;
    used_in_pipeline?: boolean;
  }>;
  /**
   * Cross-scan registry learning surfaced from prior scans of this domain.
   * Additive context only , never folded into the deterministic score (no drift).
   */
  learned_priors?: {
    domain: string;
    prior_scans: number;
    authorities: Array<{
      sourceDomain: string;
      url: string;
      avgAlignment: number;
      totalCitations: number;
      totalMentions: number;
      observedInScans: number;
    }>;
    fix_patterns: Array<{
      issueSignature: string;
      bestPatchType: string | null;
      successRate: number;
      attempts: number;
    }>;
    digest: string;
  };

  /** Evidence-driven fix plan generated by SSFR pipeline */
  evidence_fix_plan?: { issues: EvidenceDrivenFixIssue[]; mode?: string; issue_count?: number };
  /** Competitor hint from analysis */
  competitor_hint?: { match_reasons: string[] };
  /** Audit ID for linking to stored audits */
  audit_id?: string;
  /** AI recommendation evidence summary */
  recommendation_evidence_summary?: RecommendationEvidenceSummary;
  /** Execution and truth-boundary metadata for evidence-backed vs model-interpreted output */
  analysis_integrity?: {
    mode?: 'live' | 'scrape-only' | 'deterministic-fallback' | 'upload';
    execution_class?: string;
    evidence_items?: number;
    model_count?: number;
    triple_check_enabled?: boolean;
    recommendation_evidence_coverage_percent?: number;
    recommendation_evidence_integrity_percent?: number;
    reflection_applied?: boolean;
    reflection_source?: 'evidence-bounds' | 'deterministic-fallback' | 'upload-evidence';
    normalized_target_url?: string;
    fallback_mode?: string;
    warnings?: string[];
    evidence_policy?: {
      deterministic_core: boolean;
      opinion_sections_labeled: boolean;
      evidence_backed_label: 'EVIDENCE_BACKED';
      opinion_only_label: 'AI_OPINION_ONLY';
      anti_drift_mode: 'evidence-bounded' | 'deterministic-fallback' | 'upload-evidence';
    };
  };
  /** Geo-adaptive signal profile */
  geo_signal_profile?: GeoSignalProfile;
  /** 0-100: saturation of entity presence across content density + mention coverage */
  entity_saturation_score?: number;
  /** 0-100: repetition risk where higher means more repetitive narrative patterns */
  narrative_repetition_score?: number;
  /** 0-100: how often entity identity survives summarization across answer engines */
  citation_elasticity_score?: number;
  /** Contradiction report from multi-model analysis */
  contradiction_report?: ContradictionReport;
  /** Threat intelligence from security scan */
  threat_intel?: UrlRiskAssessment;
  /** SEO diagnostics computed from scrape data */
  seo_diagnostics?: SeoDiagnostics;
  /** Strict rubric scoring system with gates and fixpacks */
  strict_rubric?: StrictRubricSystem;
  /** BRAG: scrape method pipeline info and badge */
  scrape_info?: BragScrapeInfo;
  /** BRAG validation gate result , cite ledger + validated findings */
  brag_validation?: BragValidationResult;
  /**
   * Pre-audit screenshot of the target URL (Signal+ tier only, 1 per audit).
   * Captured before scoring begins so users see the page state that was audited.
   * Stored in S3 with 30-day expiry via screenshotArtifactStore.
   */
  screenshot_url?: string;
  /** Pipeline execution state , ordered stages and score derivation source */
  pipeline_state?: PipelineState;
  /** User-supplied findability goal strings */
  findability_goals?: string[];
  /** Goal alignment result comparing content against findability goals */
  goal_alignment?: {
    coverage: number;
    matched_goals: string[];
    missing_goals: string[];
    score_adjustment: number;
  };
  /**
   * Answer presence pipeline result , evidence that the entity appears (or is
   * absent) in AI-generated answers and search results.
   * Steps 1-7 from the extraction → query → test → ledger → gap spec.
   */
  answer_presence?: AnswerPresenceResult;
  /**
   * Execution state for answer_presence background task:
   * - 'pending': task is running in background (may poll for completion)
   * - 'ready': task completed, answer_presence field is populated
   * - 'failed': task failed, check warnings in analysis_integrity
   */
  answer_presence_status?: 'pending' | 'ready' | 'failed' | 'unavailable' | 'skipped';
  /** Persisted publication state for the audit and its citation evidence. */
  audit_lifecycle?: {
    status: 'pending' | 'ready' | 'failed' | 'unavailable';
    degraded: boolean;
    citation_basis:
    | 'live_ai_probe'
    | 'openrouter_probe'
    | 'web_search_corroboration'
    | 'estimated'
    | 'unavailable';
    missing_stages: string[];
  };
  /** Deterministic JavaScript visibility audit: HTML presence, dependency, hydration, and crawl loss. */
  javascript_detection?: JavaScriptDetectionReport;
  /**
   * SPA (JavaScript-rendered) content visibility instrumentation.
   * Invisible measurement layer that tracks synthesis inclusion for dynamic content.
   * Evidence-backed assessment of whether JS-rendered content aligns with citation behavior.
   * Populated only if page is detected as SPA-heavy.
   */
  spa_visibility_report?: Record<string, unknown>;
  /**
   * Probabilistic claim resolution result.
   * Aggregates atomic claims from all signal layers (AI models, SERP, scrape),
   * resolves conflicts via softmax rather than collapsing on contradiction,
   * and produces a composite score that degrades gracefully under disagreement.
   */
  claim_resolution?: ClaimResolutionResult;
  /** Pipeline-generated strategic operating model and action map */
  strategic_breakdown?: StrategicBreakdown;
  /**
   * Citation divergence signal , measures the gap between on-page technical
   * score and actual off-page citation behavior.
   *
   * A high positive delta means the brand is being cited (off-page authority,
   * press, community) despite weak on-page structure. This is the "Peec.ai
   * effect" where external footprint overrides homepage deficiencies.
   *
   * Populated as a side-effect of the answer_presence pipeline run.
   */
  citation_divergence?: CitationDivergenceSignal;
  /** NIST AI RMF Trustworthiness Profile (tier >= alignment only) */
  nist_rmf_profile?: NistRmfProfile;
  /**
   * CorrelationConsensus , Bayesian entity match confidence and pre-sanitization
   * evidence trail. Shows what raw entity aliases/associations were found before
   * resolving to the canonical entity, with BF score confirming the match.
   */
  entity_correlation?: CorrelationConsensusResult;
  /**
   * Content Forensics , deterministic deep-read of the actual scraped copy:
   * depth, readability, meta-description promise vs body delivery, duplicated
   * sentences, term stuffing, and title/H1/og:title consistency. Every record
   * is replayable (input SHA-256 + fixed thresholds + replay steps) and
   * persists with the audit, so it is pullable through the audit fetch and
   * JSON export paths.
   */
  content_forensics?: ContentForensicsReport;
  /**
   * Entity profile: <= 200 words on what the site is and how AI is likely to
   * perceive it, written only from collected pages (homepage meta, JSON-LD,
   * About page, privacy/terms/imprint). Each source carries an evidence ID.
   */
  entity_profile?: SiteEntityProfile | null;
  entity_profile_status?: 'ready' | 'unavailable';
  /**
   * Score composition metadata — present when citation presence data was available
   * at audit time and blended into visibility_score.
   *
   * When blend_applied=true:
   *   visibility_score = blended (on-page + off-page weighted)
   *   technical_readiness_score = on-page-only score (7-category technical foundation)
   *
   * When blend_applied=false (insufficient citation data):
   *   visibility_score = technical_readiness_score = on-page only
   */
  score_composition?: {
    blended_score: number;
    on_page_score: number;
    off_page_score: number | null;
    blend_applied: boolean;
    blend_weight_effective: number;
  };
  /**
   * On-page technical readiness score (7-category framework). Equal to visibility_score when no citation data.
   * As of avs-v3: computed from structural_score (page-only families, authority excluded).
   */
  technical_readiness_score?: number;
  /**
   * Page-only structural health (0-100).
   * Derived from rule families that measure page properties only:
   * crawlability, indexability, renderability, metadata, schema, entity, content, citation, trust.
   * The authority family (SERP/KG/ecosystem) is NOT included — that is authority_score.
   * Use this as the structural denominator for the citation gap.
   */
  structural_score?: number;
  /** Authority/ecosystem score (0-100): SERP presence, KG entity, backlinks, external citations. */
  authority_score?: number;
  /** Gap diagnostic: explains WHY citation coverage differs from structural health. */
  citation_gap?: CitationGap;
  /** Geekflare Lighthouse and performance data (populated when geekflare scan is included). */
  geekflare?: {
    lighthouse?: {
      performance?: number;
      seo?: number;
      accessibility?: number;
      best_practices?: number;
      first_contentful_paint_ms?: number;
      largest_contentful_paint_ms?: number;
      total_blocking_time_ms?: number;
      cumulative_layout_shift?: number;
      [key: string]: unknown;
    };
    loadtime?: {
      total_ms?: number;
      ttfb_ms?: number;
      dns_ms?: number;
      http_status?: number;
      [key: string]: unknown;
    };
    tls?: {
      valid?: boolean;
      days_remaining?: number;
      protocol?: string;
      issuer?: string;
      [key: string]: unknown;
    };
    broken_links?: {
      broken_count?: number;
      total_checked?: number;
      [key: string]: unknown;
    };
    mixed_content?: {
      has_mixed_content?: boolean;
      insecure_count?: number;
      secure_count?: number;
      insecure_urls?: string[];
      [key: string]: unknown;
    };
    backlinks?: {
      source?: string;
      referring_domains?: number;
      total_backlinks?: number;
      domain_rank?: number;
      follow_links?: number;
      nofollow_links?: number;
      sample_domains?: string[];
      is_estimate?: boolean;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  /** Proportion of queries where this entity was cited (0–1). */
  citation_rate?: number;
  /** Critical issues that block AI citation regardless of other scores. */
  hard_blockers?: string[];
  /** Writing audit results from structured content review pipeline. */
  writing_audit?: {
    verdict: 'keep' | 'refresh' | 'rebuild' | 'merge' | 'kill';
    content_type?: string;
    overall_score?: number;
    readability_level?: string;
    rubric_scores?: {
      content: number; facts: number; structure: number;
      seo: number; aeo: number; business: number;
    };
    seo_title?: string;
    seo_title_score?: number;
    hook?: string;
    hook_score?: number;
    de_ai_score?: number;
    information_gain_score?: number;
    citation_readiness_score?: number;
    entity_clarity?: {
      score: number;
      name?: string; what?: string; who?: string; why?: string;
    };
    fact_check_items?: Array<{ claim: string; status: string; note?: string }>;
    facts?: Array<{ claim: string; status: 'verified' | 'unverified' | 'disputed' | 'missing_source'; source?: string }>;
    freshness_findings?: string[];
    de_ai_findings?: string[];
    chunking_issues?: string[];
    rewrite?: {
      title?: string; intro?: string;
      body_sections?: Array<{ heading: string; content: string }>;
      diff?: Array<{ type: string; reason?: string; original?: string; revised?: string }>;
      no_emdash_passed?: boolean;
      rewritten_text?: string;
    };
    refresh_suggestions?: string[];
    merge_target?: string;
    kill_reason?: string;
  };
  /**
   * Provenance quality and relevance decay metrics, computed at the
   * citation_evaluation checkpoint from the latest completed citation test.
   * Absent when no citation test has run for this URL yet.
   */
  evidence_metrics?: {
    /** P = 0.35·coverage + 0.25·spanPrecision + 0.20·chainCompleteness + 0.20·sourceDiversity */
    provenanceScore: number;
    /** Fraction of claims with a traceable source URL */
    sourceCoverage: number;
    /** Average confidence of present/partial evidence items (0–1) */
    spanPrecision: number;
    /** Fraction of present items with both source URL and DOM selector */
    chainCompleteness: number;
    /** Diversity of independent source domains (0.2 = one source … 1.0 = 4+) */
    sourceDiversity: number;
    /** R(t) = R₀ · e^(-λt): current relevance after age-based exponential decay */
    relevanceScore: number;
    /** λ (per day): fitted from historical citation half-life or defaulted to ln(2)/45 */
    relevanceDecayRate: number;
    /** Days until relevance drops to 50% of its initial value */
    halfLifeDays: number;
    /** ISO timestamp of the last evidence validation */
    lastValidatedAt: string;
    // Threshold flags
    weaklyGrounded: boolean;    // provenanceScore < 0.7
    refreshFrequently: boolean; // halfLifeDays < 30
    citationGapRisk: boolean;   // sourceCoverage < 0.8
    hallucRisk: boolean;        // spanPrecision < 0.6
  };
  /**
   * Service degradation tracking: which external APIs/services were unavailable
   * during this audit and how the pipeline degraded. Omitted if all services available.
   * Used for transparency: audit quality is always reported to users.
   */
  degradation_state?: {
    overallLevel: 'full' | 'partial' | 'graceful' | 'none';
    hasHighImpactDegradation: boolean;
    isFallbackHeavy: boolean;
    qualityWarnings: string[];
    services: Array<{
      service: string;
      available: boolean;
      level: 'full' | 'partial' | 'graceful' | 'none';
      fallbackUsed?: string;
      impact: 'high' | 'medium' | 'low';
    }>;
  };
}

// ─── Content Forensics ───────────────────────────────────────────────────────

export type ForensicVerdict = 'clear' | 'caution' | 'flag';

export interface ForensicRecord {
  /** Stable human-readable record id, e.g. "echo-lines" */
  id: string;
  /** Display name, e.g. "Echo Lines" */
  name: string;
  verdict: ForensicVerdict;
  /** Named measurements a human can read without the code */
  measured: Record<string, number | string>;
  /** The fixed rule this record was judged against, in words */
  threshold: string;
  /** Plain-language explanation of the verdict */
  explanation: string;
  /** How to reproduce this exact finding by hand */
  replay: string;
  /** SHA-256 of the exact text slice this record analyzed */
  input_sha256: string;
  /** Short verbatim excerpts grounding the verdict */
  excerpts?: string[];
}

export interface ContentForensicsReport {
  version: string;
  url: string;
  /** SHA-256 of the full analyzed body text */
  body_sha256: string;
  records: ForensicRecord[];
  summary: { clear: number; caution: number; flag: number };
}

export function isValidAnalysisResponse(obj: unknown): obj is AnalysisResponse {
  if (!obj || typeof obj !== 'object') return false;
  const r = obj as unknown as Record<string, unknown>;
  return (
    typeof r.visibility_score === 'number' &&
    (r.avs === undefined || typeof r.avs === 'object') &&
    typeof r.url === 'string' &&
    typeof r.analyzed_at === 'string' &&
    Array.isArray(r.recommendations) &&
    !!r.ai_platform_scores &&
    typeof r.ai_platform_scores === 'object'
  );
}

export interface AnalysisSummary {
  id: string;
  url: string;
  visibility_score: number;
  analyzed_at: string;
  cached: boolean;
  user_id?: string;
}

/* ========================= User / auth types ========================= */

export interface AuthUser {
  id: string;
  email: string;
  tier: CanonicalTier;
}

export interface UserProfile extends AuthUser {
  full_name?: string;
  created_at?: string;
  updated_at?: string;
  avatar_url?: string;
  company?: string;
  website?: string;
}

export interface UserProfileUi extends UserProfile {
  subscription_tier: UiTier;
  tier_limits: TierLimits;
  display_name: string;
}

export function toUserProfileUi(user: UserProfile): UserProfileUi {
  const emailPrefix = user.email.includes('@') ? user.email.split('@')[0] : user.email;
  return {
    ...user,
    subscription_tier: uiTierFromCanonical(user.tier),
    tier_limits: getTierLimitsForUser(user.tier),
    display_name: user.full_name?.trim() || emailPrefix,
  };
}

/**
 * Type guard for AuthUser.
 * Accepts canonical and legacy tier strings only.
 * Rejects 'enterprise', 'pro', and any other unmapped strings explicitly
 * rather than silently falling through to 'observer'.
 */
export function isAuthUser(obj: unknown): obj is AuthUser {
  if (!obj || typeof obj !== 'object') return false;
  const u = obj as Record<string, unknown>;
  return (
    typeof u.id === 'string' &&
    typeof u.email === 'string' &&
    typeof u.tier === 'string' &&
    VALID_TIER_STRINGS.has(u.tier)
  );
}

/* ========================= Subscription / billing ========================= */

export interface Subscription {
  id: string;
  user_id: string;
  tier: CanonicalTier;
  status: 'active' | 'canceled' | 'past_due' | 'trialing';
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  stripe_subscription_id?: string;
  crypto_payment_address?: string;
}

/* ========================= Usage tracking ========================= */

export interface UsageStats {
  user_id: string;
  period_start: string;
  period_end: string;
  analyses_count: number;
  api_calls_count: number;
  storage_mb: number;
}

/**
 * Returns true when the user has consumed all scans for the current period.
 * Uses >= so the limit blocks on the NEXT attempt after reaching the ceiling.
 * If scansPerMonth is -1 (unlimited), always returns false.
 */
export function hasExceededLimits(usage: UsageStats, tier: CanonicalTier): boolean {
  const limits = TIER_LIMITS[tier];
  if (limits.scansPerMonth === -1) return false;
  return usage.analyses_count >= limits.scansPerMonth;
}

/* ========================= API response envelope ========================= */

export interface ApiSuccessResponse<T = unknown> {
  success: true;
  data: T;
  message?: string;
}

export interface ApiErrorResponse {
  success: false;
  error: string;
  code?: string;
  details?: string;
  statusCode?: number;
}

export type ApiResponse<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;

export function isApiSuccess<T>(response: ApiResponse<T>): response is ApiSuccessResponse<T> {
  return response.success === true;
}

export function isApiError(response: ApiResponse): response is ApiErrorResponse {
  return response.success === false;
}

/* ========================= Pagination ========================= */

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
    has_next: boolean;
    has_prev: boolean;
  };
}

export interface PaginationParams {
  page?: number;
  page_size?: number;
  sort_by?: string;
  sort_order?: 'asc' | 'desc';
}

/* ========================= Web search types ========================= */

export interface WebSearchResultEntry {
  title: string;
  url: string;
  description: string;
  position: number;
}

export interface WebSearchPresenceResult {
  found: boolean;
  position: number;
  results_checked: number;
  matching_results: WebSearchResultEntry[];
  competitor_urls_found: string[];
  top_results: WebSearchResultEntry[];
  source: 'ddg_web' | 'bing_web' | 'ddg_instant' | 'brave_web' | 'wikipedia_web' | 'yahoo_web' | 'openrouter_web' | 'web_search';
}

/* ========================= Competitor intelligence ========================= */

export interface CompetitorTracking {
  id: string;
  user_id: string;
  competitor_url: string;
  nickname: string;
  latest_audit_id?: string;
  latest_score?: number;
  created_at: string;
  updated_at: string;
}

export interface CompetitorInsightTopCompetitor {
  domain: string;
  cited_for: string[];
  strengths: string[];
  format: string;
  schema: string[];
}

export interface CompetitorInsightComparisonRow {
  label: string;
  you: boolean;
  competitor: boolean;
}

export interface CompetitorInsights {
  top_competitors: CompetitorInsightTopCompetitor[];
  gaps: {
    missing: string[];
    weak: string[];
  };
  recommended_actions: string[];
  comparison: CompetitorInsightComparisonRow[];
  ai_behavior: {
    summary: string;
    competitor_format: string;
    your_format: string;
    fix: string;
  };
}

export interface CompetitorFixPayload {
  definition_block: string;
  faq_section: Array<{
    question: string;
    answer: string;
  }>;
  schema: Record<string, unknown>;
}

export interface CompetitorComparison {
  your_url: string;
  your_score: number;
  your_analysis: AnalysisResponse;
  competitors: Array<{
    url: string;
    nickname: string;
    score: number;
    analysis: AnalysisResponse;
    /**
     * Score delta: your_score - competitor_score.
     * Negative = competitor is ahead. Positive = you are ahead.
     */
    gap: number;
  }>;
  category_comparison: Array<{
    category: string;
    your_score: number;
    /** Map of competitor nickname → score */
    competitor_scores: Record<string, number>;
  }>;
  opportunities: Array<{
    title: string;
    description: string;
    impact: string;
    /** Which competitors are doing this */
    competitor_doing_it: string[];
  }>;
  your_advantages: Array<{
    title: string;
    description: string;
    /** e.g. "+12 points ahead" */
    lead_amount: string;
  }>;
  competitor_insights: CompetitorInsights;
  feature_gate: {
    can_generate_fixes: boolean;
    required_tier_for_fixes: CanonicalTier;
    preview_limited: boolean;
  };
}

/* ========================= AI Citation tracking ========================= */

export type CitationAttribution = {
  outcome:
  | "cited"
  | "mentioned"
  | "omitted"
  | "misidentified"
  | "suppressed"
  | "unverified";

  evidenceLevel: "direct" | "grounded" | "inferred" | "none";

  targetDomainMatched: boolean;
  targetAliasMatched?: string;

  citationUrls?: string[];
  sourceDomains?: string[];

  rationale?: string;
  verificationState?: "pending" | "verified" | "rejected" | "not_applicable";
};

export interface AICitationResult {
  id: string;
  query: string;
  platform: 'chatgpt' | 'perplexity' | 'claude' | 'google_ai';
  mentioned: boolean;
  /** 1–10, or 0 if not mentioned */
  position: number;
  /** What the AI actually said */
  excerpt: string;
  screenshot_url?: string;
  competitors_mentioned: string[];
  citation_urls?: string[];
  created_at: string;
  model_used?: string;
  model_short?: string;
  model_role?: 'primary' | 'fallback';
  source_type?: 'openai_web_search' | 'perplexity_sonar' | 'gemini_grounded' | 'direct_model' | 'openrouter_proxy' | 'suppressed';
  /**
   * Whether this row is a real observation. `provider_error` and `suppressed`
   * rows carry `mentioned: false` but are NOT negative findings: a provider
   * outage or a suppressed query must never count as "not mentioned".
   * Absent means measured (rows written before this field existed).
   */
  measurement_status?: 'measured' | 'provider_error' | 'suppressed';
  embedding_consensus?: EmbeddingConsensusSignal;
  /**
   * ── Real citation attribution (Signal) ────────────────────────────────
   * Distinguishes a bare brand mention (visibility) from an actual citation
   * (attribution). A mention without attribution is visibility, not a citation.
   */
  attribution?: CitationAttribution;
  /** Canonical entity match metadata — set by server, never fabricated */
  entityMatch?: {
    canonicalEntityId: string | null;
    matchedAlias: string | null;
    matchRule: 'exact' | 'verified_alias' | 'ambiguous' | 'no_match';
    matchEvidenceIds: string[];
    matchConfidence: number;
  } | null;
}

export interface EmbeddingConsensusSignal {
  consensusScore: number; // 0..1 overall ECS-like score
  modelScores?: Record<string, number>; // per-model similarity to centroid (0..1)
  modelsUsed?: string[];
  semanticAlignment?: number; // mean similarity 0..1
  disagreementPenalty?: number; // 0..1 where higher means more disagreement
  [key: string]: any;
}

export interface CitationTest {
  id: string;
  user_id: string;
  url: string;
  queries: string[];
  status: 'pending' | 'running' | 'completed' | 'failed';
  results?: AICitationResult[];
  summary?: {
    total_queries: number;
    /** Percentage 0–100 */
    mention_rate: number;
    avg_position: number;
    /** Map of platform → mention count */
    platforms: Record<string, number>;
  };
  created_at: string;
  completed_at?: string;
}

export interface QueryGenerationRequest {
  url: string;
  industry?: string;
  topic_keywords?: string[];
  /** How many queries to generate */
  count?: number;
}

/* ========================= Blog Generation ========================= */

export interface BlogGenerationRequest {
  topic: string;
  url?: string;
  style?: 'technical' | 'casual' | 'professional' | 'narrative';
  length?: 'short' | 'medium' | 'long';
  includeSeo?: boolean;
  includeSchema?: boolean;
}

export interface BlogGenerationMetadata {
  wordCount: number;
  estimatedReadTime: number;
  seoKeywords: string[];
  schema?: Record<string, any>;
  humanizationScore?: number;
  humanizationFlags?: string[];
  humanizationChanges?: string[];
}

export interface BlogGenerationResponse {
  success: boolean;
  content?: {
    title: string;
    markdown: string;
    html: string;
    metadata: BlogGenerationMetadata;
    model: string;
  };
  error?: string;
}

/* ========================= Competitor Displacement ========================= */

export interface CompetitorDisplacementFinding {
  competitor_domain: string;
  slot_count: number;
  citation_percentage?: number;
  affected_queries?: string[];
  trend?: 'increasing' | 'stable' | 'decreasing';
}

export interface CompetitorDisplacementAnalysis {
  detected: boolean;
  finding_count: number;
  top_competitors: CompetitorDisplacementFinding[];
  measurement_period_days: number;
  threat_level?: 'low' | 'medium' | 'high';
}

/* ========================= Answer decomposition ========================= */

export type AnswerSourceType =
  | 'authoritative_reference'
  | 'how_to_guide'
  | 'faq_block'
  | 'definition'
  | 'comparison'
  | 'list_aggregation'
  | 'news_synthesis'
  | 'academic_citation';

/* ========================= Engine tier gating ========================= */

export interface EngineAccess {
  hasComparison: boolean;
  hasRepair: boolean;
}

/**
 * Determines which intelligence engines a given tier can access.
 * - Comparison: available for alignment+ tiers
 * - Repair: available for scorefix tier only
 */
export function getEnginesForTier(tier: CanonicalTier | 'scorefix'): EngineAccess {
  return {
    hasComparison: tier === 'alignment' || tier === 'signal' || tier === 'scorefix',
    hasRepair: tier === 'scorefix',
  };
}

/* ========================= Engine output types ========================= */

export interface EngineOutputBase {
  status: 'ok' | 'success' | 'failed';
  timeMs: number;
  errors?: string[];
}

export interface CitationReadinessOutput extends EngineOutputBase {
  data: {
    citation_readiness_score: number;
    quotability_index: number;
    citable_sections: CitableSection[];
    blockers_to_citation: string[];
    recommendations: string[];
  };
}

export interface TrustLayerOutput extends EngineOutputBase {
  data: {
    trust_score: number;
    signal_status: {
      https_enabled: boolean;
      domain_age_years: number;
      tls_certificate_trusted: boolean;
      contact_info_present: boolean;
      privacy_policy_accessible: boolean;
      [key: string]: unknown;
    };
    risk_flags?: string[];
    recommendations?: string[];
    [key: string]: unknown;
  };
}

/* ========================= CorrelationConsensus (Bayesian entity matching) ========================= */

export type BFStrength =
  | 'extreme'
  | 'very_strong'
  | 'strong'
  | 'moderate'
  | 'anecdotal'
  | 'inconclusive'
  | 'mismatch';

export type BFVerdict = 'verified' | 'suggestive' | 'inconclusive' | 'mismatch';

export interface CorrelationEvidenceItem {
  source_type: string;
  raw_value: string;
  matched: boolean;
  bf_contribution: number;
  rationale: string;
}

export interface PreSanitizationAssociation {
  raw_value: string;
  source: string;
  disposition: 'accepted_as_canonical' | 'accepted_as_alias' | 'rejected' | 'noise';
  rejection_reason?: string;
}

export interface PreSanitizationTrail {
  total_candidates_found: number;
  accepted_canonical: string;
  accepted_aliases: string[];
  rejected: string[];
  associations: PreSanitizationAssociation[];
  sanitization_summary: string;
}

export interface CorrelationConsensusResult {
  candidate_entity: string;
  bayes_factor: number;
  association_strength: number;
  weighted_consensus_score: number;
  bf_strength: BFStrength;
  verdict: BFVerdict;
  confidence: number;
  stop_searching: boolean;
  auto_verify: boolean;
  requires_manual_review: boolean;
  divergence_warning?: string;
  pre_sanitization_trail: PreSanitizationTrail;
  evidence: CorrelationEvidenceItem[];
  computed_at: string;
}

export interface EntityGraphOutput extends EngineOutputBase {
  data: {
    entity_clarity_score: number;
    primary_entity?: {
      canonical_name: string;
      aliases: string[];
      confidence: number;
      primary_location: string;
    };
    entity_mentions?: {
      count: number;
      consistency_ratio: number;
      variance_issues: string[];
    };
    organization_clarity?: {
      has_leadership: boolean;
      leadership_consistent: boolean;
      department_clarity: string;
    };
    /** CorrelationConsensus: Bayesian entity match confidence and pre-sanitization trail */
    correlation_consensus?: CorrelationConsensusResult;
    entities?: unknown[];
    recommendations?: string[];
    [key: string]: unknown;
  };
}

export interface IntelligenceAnalysisResponse {
  url: string;
  analyzed_at: string;
  tier: CanonicalTier | 'scorefix';
  processing_time_ms: number;
  is_cached: boolean;
  overall_ai_visibility_score: number;
  citation_readiness_score: number;
  trust_score: number;
  entity_clarity_score: number;
  citation_readiness: CitationReadinessOutput | null;
  trust_layer: TrustLayerOutput | null;
  entity_graph: EntityGraphOutput | null;
  [key: string]: unknown;
}

export type AnswerStructuralPattern =
  | 'numbered_list'
  | 'bullet_hierarchy'
  | 'qa_pair'
  | 'step_sequence'
  | 'comparison_table'
  | 'definition_block'
  | 'citation_cluster';

export type AnswerPositionBias = 'opening' | 'middle' | 'closing' | 'distributed';

export interface AnswerDecompositionSourceType {
  type: AnswerSourceType;
  confidence: number;
  indicators: string[];
  examplePatterns: string[];
}

export interface AnswerDecompositionStructuralPattern {
  pattern: AnswerStructuralPattern;
  frequency: number;
  positionBias: AnswerPositionBias;
  weight: number;
}

export interface AnswerDecompositionSemanticCluster {
  topic: string;
  entities: string[];
  relationships: string[];
  density: number;
  answerContribution: number;
}

export interface AnswerDecompositionCitationVector {
  contentType: string;
  probability: number;
  requiredSignals: string[];
  missingFromYourContent: string[];
}

export interface AnswerDecompositionShape {
  skeleton: string;
  entityDensity: number;
  factDensity: number;
  listRatio: number;
  averageSentenceComplexity: number;
  trustSignalPlacement: string[];
}

export interface AnswerDecomposition {
  sourceTypes: AnswerDecompositionSourceType[];
  structuralPatterns: AnswerDecompositionStructuralPattern[];
  semanticClusters: AnswerDecompositionSemanticCluster[];
  citationVectors: AnswerDecompositionCitationVector[];
  answerShape: AnswerDecompositionShape;
  reconstructionBlueprint: string;
}

export interface CompetitorGhost {
  competitors: Array<{
    name: string;
    domain?: string;
    overlapScore?: number;
    strengths?: string[];
    weaknesses?: string[];
  }>;
  summary?: string;
  generatedAt?: string;
  [key: string]: unknown;
}

export interface ModelPreferenceDiff {
  models: Array<{
    model: string;
    preferredSignals: string[];
    avoidedSignals?: string[];
    confidence?: number;
  }>;
  consensusSignals?: string[];
  divergenceSignals?: string[];
  [key: string]: unknown;
}

export interface VisibilitySimulation {
  baselineScore?: number;
  projectedScore?: number;
  delta?: number;
  appliedChanges?: string[];
  riskNotes?: string[];
  [key: string]: unknown;
}

export interface ModelAnalysis {
  model: string;
  strengths?: string[];
  weaknesses?: string[];
  confidence?: number;
  recommendations?: string[];
  [key: string]: unknown;
}

/* ── BRAG constants ─────────────────────────────────────────────────────── */
export const BRAG_ACRONYM = 'BRAG';
export const BRAG_EXPANSION = 'Based-Retrieval-Auditable-Grading';
export const BRAG_TRAIL_LABEL = 'BRAG Trail';

export const META_TAG_CHAR_REQUIREMENTS = {
  title: { min: 52, max: 58 },
  description: { min: 155, max: 160 },
} as const;

/* ── BRAG Validation Gate types ─────────────────────────────────────────── */

/** Source that produced the BRAG finding */
export type BragFindingSource = 'rule' | 'ai' | 'python';

/** A single validated BRAG finding , the atomic unit of truth. */
export interface BragFinding {
  /** Deterministic BRAG ID: BRAG-{source}-{sha256_12} */
  brag_id: string;
  /** Which system produced this finding */
  source: BragFindingSource;
  /** Rule ID if source=rule (e.g. "C02", "M01") */
  rule_id?: string;
  /** Human-readable title */
  title: string;
  /** Severity level */
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  /** Whether this is a hard blocker that caps the score */
  is_hard_blocker: boolean;
  /** Evidence key(s) this finding is grounded in */
  evidence_keys: string[];
  /** Evidence status values */
  evidence_statuses: string[];
  /** Truncated evidence value for audit trail */
  evidence_value?: string;
  /** Validation confidence 0.0-1.0 */
  confidence: number;
  /** Scoring family for grouping */
  family?: string;
  /** Remediation guidance */
  remediation?: string;
}

/** One link in the CITE LEDGER hash chain */
export interface CiteLedgerEntry {
  /** Position in the chain */
  sequence: number;
  /** BRAG ID of the finding this entry covers */
  brag_id: string;
  /** SHA-256 hash of the finding content */
  content_hash: string;
  /** Previous entry's chain hash (genesis = 64 zeroes) */
  previous_hash: string;
  /** SHA-256(previous_hash + content_hash) */
  chain_hash: string;
  /** ISO 8601 timestamp */
  timestamp: string;
}

/* ── Pipeline State ─────────────────────────────────────────────────────────── */

/** Sequential pipeline stages , each must complete before the next starts */
export type PipelineStageName =
  | 'scrape'          // Fetch + render page
  | 'evidence'        // Extract evidence ledger items
  | 'rules'           // Run 30-rule deterministic engine
  | 'ai_analysis'     // AI model(s) produce category grades + recommendations
  | 'brag_gate'       // BRAG validation gate , score derivation + cite ledger
  | 'finalize';       // Assemble response

export interface PipelineStageRecord {
  stage: PipelineStageName;
  status: 'pending' | 'completed' | 'failed' | 'skipped';
  started_at?: string;
  completed_at?: string;
  duration_ms?: number;
  /** Human-readable note on failure or skip reason */
  note?: string;
  /** Count of items produced (evidence items, findings, etc.) */
  item_count?: number;
}

/** Full pipeline state included in every analysis response */
export interface PipelineState {
  /** Ordered stages in execution sequence */
  stages: PipelineStageRecord[];
  /** Whether the pipeline completed all stages */
  completed: boolean;
  /** If score was derived purely from evidence (true) or fell back to AI (false) */
  score_source: 'evidence' | 'ai_fallback' | 'deterministic' | 'hard_guard_zero';
  /** Total pipeline wall-clock time in ms */
  total_ms: number;
}

/** Full result returned by the BRAG validation gate */
export interface BragValidationResult {
  /** Audit run this validation belongs to */
  audit_id: string;
  /** Target URL */
  url: string;
  /** When the gate ran */
  validated_at: string;
  /** Validated findings , only these surface to the user */
  findings: BragFinding[];
  /** Claims that failed validation , suppressed from user view */
  rejected_count: number;
  /** Cryptographic hash chain for tamper detection */
  cite_ledger: CiteLedgerEntry[];
  /** Score derived purely from validated findings: 100 − Σ deductions */
  derived_score: number;
  /** Number of validated findings */
  finding_count: number;
  /** Root hash of the cite ledger chain */
  root_hash: string;
  /** Gate implementation version */
  gate_version: string;
}

/* ── BRAG Scrape Method Pipeline ────────────────────────────────────────── */

/** Scrape method used to collect evidence for the audit */
export type ScrapeMethod =
  | 'http_fetch'
  | 'playwright'
  | 'browser_worker'
  | 'cf_browser_run'
  | 'geekflare_scrape'
  | 'firecrawl';

// ── Answer Presence Pipeline ─────────────────────────────────────────────────

/** One citation / mention entry in the live evidence ledger */
/**
 * Evidence qualification layer — per-finding validity metadata.
 * Populated by answerPresenceService for every QueryEvidence row.
 * Consumers MUST check queryValid before treating mentioned=false as a real gap.
 */
export interface EvidenceQualification {
  /** Query was generated from valid entity signals (not a bare/generic brand query) */
  queryValid: boolean;
  /** Entity could be resolved from page signals (EntityGraph has canonical + aliases) */
  entityResolvable: boolean;
  /** Evidence source successfully retrieved results (results_inspected > 0) */
  retrievalSucceeded: boolean;
  /** SERP contained category-relevant results (competitor domains appeared) */
  categoryMatched: boolean;
  /** Audited brand's domain appeared anywhere in the result set */
  domainMatched: boolean;
  /**
   * Reliability of this evidence as a finding (0–1).
   * 0.92 = clean qualified query with retrieval success.
   * 0.85 = clean qualified miss (category matched, entity well-resolved).
   * 0.34 = resolution failure (results returned but entity not found — likely disambiguation noise).
   * 0.10 = retrieval failure (no results — infrastructure gap, not citation gap).
   * Damped further when entity is poorly resolved (entityResolvable=false → ×0.50).
   */
  evidenceReliability: number;
}

/**
 * Confidence of an individual result match.
 * exact=3pts, high=2pts, partial=1pt, ambiguous=0, false_positive=-1, false_negative=-2
 * true_negative = the answer/results did not name the entity and nothing
 * claimed they did (a clean miss, not a false positive).
 */
export type MatchConfidence =
  | 'exact'
  | 'high'
  | 'partial'
  | 'ambiguous'
  | 'false_positive'
  | 'false_negative'
  | 'true_negative';

export interface QueryEvidence {
  /** The query that was tested */
  query: string;
  /** Why this query was generated. Legacy values map to CanonicalIntent via LEGACY_INTENT_MAP. */
  intent: 'direct' | 'intent' | 'comparative' | 'longtail' | 'category';
  /** Search engine or AI model that returned this result */
  source: string;
  /** Whether the brand/entity appeared in results */
  mentioned: boolean;
  /** Per-model outcome for AI probes (null cited = model did not answer). */
  model_results?: Array<{ label: string; cited: boolean | null }>;
  /** Spec-graded match confidence for the best result in this query */
  match_confidence?: MatchConfidence;
  /** Position in result list (1-indexed), if applicable */
  position?: number;
  /** Snippet text where brand was detected */
  snippet?: string;
  /** 0.0–1.0 confidence in this citation observation */
  citation_strength: number;
  /** Number of search results inspected for this query */
  results_inspected?: number;
  /** Number of inspected results that referenced the audited brand */
  brand_mentions_in_results?: number;
  /** Number of inspected results that referenced competitor brands/domains */
  competitor_mentions_in_results?: number;
  /** Number of inspected citations owned by the audited domain */
  citations_owned?: number;
  /** Total number of inspected citations considered for ownership share */
  citations_total?: number;
  /** Canonical search identifier used for this evidence row (e.g. ddg_web, bing_web) */
  search_identifier?: string;
  /** Top competing domains surfaced for this query */
  competitor_sources?: string[];
  /** Whether the mention occurred in direct proximity to category intent */
  contextual_hit?: boolean;
  /** Rule-based polarity signal for the matched snippet */
  sentiment?: 'positive' | 'neutral' | 'negative';
  /** Binary pass/fail for value-proposition accuracy in detected snippet */
  accuracy_pass?: boolean;
  /** Per-finding validity metadata — must check before treating gaps as real */
  qualification?: EvidenceQualification;
  /** Which audit layer produced this evidence */
  presence_layer?: 'web_own' | 'thirdparty' | 'web' | 'model';
  /** How the mention was confirmed: fuzzy token match, url grounding, or LLM judge */
  match_method?: 'fuzzy' | 'url' | 'llm-judge';
  /** QTE: Signal Integrity Score for this evidence row. */
  signal_integrity?: import('../queryTrustTypes.js').SignalIntegrityScore;
  /** Canonical intent classification (server-assigned, never client-guessed) */
  canonicalIntent?: string | null;
  /** Original legacy intent value before normalization */
  legacyIntent?: string | null;
  /** Canonical entity match information for this query result */
  entityMatch?: {
    canonicalEntityId: string | null;
    matchedAlias: string | null;
    matchRule: 'exact' | 'verified_alias' | 'ambiguous' | 'no_match';
    matchEvidenceIds: string[];
    matchConfidence: number;
  } | null;
}

export interface SynthesisInclusionMetrics {
  /** (answers containing brand / total answers) * 100 */
  brand_mention_rate: number;
  /** (unique prompts with brand mention / prompts tested) * 100 */
  prompt_coverage: number;
  /** (your mentions / total mentions across your brand + competitors) * 100 */
  ai_share_of_voice: number;
  /** (citations owned by your domain / total owned+competitor citations) * 100 */
  citation_share: number;
  /** How often brand is mentioned in category-context prompts */
  contextual_citation_density: number;
  /** 0-100 sentiment alignment score from observed snippets */
  sentiment_alignment_score: number;
  /** 0-100 binary pass-rate for value proposition/spec accuracy */
  information_accuracy_score: number;
  /** Weighted composite for synthesis-inclusion visibility */
  ai_visibility_score: number;
  /** Weights used in AI visibility score composition */
  score_weights: {
    bmr: number;
    sov: number;
    accuracy: number;
  };
}

/** A detected absence in AI/search visibility */
export interface GapItem {
  /** Category of the gap */
  type: 'content' | 'citation' | 'authority' | 'entity_clarity';
  /**
   * Root cause classification.
   * - 'true_absence': qualified query ran cleanly against a category-matched SERP and a
   *   market-recognized entity is genuinely not cited — a real, fixable citation gap.
   * - 'market_absence': category-matched SERP, but the entity has low market recognition
   *   (emerging/new brand not yet in the established competitive set). Absence here reflects
   *   market position, NOT an on-page citation problem — penalising it would punish a new
   *   entrant for not outranking incumbents. Scored below the reliability threshold.
   * - 'resolution_failure': query used a bare/ambiguous brand token; result may
   *   be noise rather than genuine absence (do not penalise score equally)
   * - 'schema_missing': entity clarity gap driven by absent schema markup
   *   (structural fix, not a citation problem)
   */
  cause?: 'true_absence' | 'market_absence' | 'resolution_failure' | 'schema_missing';
  /**
   * Reliability of this finding as evidence of a real gap (0–1).
   * - true_absence with qualified query  → ~0.92
   * - schema_missing (structural)        → ~0.75
   * - market_absence (emerging brand)    → ~0.45 (below threshold → not penalised)
   * - resolution_failure (ambiguous)     → ~0.34
   * Score math should only penalise findings above a reliability threshold.
   */
  findingReliability?: number;
  /** Human-readable description of the gap */
  description: string;
  /** Query that revealed the gap */
  query?: string;
  /** Domains that DO appear for this query (competitors) */
  dominant_sources?: string[];
  /** What to do about this gap */
  action: string;
}

/**
 * Full result of the answer presence pipeline (Steps 1-7 from spec).
 * All scores derived ONLY from observed QueryEvidence , no synthetic metrics.
 */
/**
 * Citation Divergence Signal
 *
 * Captures the gap between on-page technical extractability (schema, structure,
 * meta tags) and actual off-page citation behavior observed in AI systems.
 *
 * This is the "Peec.ai effect": a brand with near-zero on-page schema can still
 * appear in top-10 AI answers because AI models synthesize brand identity from
 * the aggregate external web footprint , G2 reviews, LinkedIn, press coverage,
 * community discussion , not exclusively from the homepage itself.
 */
export interface CitationDivergenceSignal {
  /** On-page technical score , schema, structure, meta, AI extractability */
  on_page_score: number;
  /**
   * Off-page citation behavior score (0-100), derived from:
   *   - authority_alignment_score (presence in authoritative sources)
   *   - citation_coverage_score (fraction of queries where entity appears)
   *   - answer_presence_score (composite presence in AI-generated answers)
   */
  off_page_score: number;
  /**
   * off_page_score − on_page_score.
   * Positive = off-page authority is carrying citation despite weak on-page.
   * Negative = on-page is technically strong but not being cited (unusual).
   */
  divergence_delta: number;
  /**
   * Classification of the divergence pattern.
   * - off_page_dominant: external authority is overriding on-page gaps
   * - on_page_dominant: well-structured but not externally cited (yet)
   * - aligned: both signals agree within ±20 pts
   */
  direction: 'off_page_dominant' | 'on_page_dominant' | 'aligned';
  /**
   * Confidence in this signal (0-1).
   * Low when answer_presence has few queries tested or low mention counts.
   */
  confidence: number;
  /** Plain-language explanation of the divergence */
  explanation: string;
  /**
   * What is driving the dominant signal.
   * external_authority = press, reviews, community mentions
   * structured_data = schema/JSON-LD is doing the work
   * content_quality = content depth without external footprint
   * mixed = multiple factors at similar weight
   */
  dominant_signal: 'external_authority' | 'structured_data' | 'content_quality' | 'mixed';
  /**
   * Interpretive note for the scoring model , explains to the user why the
   * composite score may not reflect real citation behavior.
   */
  scoring_context?: string;
}

// ─── Site Profile ─────────────────────────────────────────────────────────────

export type SiteType =
  | 'ai_citation_monitor'
  | 'ai_visibility_platform'
  | 'paid_ai_placement'
  | 'seo_audit_tool'
  | 'backlink_tool'
  | 'content_analytics'
  | 'rank_tracker'
  | 'agency_tool'
  | 'ecommerce'
  | 'media_publisher'
  | 'general_saas';

export type QueryFamily =
  | 'definition'
  | 'how_it_works'
  | 'features'
  | 'pricing'
  | 'comparison'
  | 'alternatives'
  | 'reviews'
  | 'use_case'
  | 'problem_pain'
  | 'category_leader';

export interface SiteProfile {
  /** Public name of the site or workspace */
  site_name: string;
  /** Primary brand token used in queries and display */
  brand_name: string;
  /** Full product/service name (used in pricing and review queries) */
  product_name?: string;
  /** Broad site category — controls which query families are active */
  site_type: SiteType;
  /** Additional brand names the pipeline should recognize */
  aliases: string[];
  /** Include brand name in direct/comparison/review queries */
  include_branded_queries: boolean;
  /** Include category-level queries that don't mention the brand */
  use_brandless_queries: boolean;
  /** Which query content families to generate probes for */
  query_families: QueryFamily[];
  /** Terms that must never appear in generated queries */
  exclude_terms: string[];
  /** If true, classifier only uses crawled page evidence (no AI inference for topic) */
  only_use_page_evidence: boolean;
  /** Maximum number of queries to generate */
  max_queries: number;
  /** Minimum number of queries (below this, audit aborts query generation) */
  min_queries: number;
  /** Minimum classifier confidence before a query is accepted */
  confidence_threshold: number;
}

export const DEFAULT_SITE_PROFILE: SiteProfile = {
  site_name: '',
  brand_name: '',
  product_name: '',
  site_type: 'general_saas',
  aliases: [],
  include_branded_queries: true,
  use_brandless_queries: true,
  query_families: ['definition', 'features', 'pricing', 'comparison', 'alternatives', 'reviews', 'how_it_works', 'use_case'],
  exclude_terms: [],
  only_use_page_evidence: true,
  max_queries: 10,
  min_queries: 6,
  confidence_threshold: 0.7,
};

// ─── Citation Gap ─────────────────────────────────────────────────────────────

export type GapCauseCode =
  | 'entity_ambiguity'
  | 'weak_authority'
  | 'poor_query_fit'
  | 'missing_comparative_coverage'
  | 'insufficient_citation_phrasing'
  | 'distribution_gap'
  | 'insufficient_data';

export type GapSeverity = 'none' | 'minor' | 'moderate' | 'significant' | 'severe';

export interface CitationGapCause {
  code: GapCauseCode;
  label: string;
  description: string;
  confidence: number;
  remediation: string;
  evidenceIds: string[];
}

export interface CitationGap {
  /** Page-only structural health (0-100). Authority/ecosystem families excluded. */
  structural_score: number;
  /** Live citation rate (0-100, null when not yet measured) */
  citation_coverage: number | null;
  /** structural_score − citation_coverage (null when coverage unknown) */
  gap_points: number | null;
  severity: GapSeverity;
  causes: CitationGapCause[];
  summary: string;
  citation_basis: 'measured' | 'partial' | 'estimated' | 'unavailable';
}

export interface AnswerPresenceResult {
  /** Canonical primary entity name extracted from the page */
  primary_entity: string;
  /** Known aliases / variant spellings detected */
  aliases: string[];
  /** Total queries tested in parallel */
  queries_tested: number;
  /** Number of queries where entity was mentioned */
  mentions_found: number;
  /** Full citation ledger , every query result, positive or negative */
  evidence: QueryEvidence[];
  /** Gaps where entity should appear but does not */
  gaps: GapItem[];
  /** 0-100: how clearly the entity is defined in search/AI systems */
  entity_clarity_score: number;
  /** 0-100: fraction of tested queries where entity has a citation */
  citation_coverage_score: number;
  /** 0-100: presence in authoritative (high-rank) sources */
  authority_alignment_score: number;
  /** 0-100: composite presence score derived from evidence */
  answer_presence_score: number;
  /**
   * Whether the coverage scores rest on real retrievals. 'not_measured' means
   * every probe failed (provider down or blocked): the scores are 0 by
   * construction and must be shown as "not measured", not as a finding.
   */
  measurement_status?: 'measured' | 'partial' | 'not_measured';
  /** Probes whose retrieval succeeded; the coverage denominator. */
  measured_query_count?: number;
  /** Synthesis Inclusion metrics aligned to modern AI answer visibility measurement */
  synthesis_inclusion: SynthesisInclusionMetrics;
  /**
   * Which path generated the tested queries:
   *  - 'corpus': LLM-synthesized from the page's actual content, then
   *    deterministically validated (preferred — niche-specific, real phrasing)
   *  - 'template': deterministic stem templates (fallback)
   * UI must disclose this; absent on legacy payloads.
   */
  query_generation?: 'corpus' | 'template';
  /** Model that performed corpus synthesis, when query_generation='corpus' */
  query_generation_model?: string;
  /** 0–100: own domain indexed in search results (100 = found, 20 = tested but absent, 0 = no site: queries run) */
  web_presence_score?: number;
  /** 0–100: third-party external mentions (25 pts per mention, capped at 100) */
  third_party_score?: number;
  /** 0–100: AI model citation coverage (null when no AI probes ran) */
  model_presence_score?: number | null;
  /** Debug: all queries that ran in this audit */
  queries_debug?: Array<{ text: string; intent: string; synthesis: string }>;
  /**
   * Replayable per-query trace: query, engine, raw result count, entity match count, top confidence.
   * Use to debug "0 presence" — if rawResultCount>0 but matchedCount=0, it's a classification issue.
   */
  debug_trace?: Array<{
    queryId: string;
    query: string;
    engine: string;
    layer: string;
    rawResultCount: number;
    matchedCount: number;
    topConfidence: string | null;
  }>;
  /** QTE: Per-query quality scores (one entry per generated query, including rejected). */
  query_quality_scores?: import('../queryTrustTypes.js').QueryQualityScore[];
  /** QTE: Coverage confidence over the full query set. */
  coverage_confidence?: import('../queryTrustTypes.js').CoverageConfidenceScore;
  /** QTE: Final composite audit confidence with human-readable conclusion. */
  audit_confidence?: import('../queryTrustTypes.js').AuditConfidence;
  /** True when web score=0 but entity matches were observed — system fault, not brand absence */
  false_zero?: boolean;
  /** Model returned no citations but exact brand pages exist in web layer */
  model_under_retrieval?: boolean;
  /** Competitor names dominate results, displacing entity */
  entity_collision?: boolean;
  /** Debug info for query generation: what category/topic was detected */
  identity_debug?: {
    business_category: string;
    product_topics: string[];
    probe_summary?: {
      ai_probes: number;
      web_search_probes: number;
      retrieval_failures: number;
      probe_tier: string;
    };
    entity_confidence?: {
      score: number;
      ambiguity: number;
      genericness: number;
      brand_recognition: number;
      query_mode: string;
    };
    entity_graph?: {
      canonical: string;
      aliases: string[];
      domains: string[];
      alternateNames: string[];
      sameAs: string[];
    };
    entity_signals?: {
      og_site_name?: string;
      organization_name?: string;
      canonical?: string;
      schema_types: string[];
      breadcrumb: string[];
    };
  };
}

/* ── NIST AI RMF Trustworthiness Profile ────────────────────────────────── */

/**
 * NIST AI Risk Management Framework (AI RMF 1.0) Pillar.
 * Aligns AiVIS Cite Ledger citation evidence with NIST governance framework.
 */
export type NistRmfPillar = 'transparency' | 'interpretability' | 'reliability';

/**
 * Single NIST RMF finding linked to evidence.
 * Each finding maps to a specific metric computed from BragValidation,
 * AnswerPresence, or CitationDivergence.
 */
export interface NistRmfFinding {
  /** Which NIST pillar this finding aligns to */
  pillar: NistRmfPillar;
  /** Metric name (e.g., 'citation_coverage', 'entity_clarity', 'authority_alignment') */
  metric_name: string;
  /** 0-100 score for this metric */
  score: number;
  /** Link back to evidence source for auditability */
  evidence_source: 'brag_validation' | 'answer_presence' | 'citation_divergence' | 'combined';
  /** Unique identifier of the evidence item (for deep-linking) */
  evidence_id?: string;
  /** Human-readable interpretation of the score */
  description: string;
  /** Recommended action if score is below threshold (null if no action needed) */
  remediation_action?: string;
}

/**
 * Complete NIST AI RMF Trustworthiness Profile.
 * Computed post-audit by aggregating evidence from:
 *  - BragValidationResult (schema/structure validation)
 *  - AnswerPresenceResult (citation metrics)
 *  - CitationDivergenceSignal (on/off-page alignment)
 *
 * Only returned for tier >= 'alignment' due to governance reporting overhead.
 */
export interface NistRmfProfile {
  /** NIST RMF Pillar 1: Transparency (Citation Fidelity) , 0-100 */
  transparency_score: number;
  /** NIST RMF Pillar 2: Interpretability (Entity Consistency) , 0-100 */
  interpretability_score: number;
  /** NIST RMF Pillar 3: Reliability (Claim Verification) , 0-100 */
  reliability_score: number;
  /** Composite trustworthiness score: average of three pillars , 0-100 */
  composite_trustworthiness_score: number;
  /** Detailed findings per pillar (sorted by score, descending) */
  findings: NistRmfFinding[];
  /** Tier at which this profile was computed (for validation) */
  tier_eligible: 'alignment' | 'signal' | 'agency' | 'scorefix';
  /** ISO 8601 timestamp when profile was computed */
  assessment_date: string;
  /** NIST AI RMF version reference (e.g., "1.0") */
  nist_rmf_version: string;
}

export const SCRAPE_METHOD_LABELS: Readonly<Record<ScrapeMethod, string>> = {
  http_fetch: 'HTTP Fetch',
  playwright: 'Playwright Browser',
  browser_worker: 'Browser Worker',
  cf_browser_run: 'CF Browser Run',
  geekflare_scrape: 'Geekflare JS Scrape',
  firecrawl: 'Firecrawl Full-Page Extract',
};

export const SCRAPE_METHOD_BADGE_COLORS: Readonly<Record<ScrapeMethod, { bg: string; text: string; border: string }>> = {
  http_fetch: { bg: '#064e3b', text: '#6ee7b7', border: '#10b981' },
  playwright: { bg: '#1e1b4b', text: '#a5b4fc', border: '#6366f1' },
  browser_worker: { bg: '#1f2937', text: '#93c5fd', border: '#38bdf8' },
  cf_browser_run: { bg: '#7c2d12', text: '#fdba74', border: '#f97316' },
  geekflare_scrape: { bg: '#1e3a5f', text: '#93c5fd', border: '#3b82f6' },
  firecrawl: { bg: '#1e293b', text: '#e2e8f0', border: '#64748b' },
};

/** Pipeline execution order for scrape methods */
export const SCRAPE_PIPELINE_ORDER: readonly ScrapeMethod[] = [
  'http_fetch',
  'playwright',
  'geekflare_scrape',
  'browser_worker',
  'cf_browser_run',
] as const;

/** BRAG scrape info attached to every analysis response */
export interface BragScrapeInfo {
  /** Which scrape method produced the final evidence */
  method: ScrapeMethod;
  /** Unique BRAG ID for this scrape run (uuid) */
  brag_id: string;
  /** Methods attempted in order, with outcome */
  pipeline: BragPipelineStep[];
  /** Total scrape pipeline time in ms */
  total_ms: number;
}

export interface BragPipelineStep {
  method: ScrapeMethod;
  attempted: boolean;
  success: boolean;
  duration_ms: number;
  /** Word count from this method (0 if failed/skipped) */
  word_count: number;
  /** Reason for failure or skip */
  note?: string;
}

/** Free trial modifier: trial users get 50% of their tier's numeric limits */
export const TRIAL_LIMIT_MODIFIER = 0.5;

/* ── Text summary depth helper ──────────────────────────────────────────── */
export type TextSummaryDepth = 'minimal' | 'brief' | 'standard' | 'detailed' | 'full';

export function getTextSummaryDepth(tier: CanonicalTier): TextSummaryDepth {
  switch (tier) {
    case 'signal': return 'detailed';
    case 'scorefix': return 'detailed';
    case 'alignment': return 'standard';
    case 'starter': return 'standard';
    default: return 'brief';
  }
}

/* ── Support ticket types ───────────────────────────────────────────────── */
export type SupportTicketCategory =
  | 'billing' | 'technical' | 'account' | 'audit_results'
  | 'api_integration' | 'feature_request' | 'bug_report' | 'general';

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export type SupportTicketStatus =
  | 'open' | 'in_progress' | 'waiting_on_customer' | 'resolved' | 'closed';

export interface SupportTicket {
  id: string;
  user_id: string;
  subject: string;
  message: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  created_at: string;
  updated_at: string;
  /** Auto-generated human-readable ticket reference (e.g. TKT-00042). */
  ticket_number?: string;
  /** ISO timestamp when the ticket was resolved/closed. */
  resolved_at?: string;
}

/** Mirrors the support_ticket_messages table (postgresql.ts DDL). */
export interface SupportTicketMessage {
  id: string;
  ticket_id: string;
  sender_type: 'user' | 'staff' | 'system' | string;
  sender_id?: string | null;
  message: string;
  created_at: string;
}

export interface AuditWithCiteLedger {
  /** Audit record identifier */
  id: string;
  /** URL that was audited */
  url: string;
  /** ISO timestamp of the audit */
  created_at: string;
  /** Visibility score 0–100 */
  visibility_score: number;
  /** All cite entries recorded during this audit */
  cites: CiteEntry[];
  /** Optional full analysis result attached to the audit */
  analysis?: AnalysisResponse;
}

export type AuditEvidenceFidelity = 'full' | 'partial' | 'historical';

export interface LegacyAuditMetadata {
  isLegacy: boolean;
  legacySource: string;
  importedAt: string;
  originalAuditDate?: string;
  originalSystemVersion?: string;
  evidenceFidelity: AuditEvidenceFidelity;
  validationState?: 'imported' | 'validated';
  benchmarkEligible?: boolean;
}

export interface BenchmarkEligibilityEnvelope {
  benchmarkEligible: boolean;
  category?: string;
  vertical?: string;
  commonIssues?: string[];
}

/** Result shape returned by the /api/tools/server-headers-check endpoint */
export interface ServerHeadersCheckResult {
  url: string;
  finalUrl: string;
  statusCode: number;
  ok: boolean;
  methodUsed: 'HEAD' | 'GET';
  responseTimeMs: number;
  headers: Record<string, string>;
  security: {
    hsts: boolean;
    csp: boolean;
    xFrameOptions: boolean;
    xContentTypeOptions: boolean;
    referrerPolicy: boolean;
    permissionsPolicy: boolean;
  };
  caching: {
    cacheControl: string | null;
    expires: string | null;
    etag: string | null;
    age: string | null;
    maxAgeSeconds: number | null;
    cacheable: boolean;
  };
  server: {
    server: string | null;
    poweredBy: string | null;
    contentType: string | null;
    contentLength: string | null;
    contentEncoding: string | null;
    xRobotsTag: string | null;
  };
  insights: string[];
  rich_results: {
    score: number;
    eligibility: 'strong' | 'moderate' | 'limited';
    signals: {
      html_detected: boolean;
      json_ld_count: number;
      schema_types: string[];
      has_open_graph: boolean;
      has_twitter_cards: boolean;
      has_meta_description: boolean;
      has_canonical: boolean;
      h1_count: number;
      x_robots_tag: string | null;
    };
    recommendations: string[];
  };
  attack_surface: {
    xss: {
      risk: 'low' | 'medium' | 'high';
      score: number;
      reasons: string[];
      recommended_controls: string[];
    };
    ddos: {
      risk: 'low' | 'medium' | 'high';
      score: number;
      confidence: string;
      reasons: string[];
      recommended_controls: string[];
    };
  };
  remediation_artifacts: {
    missing_headers: string[];
    implementation_snippets: {
      nginx: string;
      express: string;
    };
    checklist: string[];
  };
  executive: {
    version: string;
    overall_score: number;
    grade: 'A' | 'B' | 'C' | 'D' | 'F';
    risk_level: 'low' | 'medium' | 'high';
    readiness: 'enterprise-ready' | 'needs-hardening' | 'at-risk';
    score_breakdown: {
      security: number;
      caching: number;
      rich_results: number;
      performance: number;
    };
    top_actions: string[];
    executive_brief: string;
  };
}

/* ── Public diagnostic tool API contracts ──────────────────────────────────── */
/**
 * Transport-level contracts for the /api/tools/* public diagnostic endpoints.
 *
 * These mirror the exact successful `result` payloads emitted by the server
 * route handlers in `server/src/routes/freeToolsRoutes.ts` and
 * `server/src/server.ts` (handleServerHeadersCheck). They exist so the client
 * transport layer (`client/src/api/tools.ts`) can bind each route to a known,
 * concrete DTO instead of defaulting a generic result type to `unknown`.
 *
 * Failure payloads currently use the legacy envelope (`{ success: false; error;
 * code? }`), so a transitional `LegacyToolResponse<T>` is provided. The
 * destination remains a discriminated `ToolResponse<T>` union where a success
 * state guarantees data and a failure state guarantees a typed error.
 */

/** Structured failure code emitted by the public tool endpoints. */
export type ToolFailureCode =
  | 'INVALID_URL'
  | 'TARGET_NOT_ALLOWED'
  | 'FETCH_FAILED'
  | 'TIMEOUT'
  | 'TOOL_UNAVAILABLE'
  | 'VALIDATION_FAILED'
  | 'INTERNAL_ERROR'
  | 'SCHEMA_CHECK_FAILED'
  | 'ROBOTS_CHECK_FAILED'
  | 'CONTENT_CHECK_FAILED'
  | 'HEADER_CHECK_FAILED'
  | 'HEADER_CHECK_TIMEOUT'
  | 'PRIVATE_REDIRECT_BLOCKED'
  | 'INVALID_FINAL_URL';

/** Typed failure payload for a public tool endpoint. */
export interface ToolFailure {
  code: ToolFailureCode;
  message: string;
  request_id?: string;
  retryable: boolean;
}

/**
 * Discriminated success/failure transport envelope (destination contract).
 * A success state guarantees `result`; a failure state guarantees `error`.
 */
export type ToolResponse<T> =
  | { success: true; result: T; request_id?: string }
  | { success: false; error: ToolFailure; request_id?: string };

/**
 * Legacy transport envelope currently emitted by the server. `result` is
 * optional and `error` is an untyped string, so callers must narrow
 * defensively. This bridge lets the client adopt concrete result DTOs without
 * a simultaneous server-side envelope migration.
 */
export interface LegacyToolResponse<T> {
  success: boolean;
  result?: T;
  error?: string;
  code?: string;
  request_id?: string;
}

/** Result shape returned by /api/tools/schema-validator */
export interface SchemaValidationResult {
  url: string;
  status: number;
  responseTimeMs: number;
  score: number;
  grade: string;
  jsonLd: {
    count: number;
    types: string[];
    raw: unknown[];
  };
  openGraph: Record<string, string>;
  twitterCard: Record<string, string>;
  metaDescription: string;
  canonical: string;
  signals: {
    hasFAQ: boolean;
    hasArticle: boolean;
    hasHowTo: boolean;
    hasOrg: boolean;
    hasPerson: boolean;
    hasProduct: boolean;
    hasBreadcrumb: boolean;
    hasWebSite: boolean;
    hasWebPage: boolean;
  };
  issues: string[];
  validationErrors: string[];
  checkedAt: string;
}

/** Per-crawler directive returned by /api/tools/robots-checker */
export interface RobotsBotDirective {
  name: string;
  owner: string;
  status: 'allowed' | 'blocked' | 'not-specified';
  critical: boolean;
  score: number;
  grade: string;
}

/** Result shape returned by /api/tools/robots-checker */
export interface RobotsAccessResult {
  url: string;
  robotsUrl: string;
  robotsFound: boolean;
  robots: RobotsBotDirective[];
  meta: {
    metaRobots: string;
    xRobotsTag: string;
    metaNoindex: boolean;
    metaNofollow: boolean;
    headerNoindex: boolean;
    headerNofollow: boolean;
  };
  summary: {
    totalBots: number;
    allowed: number;
    blocked: number;
    notSpecified: number;
    criticalAllowed: number;
    criticalBlocked: number;
  };
  score: number;
  grade: string;
  issues: string[];
  checkedAt: string;
}

/** Result shape returned by /api/tools/content-extractability */
export interface ContentExtractabilityResult {
  url: string;
  status: number;
  responseTimeMs: number;
  score: number;
  grade: string;
  headings: {
    h1: string[];
    h2: string[];
    h3: string[];
    h4: string[];
    hierarchyScore: number;
  };
  content: {
    wordCount: number;
    paragraphCount: number;
    answerBlocks: number;
    avgSentenceWords: number;
    orderedLists: number;
    unorderedLists: number;
    tables: number;
    faqPatterns: number;
    definitionLists: number;
    detailsElements: number;
    contentScore: number;
  };
  issues: string[];
  checkedAt: string;
}

/** Hreflang tag entry returned by /api/tools/language-checker */
export interface LanguageHreflangTag {
  lang: string;
  href: string;
  validLang: boolean;
}

/** Result shape returned by /api/tools/language-checker */
export interface LanguageCheckResult {
  url: string;
  status: number;
  responseTimeMs: number;
  score: number;
  grade: string;
  htmlLang: string | null;
  htmlLangValid: boolean;
  charset: string | null;
  contentLanguageHeader: string | null;
  dir: string | null;
  isRtl: boolean;
  hreflang: {
    count: number;
    tags: LanguageHreflangTag[];
    hasXDefault: boolean;
    selfReferencing: boolean;
    languages: string[];
    invalidCodes: string[];
  };
  issues: string[];
  checkedAt: string;
}

/** Lifecycle status for an AI-files generation job. */
export type AIFilesGenerationStatus =
  | 'pending'
  | 'crawling_sitemap'
  | 'crawling_pages'
  | 'generating'
  | 'completed'
  | 'error';

/** Job record returned by GET /api/tools/ai-files-generator */
export interface AIFilesGenerationJob {
  status: AIFilesGenerationStatus;
  progress: number;
  message: string;
  files?: Record<string, string>;
  errors?: string[];
  crawledPages?: Array<{
    url: string;
    success: boolean;
    priority: number;
    failure_reason?: string;
  }>;
}

/** Response to POST /api/tools/ai-files-generator */
export interface GenerateAIFilesResponse {
  success: boolean;
  jobId: string;
  accessToken?: string;
}

/** Response to GET /api/tools/ai-files-generator */
export interface AIFilesJobResponse {
  success: boolean;
  job: AIFilesGenerationJob;
}

/** Concrete legacy transport DTOs per public tool endpoint. */
export type ServerHeadersCheckApiResponse = LegacyToolResponse<ServerHeadersCheckResult>;
export type SchemaValidatorApiResponse = LegacyToolResponse<SchemaValidationResult>;
export type RobotsCheckerApiResponse = LegacyToolResponse<RobotsAccessResult>;
export type ContentExtractabilityApiResponse = LegacyToolResponse<ContentExtractabilityResult>;
export type LanguageCheckerApiResponse = LegacyToolResponse<LanguageCheckResult>;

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

/* ── SSFR types ─────────────────────────────────────────────────────────── */

export type SSFRFamily = 'source' | 'signal' | 'fact' | 'relationship';

export type SSFREvidenceStatus = 'present' | 'missing' | 'partial' | 'invalid';

export type SSFRRuleSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface SSFREvidenceItem {
  family: SSFRFamily;
  evidence_key: string;
  value: unknown;
  source: string;
  status: SSFREvidenceStatus;
  confidence: number;
  notes?: unknown;
}

export interface SSFRRuleResult {
  family: SSFRFamily;
  rule_id: string;
  title: string;
  passed: boolean;
  severity: SSFRRuleSeverity;
  is_hard_blocker: boolean;
  score_cap?: number;
  evidence_ids: string[];
  details?: Record<string, unknown>;
}

export type SSFRFixpackType = 'schema_fix' | 'entity_patch' | 'meta_fix' | 'content_block' | 'insight';

export interface SSFRFixpackAsset {
  type: 'json_ld' | 'markdown' | 'meta_tag' | 'text' | 'html_block';
  label: string;
  content: string;
}

export type SSFRVerificationStatus = 'verified' | 'failed' | 'pending';

export interface SSFRFixpack {
  type: SSFRFixpackType;
  title: string;
  summary: string;
  priority: number;
  assets: SSFRFixpackAsset[];
  auto_generatable: boolean;
  verification_status: SSFRVerificationStatus;
  based_on_rule_ids: string[];
}

/* ── Citation types ─────────────────────────────────────────────────────── */

export interface CitationMentionTrend {
  id: string;
  user_id: string;
  url: string;
  test_id: string | null;
  mention_rate: number;
  total_queries: number;
  mentioned_count: number;
  platform_breakdown: Record<string, number>;
  sampled_at: string;
}

export interface CitationDropAlert {
  id: string;
  user_id: string;
  url: string;
  previous_mention_rate: number;
  current_mention_rate: number;
  drop_magnitude: number;
  alert_type: string;
  created_at: string;
  dismissed?: boolean;
}

export interface CitationCoOccurrence {
  id: string;
  user_id: string;
  url: string;
  brand_name: string;
  query_used: string;
  source_url: string;
  source_title: string;
  mention_context: string;
  has_link: boolean;
  found_at: string;
}

export interface CitationCompetitorShareEntry {
  competitor_name: string;
  mention_count: number;
  total_queries: number;
  share_pct: number;
  platforms_present: string[];
}

export interface ConsistencyMatrixCell {
  query: string;
  platform: string;
  mentioned: boolean;
  position: number;
  excerpt: string;
}

export interface CitationIdentityResponse {
  normalized_url: string;
  business_name: string;
  business_name_source: 'audit_evidence' | 'schema_org' | 'og_site_name' | 'page_title' | 'domain';
  page_title?: string;
  evidence_updated_at?: string;
  evidence_url: string;
  recent_audit_found: boolean;
}

export interface CitableSection {
  page: string;
  section_heading: string;
  confidence: number;
  extractable_text: string;
  word_count: number;
  risk_factors: string[];
}

/**
 * Preset schedules for citation monitoring.
 *   - `2x_month`  , twice monthly, ~15 days apart  (360 interval_hours)
 *   - `4x_month`  , four times monthly, ~7.5 days apart (180 interval_hours)
 *   - `weekly`    , once a week (168 interval_hours)
 *   - `daily`     , once a day  (24 interval_hours, Signal tier only)
 *   - `custom`    , user-defined interval_hours
 */
export type CitationSchedulePreset = '2x_month' | '4x_month' | 'weekly' | 'daily' | 'custom';

/** Maps a preset to the equivalent interval_hours value */
export const CITATION_PRESET_HOURS: Readonly<Record<CitationSchedulePreset, number>> = {
  '2x_month': 360,  // 15 days
  '4x_month': 180,  // 7.5 days
  weekly: 168,      // 7 days
  daily: 24,        // 1 day
  custom: 0,        // caller provides interval_hours directly
} as const;

export interface ScheduledCitationJob {
  id: string;
  user_id: string;
  target_url: string;
  niche?: string;
  niche_keywords: string[];
  interval_hours: number;
  /** Convenience preset , if set, interval_hours is derived from CITATION_PRESET_HOURS */
  preset?: CitationSchedulePreset;
  is_active: boolean;
  last_run_at?: string;
  next_run_at?: string;
  last_ranking_id?: string;
  run_count: number;
  created_at: string;
  updated_at: string;
}

export type CitationDimensionKey =
  | 'entity_clarity'
  | 'answer_density'
  | 'structured_data'
  | 'trust_architecture'
  | 'content_query_alignment'
  | 'topical_authority_depth'
  | 'noise_to_signal'
  | 'technical_crawl_integrity'
  | 'citation_surface_area'
  | 'offpage_visibility_footprint';

export interface CitationDimensionScore {
  key: CitationDimensionKey;
  label: string;
  score_0_10: number;
  weighted_points: number;
  evidence_count: number;
  rationale: string;
}

export interface CitationEvidenceArtifact {
  dimension: CitationDimensionKey;
  score_0_10: number;
  finding: string;
  evidence_type: 'metadata' | 'dom' | 'schema' | 'link' | 'http' | 'search' | 'other';
  evidence_id: string;
  source_url: string;
  selector_or_locator: string;
  observed_value: string;
  capture_time_utc: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface ModelParityCheck {
  required_dimensions: CitationDimensionKey[];
  covered_dimensions: CitationDimensionKey[];
  missing_dimensions: CitationDimensionKey[];
  required_outputs: string[];
  outputs_present: string[];
  outputs_missing: string[];
  pass: boolean;
}

export interface CitationParityAudit {
  rubric_version: string;
  parity_complete: boolean;
  ai_visibility_score_0_100: number;
  verdict: 'Safe to cite as factual' | 'OK as opinion' | 'Avoid for serious factual claims';
  strongest_reliability_indicators: string[];
  biggest_concerns_or_limitations: string[];
  visibility_note: {
    level: 'high' | 'medium' | 'low';
    reasons: string[];
  };
  dimensions: CitationDimensionScore[];
  top_friction_points: string[];
  priority_fixes: string[];
  model_parity: Record<string, ModelParityCheck>;
  evidence: CitationEvidenceArtifact[];
}

/* ── Authority types ────────────────────────────────────────────────────── */

export type AuthorityPlatform =
  | 'reddit' | 'linkedin' | 'substack' | 'medium' | 'github'
  | 'stackoverflow' | 'wikipedia' | 'youtube' | 'g2' | 'trustpilot'
  | 'crunchbase' | 'producthunt' | 'techcrunch' | 'blogger'
  | 'facebook' | 'devpost' | 'hackernews' | 'chrome_web_store'
  | 'twitter' | 'devto' | 'bluesky';

export type ContentNature = 'spammy' | 'direct_promo' | 'organic_pain_solution' | 'neutral';

export interface AuthorityCitationItem {
  platform: AuthorityPlatform;
  rank: number;
  title: string;
  snippet: string;
  source_url: string;
  backlink_found: boolean;
  authority_score: number;
  content_nature: ContentNature;
  confidence: number;
}

export interface AuthorityCheckResponse {
  target: string;
  mode: string;
  official_domain?: string;
  checked_at: string;
  platforms: Array<{
    platform: AuthorityPlatform;
    authority_score: number;
    citation_count: number;
    backlink_count: number;
    content_breakdown: Record<ContentNature, number>;
    items: AuthorityCitationItem[];
    /** The platform's own search failed this run; results, if any, came from fallback web search. */
    search_incomplete?: boolean;
  }>;
  overall: {
    authority_index: number;
    total_citations: number;
    total_backlinks: number;
    spammy_count: number;
    direct_promo_count: number;
    organic_pain_solution_count: number;
  };
  audit: {
    policy: string;
    citation_density: number;
    refusal: boolean;
    refusal_reason?: string;
    notes: string[];
  };
  security: {
    https: boolean;
    hardening_score: number;
    missing_header_count: number;
  };
  phishing_risk: {
    level: 'low' | 'medium' | 'high';
    reasons: string[];
  };
  compliance: {
    detected_niche: string;
    required_signals: string[];
    present_signals: string[];
    missing_signals: string[];
  };
  entity?: {
    fingerprint_active: boolean;
    anchor_score: number;
    false_positives_blocked: number;
    brand_name?: string;
    canonical_domain?: string;
  };
}

/* ── Entity fingerprint types ────────────────────────────────────────────── */

export interface EntityFingerprint {
  id: string;
  user_id: string;
  brand_name: string;
  canonical_domain: string;
  founder_name: string;
  social_handles: Record<string, string>;
  wikidata_id: string;
  google_kg_id: string;
  schema_org_id: string;
  product_category: string;
  description_keywords: string[];
  updated_at: string;
  created_at: string;
}

export type BlocklistEntryType = 'name' | 'domain' | 'keyword' | 'entity_type';

export interface BlocklistEntry {
  id: string;
  user_id: string;
  pattern: string;
  type: BlocklistEntryType;
  reason: string;
  auto_detected: boolean;
  created_at: string;
}

export interface CollisionCluster {
  entity_type: 'person' | 'company' | 'project' | 'product' | 'unknown';
  name: string;
  description: string;
  source_urls: string[];
  suggested_blocks: Array<{ pattern: string; type: BlocklistEntryType; reason: string }>;
}

export interface CollisionDetectionResult {
  brand_name: string;
  collisions: CollisionCluster[];
  anchor_score: number;
  suggested_blocklist: Array<{ pattern: string; type: BlocklistEntryType; reason: string }>;
}

export interface AuditRunRecord {
  id: string;
  user_id: string;
  triggered_by: string;
  queries_run: number;
  citations_found: number;
  false_positives_blocked: number;
  anchor_score: number;
  duration_ms: number;
  created_at: string;
}

/* ── Niche ranking types ────────────────────────────────────────────────── */

export type ModelRole = 'primary' | 'fallback';

export type ModelShortName = string;

export interface NicheRankingEntry {
  rank: number;
  brand_name: string;
  is_target: boolean;
  citation_excerpt?: string;
}

export interface NicheRankingResult {
  id: string;
  target_url: string;
  brand_name: string;
  niche: string;
  niche_keywords: string[];
  target_rank: number | null;
  in_top_50: boolean;
  in_top_100: boolean;
  top_50: NicheRankingEntry[];
  top_100: NicheRankingEntry[];
  ranking_model_id: string;
  ranking_model_short: ModelShortName;
  ranking_model_role: ModelRole;
  citation_models_used: Array<{
    platform: string;
    model_id: string;
    model_short: ModelShortName;
    role: ModelRole;
    mentioned: boolean;
    position: number | null;
  }>;
  ran_at: string;
  scheduled_job_id?: string;
}

/* ── Geo / Rubric / Truth types ─────────────────────────────────────────── */

export interface GeoSignalProfile {
  source_verified: boolean;
  signal_consistent: boolean;
  fact_unique: boolean;
  relationship_anchored: boolean;
  information_gain: string;
}

export interface ContradictionReport {
  status: string;
  blocker_count: number;
  issue_count: number;
  issues: Array<{
    id: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    dimension: 'source' | 'signal' | 'fact' | 'relationship';
    title: string;
    detail: string;
    blocking: boolean;
    evidence_keys: string[];
  }>;
}

export interface AuditTruthHistoryEntry {
  audit_id: string;
  url: string;
  created_at: string;
  visibility_score: number;
  execution_class: string | null;
  geo_signal_profile: GeoSignalProfile | null;
  contradiction_report: ContradictionReport | null;
}

export interface StrictRubricSystem {
  version: string;
  score_0_100: number;
  reliability_index_0_100: number;
  gates: Array<{
    id: string;
    label: string;
    weight: number;
    status: 'pass' | 'warn' | 'fail';
    score_0_100: number;
    threshold_pass: number;
    actual_value: number;
    evidence_ids: string[];
  }>;
  required_fixpacks: Array<{
    id: string;
    label: string;
    target_gate_ids: string[];
    estimated_score_lift_min: number;
    estimated_score_lift_max: number;
    actions: string[];
    validation_steps: string[];
  }>;
  pass_rate: number;
  cross_platform_ready: boolean;
  guarantee_policy: {
    mode: string;
    baseline_preconditions: string[];
    expected_delta_band: { min: number; max: number };
  };
}

/* ── Text summary types ─────────────────────────────────────────────────── */

export interface TextSummaryFinding {
  title: string;
  explanation: string;
  fix: string;
}

export interface TextSummary {
  depth: TextSummaryDepth;
  intro: string;
  findings: TextSummaryFinding[];
  priority_order: string[];
  closing: string;
}

/* ── SEO diagnostics ────────────────────────────────────────────────────── */

export interface SeoDiagnosticEntry {
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface SeoDiagnostics {
  title: SeoDiagnosticEntry;
  meta_description: SeoDiagnosticEntry;
  h1: SeoDiagnosticEntry;
  schema: SeoDiagnosticEntry;
  canonical: SeoDiagnosticEntry;
  https: SeoDiagnosticEntry;
  robots: SeoDiagnosticEntry;
  indexability: SeoDiagnosticEntry;
  internal_link_health: SeoDiagnosticEntry;
  content_uniqueness: SeoDiagnosticEntry;
  performance_hint: SeoDiagnosticEntry;
  image_alt_coverage: SeoDiagnosticEntry;
  semantic_landmarks: SeoDiagnosticEntry;
  form_accessibility: SeoDiagnosticEntry;
  [key: string]: SeoDiagnosticEntry;
}

/* ── Private exposure types ─────────────────────────────────────────────── */

export type PrivateExposureTargetType = 'site' | string;

export type PrivateExposureFindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'informational';

export type PrivateExposureFindingConfidence = 'high' | 'medium' | 'low';

export type PrivateExposureFindingDomain =
  | 'client_secret_leakage'
  | 'route_protection_integrity'
  | 'session_hardening'
  | 'header_hardening'
  | 'public_data_spill_risk';

export type PrivateExposureFindingStatus = 'confirmed' | 'possible';

export type PrivateExposureScoreBand =
  | 'hardened_surface'
  | 'mostly_sound_notable_trust_gaps'
  | 'meaningful_exposure_risk'
  | 'high_risk_public_surface'
  | 'critical_exposure_posture';

export type PrivateExposureVerdict = 'confirmed_exposure' | 'possible_exposure' | 'no_clear_exposure';

export interface PrivateExposureFinding {
  evidence_id: string;
  title: string;
  domain: PrivateExposureFindingDomain;
  severity: PrivateExposureFindingSeverity;
  confidence: PrivateExposureFindingConfidence;
  status: PrivateExposureFindingStatus;
  where_found: {
    asset_type: 'response_header' | 'cookie' | 'javascript_bundle' | 'source_map' | 'api_endpoint';
    location: string;
    line_hint: number | null;
  };
  what_was_observed: string;
  why_it_matters: string;
  minimal_redacted_proof: string;
  fix_path: string[];
  retest_steps: string[];
  affected_assets: string[];
  tags: string[];
}

export interface PrivateExposureScanReport {
  scan_type: 'private_exposure_scan';
  scan_version: string;
  scope: {
    target_type: PrivateExposureTargetType;
    target_label: string;
    ownership_asserted: boolean;
    scan_mode: 'passive';
    authenticated_context_provided: boolean;
  };
  summary: {
    exposure_surface_score: number;
    score_band: PrivateExposureScoreBand;
    verdict: PrivateExposureVerdict;
    top_priorities: string[];
  };
  domain_scores: Record<PrivateExposureFindingDomain, {
    score: number;
    weight: number;
    status: 'hardened' | 'not_observed' | 'high_risk_exposure' | 'at_risk' | 'needs_attention';
  }>;
  findings: PrivateExposureFinding[];
  quick_wins_under_30m: string[];
  needs_engineering_changes: string[];
  retest_plan: {
    recommended: boolean;
    retest_scope: string[];
  };
  history: {
    prior_scan_id: string | null;
    regressions: unknown[];
    resolved_evidence_ids: string[];

  };
}

/* ── Evidence-driven fix types ──────────────────────────────────────────── */

export interface EvidenceDrivenFixIssue {
  id: string;
  finding: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  evidence_ids: string[];
  actual_fix: string;
  evidence_excerpt?: string;
  evidence_type: 'metadata' | 'dom' | 'schema' | 'link' | 'http' | 'search' | 'other';

}

/* ── Self-Healing Pipeline types ──────────────────────────────────────── */

/** The 11 canonical fix classes that the pipeline maps every finding to. */
export type FixClass =
  | 'CONTENT_REWRITE'
  | 'META_REWRITE'
  | 'HEADING_RESTRUCTURE'
  | 'SCHEMA_INSERT'
  | 'SCHEMA_REPAIR'
  | 'TRUST_BLOCK_ADD'
  | 'INTERNAL_LINK_PATCH'
  | 'TECHNICAL_CONFIG_PATCH'
  | 'SECURITY_HARDENING'
  | 'LLMS_TXT_CREATE'
  | 'CRAWLABILITY_REPAIR';

/** Scoring categories for deterministic evidence-based scoring (2026+ framework).
 *
 * Alias the canonical dimension type so the whole codebase references the
 * centralized canonical dimension list in `scoring.ts` (avs-v3). This keeps
 * the public-facing category names locked to the canonical source of truth.
 */
export type ScoringCategory = import('./scoring.js').CanonicalDimension;

/** A single scored category with evidence-backed reasoning. */
/**
 * Per-factor score lineage (Law 3: every score must be explainable).
 * One entry per evidence key that feeds a category. The `contribution`
 * values within a category sum to that category's `score_0_100`, making every
 * score reproducible and diffable down to the individual signal.
 */
export interface ScoreFactor {
  /** The evidence key this factor is derived from (e.g. "schema_depth"). */
  factor: string;
  /** Evidence status that produced the factor score. */
  status: 'present' | 'partial' | 'missing' | 'invalid';
  /** This factor's own 0–100 score (status → 100/50/10/0). */
  score_0_100: number;
  /** Confidence of the underlying evidence item (0–1). */
  confidence: number;
  /** Normalized weight of this factor WITHIN its category (0–1, sums to 1). */
  weight: number;
  /** This factor's contribution to the category score_0_100 (factors sum to it). */
  contribution: number;
}

export interface CategoryScore {
  category: ScoringCategory;
  score_0_100: number;
  weight: number;
  weighted_contribution: number;
  evidence_keys: string[];
  fix_classes: FixClass[];
  reasoning: string;
  /** Law 3 lineage: per-evidence-key breakdown; contributions sum to score_0_100. */
  factors?: ScoreFactor[];
}

/** The full deterministic score breakdown for one audit. */
export interface ScoringResult {
  overall_score: number;
  categories: CategoryScore[];
  hard_blockers: string[];
  score_cap: number | null;
  score_cap_reason: string | null;
  citation_reason_codes?: string[];
  /** Optional human-readable/metadata field denoting the scoring methodology version */
  methodologyVersion?: string;
  guidance_references?: Array<{
    id: string;
    title: string;
    version: string;
    sha256: string;
    repo_path: string;
  }>;
}

/** A classified finding mapping to exactly one fix class. */
export interface ClassifiedFinding {
  id: string;
  rule_id: string;
  fix_class: FixClass;
  title: string;
  severity: SSFRRuleSeverity;
  auto_fixable: boolean;
  expected_uplift_min: number;
  expected_uplift_max: number;
  affected_files: string[];
  evidence_ids: string[];
  reasoning: string;
}

/** The full classification result for one audit. */
export interface ClassificationResult {
  findings: ClassifiedFinding[];
  auto_fixable_count: number;
  manual_only_count: number;
  total_expected_uplift_min: number;
  total_expected_uplift_max: number;
}

/** Pipeline remediation mode. */
export type RemediationMode = 'advisory' | 'assisted' | 'autonomous';

/** A single file patch produced by the pipeline. */
export interface PipelinePatch {
  file_path: string;
  operation: 'create' | 'update' | 'append';
  content: string;
  fix_class: FixClass;
  justification: string;
}

/** Level 1/2/3 fixpack from the pipeline. */
export type FixpackLevel = 1 | 2 | 3;

/** A levelled fixpack output. */
export interface LevelledFixpack {
  level: FixpackLevel;
  fix_class: FixClass;
  title: string;
  summary: string;
  patches: PipelinePatch[];
  auto_applicable: boolean;
  expected_uplift_min: number;
  expected_uplift_max: number;
  based_on_finding_ids: string[];
}

/** The outcome of a rescan comparison. */
export interface RescanUplift {
  score_before: number;
  score_after: number;
  score_delta: number;
  categories_before: CategoryScore[];
  categories_after: CategoryScore[];
  improvements: Array<{
    category: ScoringCategory;
    delta: number;
    fix_classes_applied: FixClass[];
  }>;
  proof_timestamp: string;
}

/** Status of a pipeline run. */
export type PipelineRunStatus =
  | 'pending'
  | 'scanning'
  | 'scoring'
  | 'classifying'
  | 'generating_fixpacks'
  | 'awaiting_approval'
  | 'applying'
  | 'rescanning'
  | 'completed'
  | 'failed';

/** Top-level pipeline run record. */
export interface PipelineRun {
  id: string;
  user_id: string;
  workspace_id: string | null;
  target_url: string;
  mode: RemediationMode;
  status: PipelineRunStatus;
  audit_id: string | null;
  scoring_result: ScoringResult | null;
  classification_result: ClassificationResult | null;
  fixpacks: LevelledFixpack[];
  rescan_uplift: RescanUplift | null;
  created_at: string;
  updated_at: string;
}

/* ── Brand Mention Tracker ──────────────────────────────────────────────── */

export type MentionSentiment = 'positive' | 'negative' | 'neutral';

export interface BrandMentionRow {
  id?: string;
  source: string;
  url: string;
  title: string;
  snippet: string;
  sentiment?: MentionSentiment;
  detected_at: string;
}

export interface BrandMentionScanResponse {
  success: boolean;
  brand: string;
  domain: string;
  sources_checked: string[];
  /** Sources that could not be searched; each message is safe to show users. */
  sources_failed?: Array<{ source: string; message: string }>;
  mentions: BrandMentionRow[];
  scanned_at: string;
  persisted: number;
}

export interface BrandMentionHistoryResponse {
  success: boolean;
  mentions: BrandMentionRow[];
  total: number;
  source_breakdown: Array<{ source: string; count: number; latest?: string }>;
}

export interface BrandMentionTimelinePoint {
  date: string;
  count: number;
}

/* ── Mention KPI Dashboard ──────────────────────────────────────────────── */

export interface MentionKPIData {
  brand: string;
  volume: number;
  positive_count: number;
  negative_count: number;
  neutral_count: number;
  /** (positive - negative) / volume * 100, range -100..100 */
  net_sentiment_score: number;
  /** Composite 0–100: 40% NSS-normalised + 30% volume index + 30% source diversity */
  brand_health_score: number;
  source_count: number;
  top_sources: Array<{ source: string; count: number }>;
  computed_at: string;
}

/* ── Named Entity Recognition (NER) ────────────────────────────────────────── */

export type NEREntityType = 'ORG' | 'PRODUCT' | 'PERSON' | 'LOCATION' | 'BRAND';

export interface NEREntity {
  text: string;
  type: NEREntityType;
  /** Summed occurrences across all results in the run */
  total_count: number;
  /** Number of distinct results the entity appeared in */
  result_count: number;
  is_target_brand: boolean;
}

export interface NERRunSummary {
  run_id: string;
  entities: NEREntity[];
  total_unique_entities: number;
  org_count: number;
  product_count: number;
  person_count: number;
  location_count: number;
  /** Non-target ORG + PRODUCT entities co-mentioned alongside the brand */
  co_mentioned_count: number;
}
/* ========================= Dataset Pipeline (Audit-Verified) ========================= */

/** Vertical domain focus for high-value datasets */
export type DatasetVertical = 'ai_governance' | 'incident_response' | 'agentic_interaction' | 'citation_remediation' | 'ecommerce_visibility';

/** Pipeline stage an entry has reached */
export type DatasetEntryStage = 'ingested' | 'annotated' | 'synthesized' | 'audited';

/** Whether an entry is real (scraped) or synthetic (ML-generated edge case) */
export type DatasetEntryOrigin = 'real' | 'synthetic';

export const DATASET_VERTICALS: Readonly<Record<DatasetVertical, {
  name: string;
  description: string;
  primarySources: string[];
  schemaType: string;
}>> = {
  ai_governance: {
    name: 'AI Governance',
    description: 'AI-related torts, regulations, insurance acts, and compliance frameworks',
    primarySources: ['justia.com', 'law.cornell.edu', 'eur-lex.europa.eu'],
    schemaType: 'LegalDocument',
  },
  incident_response: {
    name: 'Incident Response',
    description: 'Annotated telemetry from data breaches and cybersecurity incidents',
    primarySources: ['nvd.nist.gov', 'cve.mitre.org', 'cisa.gov'],
    schemaType: 'SecurityIncident',
  },
  agentic_interaction: {
    name: 'Agentic Interaction',
    description: 'Logs of human-LLM interaction patterns for trust and verification research',
    primarySources: ['arxiv.org', 'dl.acm.org', 'openreview.net'],
    schemaType: 'InteractionLog',
  },
  citation_remediation: {
    name: 'Citation Remediation',
    description: 'Validated fixes for structured data, JSON-LD schema, entity clarity, and AI citation probability , seeded from production audit evidence',
    primarySources: ['schema.org', 'google.com/search/docs', 'aivis.biz'],
    schemaType: 'HowTo',
  },
  ecommerce_visibility: {
    name: 'E-commerce Visibility',
    description: 'Product-level AI visibility evidence, catalog quality, and citation-backed remediation outputs',
    primarySources: ['schema.org', 'shopify.dev', 'woocommerce.github.io', 'developers.etsy.com'],
    schemaType: 'Product',
  },
};

/** A single dataset entry with provenance + audit trail */
export interface DatasetEntry {
  id: string;
  /** Optional upstream audit id this entry was generated from */
  source_audit_id?: string | null;
  /** Per-audit deterministic key for deduplication */
  source_dedupe_key?: string | null;
  vertical: DatasetVertical;
  stage: DatasetEntryStage;
  origin: DatasetEntryOrigin;
  /** Source URL or identifier for provenance */
  source_url: string;
  /** Human-readable title */
  title: string;
  /** Raw extracted content */
  content: string;
  /** ML-applied labels (Contextual Integrity annotation) */
  labels: Record<string, string | number | boolean>;
  /** Ground-truth fix annotations from the ML auditor */
  ground_truth: Record<string, string | number | boolean> | null;
  /** SHA-256 verification hash of content + labels */
  audit_hash: string | null;
  /** JSON-LD provenance metadata */
  provenance_jsonld: Record<string, unknown> | null;
  /** Confidence score from the ML annotator (0-1) */
  confidence: number;
  /** Whether a human has reviewed this entry */
  human_reviewed: boolean;
  /** Tags for filtering */
  tags: string[];
  created_at: string;
  updated_at: string;
  // ── Visibility Layer (migration 025) ──────────────────────────────────────
  /** AiVIS Cite Ledger visibility score derived from live retrieval signals (0–100) */
  visibility_score?: number | null;
  /** Semantic drift index , measures meaning shift over time (0–1) */
  drift_index?: number | null;
  /** Probability this entry is cited by an LLM in the wild (0–1) */
  citation_probability?: number | null;
  /** Last time visibility was computed from live signals */
  last_visibility_update?: string | null;
  /** Forecast score before publication, derived from simulator runs (0-100) */
  prepub_visibility_score?: number | null;
  /** Last linked simulation record id */
  prepub_simulation_id?: string | null;
  /** Estimated visibility lift from recommendations */
  prepub_estimated_lift?: number | null;
  /** Latest simulator recommendations attached to entry */
  prepub_recommendations?: unknown;
  /** Timestamp of latest simulator execution */
  last_simulation_at?: string | null;
  /** ADWIN last drift timestamp for the live visibility signal */
  last_adwin_drift_at?: string | null;
  /** ADWIN window size stored with the latest visibility observation */
  adwin_window_size?: number | null;
  /** ADWIN mean citation rate for the latest observation window */
  adwin_mean?: number | null;
  /** ADWIN drift label for the latest observation */
  drift_type?: 'none' | 'abrupt' | 'gradual' | null;
  /** Semantic drift blended into visibility scoring */
  semantic_drift_index?: number | null;
  /** Live retrieval context that produced this entry's visibility score */
  retrieval_context?: {
    query: string;
    url: string;
    visibility_score: number;
    brag_confidence: number;
    model_id?: string;
  } | null;
  /** Optional hydrated relation from visibility_simulations */
  latestSimulation?: VisibilitySimulationResult;
}

export interface VisibilitySimulationResult {
  simulationId: string;
  overallScore: number;
  subScores: {
    citationProbability: number;
    semanticUniqueness: number;
    entityAuthority: number;
    crossPageCoherence: number;
    structuredReadiness: number;
  };
  queryCount: number;
  topGaps: Array<{
    query: string;
    citationRate: number;
    enginesMissing: string[];
    priority: 'critical' | 'high' | 'medium';
  }>;
  recommendations: Array<{
    action: string;
    targetSectionOrPage: string;
    expectedLift: number;
    rationale: string;
  }>;
  estimatedLift: number;
  rawTrace?: unknown;
  simulatedAt: string;
}

export interface VisibilitySimulationLink {
  id: string;
  dataset_entry_id: string;
  simulation_id: string;
  user_id: string;
  link_type: 'prepub_forecast' | 'post_remediation';
  created_at: string;
}

/** A live visibility observation linked to a dataset entry */
export interface DatasetVisibility {
  id: string;
  dataset_entry_id: string;
  user_id: string;
  visibility_score: number;
  drift_index: number;
  adwin_window_size?: number | null;
  adwin_mean?: number | null;
  last_adwin_drift_at?: string | null;
  drift_type?: 'none' | 'abrupt' | 'gradual' | null;
  semantic_drift_index?: number | null;
  brag_confidence: number;
  query_source: string;
  url: string;
  exposure_count: number;
  model_id?: string | null;
  supervisor_run_id?: string | null;
  last_seen: string;
  created_at: string;
}

/** A deterministic citation link from a dataset entry to a retrieval event */
export interface DatasetCitation {
  id: string;
  dataset_entry_id: string;
  user_id: string;
  retrieval_event_id: string;
  citation_hash: string;
  authority_weight: number;
  source_url: string;
  model_id?: string | null;
  vertical?: DatasetVertical | null;
  created_at: string;
}

/** Streaming visibility heat event for terminal UI */
export interface DatasetVisibilityHeatEvent {
  entry_id: string;
  title: string;
  vertical: DatasetVertical;
  visibility_score: number;
  prepub_visibility_score?: number;
  drift_index: number;
  adwin_window_size?: number;
  adwin_mean?: number;
  drift_type?: 'none' | 'abrupt' | 'gradual';
  semantic_drift_index?: number;
  citation_probability: number;
  answer_compression?: {
    semantic_fidelity: number;
    claim_survival_rate: number;
    entity_preservation_rate: number;
    specificity_survival_rate: number;
    citation_inclusion_lag: number;
    extraction_yield_score: number;
  };
  status: 'alive' | 'dead' | 'drifting';
  last_seen: string;
}

/** Summary of a dataset vertical's pipeline status */
export interface DatasetVerticalSummary {
  vertical: DatasetVertical;
  total_entries: number;
  by_stage: Record<DatasetEntryStage, number>;
  by_origin: Record<DatasetEntryOrigin, number>;
  audited_percentage: number;
  human_reviewed_count: number;
  avg_confidence: number;
  last_ingestion_at: string | null;
}

/** Request payload for ingesting new entries */
export interface DatasetIngestRequest {
  vertical: DatasetVertical;
  source_url: string;
  title?: string;
}

/** Request for generating synthetic edge cases */
export interface DatasetSynthesizeRequest {
  vertical: DatasetVertical;
  count: number;
  seed_entry_ids?: string[];
}

/** Audit proof attached to a verified entry */
export interface DatasetAuditProof {
  entry_id: string;
  audit_hash: string;
  algorithm: 'sha256';
  content_snapshot: string;
  labels_snapshot: string;
  provenance_jsonld: Record<string, unknown>;
  issued_at: string;
}

// ── Audit evidence ledger entry (written by intelligence engines) ────────────

/**
 * AuditEvidenceEntry , the canonical truth object.
 *
 * This is the ONLY valid shape for evidence written to the citation ledger.
 * Every engine output (citation_engine, trust_layer, entity_graph, ai_provider,
 * mention_tracker, serp_service) MUST produce an AuditEvidenceEntry before its
 * results may influence any score, report, or response.
 *
 * Invariant: No score, no claim, no recommendation may be surfaced unless it
 * is derived from an AuditEvidenceEntry row. This closes the hallucination surface.
 */
export interface AuditEvidenceEntry {
  // ── Auto-generated (excluded from create input) ──────────────────────────
  /** UUID primary key */
  id: string;
  /** SHA-256 of raw_evidence , immutable proof of capture */
  raw_evidence_hash: string;
  /** SHA-256(previous_hash + raw_evidence_hash) , chain link */
  ledger_hash: string;
  /** ISO 8601 , write-once, never updated */
  created_at: string;
  /** ISO 8601 , last status change only (not content) */
  updated_at: string;

  // ── Required on create ───────────────────────────────────────────────────
  /** Target URL this evidence was extracted from */
  url: string;
  /** audit_id from the audit store (foreign key) */
  audit_id: string;
  /** Which engine produced this entry */
  source_type:
  | 'citation_engine'
  | 'trust_layer'
  | 'entity_graph'
  | 'ai_provider'
  | 'mention_tracker'
  | 'serp_service'
  | 'rule_engine'
  | 'pdf'
  | 'image'
  | 'video'
  | 'audio'
  | 'ocr_text'
  | 'transcript';
  /** Engine-specific metadata (e.g. section heading, signal name) */
  source_metadata: Record<string, unknown>;
  /** Verbatim text or JSON that was observed , immutable after write */
  raw_evidence: string;
  /** Concise machine-readable signal label */
  extracted_signal: string;
  /** 0.0–1.0 score assigned by the engine */
  confidence_score: number;
  /** Human-readable explanation of how confidence was derived */
  confidence_basis: string;
  /** Plain-language interpretation of what this entry means for visibility */
  interpretation: string;
  /** Named entities referenced by this entry */
  entity_refs: Array<{ name: string; type: string }>;

  // ── Optional ─────────────────────────────────────────────────────────────
  /** Related finding IDs from other engines (cross-reference) */
  related_findings?: string[];
  /** Classification tags (e.g. 'trust_signal', 'citable_section') */
  tags: string[];
  /** Alias for confidence_score used by legacy consumers */
  confidence?: number;
  /** Alias for source_type used by legacy consumers */
  type?: string;
}

// ── Evidence ledger projection (claim -> evidence -> computation -> result) ──

export type EvidenceLedgerClaimType =
  | 'ENTITY_DETECTED'
  | 'ENTITY_MISSING'
  | 'ENTITY_DISTORTED'
  | 'CITATION_PRESENT'
  | 'CITATION_WEAK'
  | 'CITATION_MISSING'
  | 'STRUCTURE_PARSED'
  | 'SCORE_COMPONENT';

export interface EvidenceRef {
  type: 'source_chunk' | 'ai_chunk' | 'external_url';
  id: string;
  excerpt: string;
  location: string;
}

export interface ComputationTrace {
  similarityScore?: number;
  threshold?: number;
  matchType?:
  | 'direct'
  | 'missing'
  | 'semantic_miss'
  | 'weak'
  | 'distorted'
  | 'aggregate'
  | 'parsed';
  weightingFactors?: Record<string, number>;
  frequency?: number;
  authorityScore?: number;
}

export interface EvidenceLedgerEntry {
  id: string;
  scanId?: string | null;
  auditId?: string | null;
  entityId?: string | null;
  entityName?: string | null;
  claimType: EvidenceLedgerClaimType;
  claim: string;
  evidenceRefs: EvidenceRef[];
  computation: ComputationTrace;
  result: {
    status: 'pass' | 'fail' | 'partial';
    impactScore: number;
    /** Optional human-readable fix guidance attached to this ledger entry */
    recommendation?: string;
  };
  actionableFix?: {
    type: 'json_ld_patch' | 'html_refactor' | 'content_rewrite' | 'citation_enrichment';
    priority: 'high' | 'medium' | 'low';
    action: string;
    expectedGain: number;
    patch?: Record<string, unknown>;
  };
  confidence: number;
  timestamp: string;
}

export interface EvidenceLedgerEntitySummary {
  entityId: string;
  entityName: string;
  entryIds: string[];
  netImpactScore: number;
  strongestClaimType: EvidenceLedgerClaimType;
}

export interface EvidenceLedgerProjection {
  auditId: string;
  scanId?: string | null;
  url: string;
  generatedAt: string;
  entries: EvidenceLedgerEntry[];
  entities: EvidenceLedgerEntitySummary[];
  totals: {
    entryCount: number;
    evidenceCount: number;
    positiveImpact: number;
    negativeImpact: number;
    netImpact: number;
    claimTypeCounts: Partial<Record<EvidenceLedgerClaimType, number>>;
  };
}

// ── Public ledger view (redacted + verifiable) ─────────────────────────────

export type PublicLedgerRedactionLevel = 'strict' | 'balanced';

export interface PublicLedgerEntry {
  id: string;
  auditId: string;
  sourceType: AuditEvidenceEntry['source_type'];
  extractedSignal: string;
  confidenceScore: number;
  tags: string[];
  createdAt: string;
  redactedEvidence: {
    excerpt: string;
    sourceLocation: string;
    entityRefs: Array<{ name: string; type: string }>;
  };
  proof: {
    rawEvidenceHash: string;
    ledgerHash: string;
    previousLedgerHash: string | null;
    derivedLedgerHash: string;
    chainValid: boolean;
    algorithm: 'sha256';
  };
}

export interface PublicLedgerView {
  auditId: string;
  generatedAt: string;
  redactionLevel: PublicLedgerRedactionLevel;
  verification: {
    algorithm: 'sha256';
    chainValid: boolean;
    entriesVerified: number;
    latestLedgerHash: string | null;
  };
  totals: {
    entries: number;
    sourceTypeCounts: Partial<Record<AuditEvidenceEntry['source_type'], number>>;
    averageConfidence: number;
  };
  entries: PublicLedgerEntry[];
}

// ── Streaming scan event types ──────────────────────────────────────────────

/**
 * Canonical source-type discriminator for cite ledger entries.
 * Matches the scoring layers in the citation engine.
 */
export type CiteSourceType =
  | 'crawl'
  | 'semantic'
  | 'authority'
  | 'entity'
  | 'pdf'
  | 'image'
  | 'video'
  | 'audio'
  | 'ocr_text'
  | 'transcript';

/** A single cite-ledger entry streamed during a live scan */
export interface CiteEntry {
  /** Stable hash ID: sha1(evidence_key + ':' + source) */
  id: string;
  /** Raw signal text extracted from the page */
  raw_evidence: string;
  /** Human-readable signal interpretation */
  extracted_signal: string;
  /** Normalised evidence key (e.g. 'schema_org', 'meta_description') */
  evidence_key: string;
  /** Unix ms timestamp when this cite was extracted */
  timestamp: number;
  /**
   * Reliability score produced by the citation filter (0.0–1.0).
   * Measures structural stability of the evidence element.
   * Only entries scoring ≥ CITATION_THRESHOLD (0.98) receive a citation_handle.
   */
  reliability_score: number;
  /**
   * Citation Handle , sha256(evidence_key + source + stable_value + html_hash).
   * Present only when reliability_score ≥ 0.98.
   * Resolves back to the original rendered HTML snapshot for full auditability.
   */
  citation_handle: string | null;
  /**
   * SHA-256 of the raw HTML at capture time.
   * Immutable upstream anchor , ties the cite to a specific page render.
   */
  source_html_hash: string;

  // ── Compatibility shims for ledger store consumers ──────────────────────
  /** Which scoring layer produced this cite. */
  source_type?: CiteSourceType;
  /** Alias for reliability_score; normalised 0–1 confidence value. */
  confidence_score?: number;
  /** Alias for reliability_score used by debug/observability consumers. */
  confidence?: number;
  /** Origin identifier (engine name, URL fragment, or source label). */
  source?: string;
  /** ISO timestamp when this cite was created (display only). */
  created_at?: string;
  /** Ledger chain hash for this cite entry. */
  ledger_hash?: string;
}

/** Result shape returned by the citation filter for a single evidence item */
export interface CitationFilterResult {
  cite: CiteEntry;
  /** true = passed threshold, emitted to stream; false = rejected */
  accepted: boolean;
  /** Reason for rejection, when accepted === false */
  rejection_reason?: string;
  /** Individual penalty breakdown for observability */
  score_breakdown: {
    base: number;
    volatility_penalty: number;
    structure_bonus: number;
    delta_correction: number;
    final: number;
  };
}
/* ========================= Supervisor Audit Trail (Immutable) ========================= */

/**
 * Supervisor event types for the immutable audit trail.
 * These represent significant decisions or state changes made by the LAMs Supervisor.
 */
export type SupervisorAuditEventType =
  | 'SCAN_STARTED'
  | 'SCAN_COMPLETED'
  | 'SCAN_FAILED'
  | 'BRAG_VALIDATION_PASSED'
  | 'BRAG_VALIDATION_FAILED'
  | 'LEDGER_COMMIT'
  | 'RECOMMENDATION_GENERATED'
  | 'AUTO_FIX_APPLIED'
  | 'DRIFT_DETECTED'
  | 'SUPERVISOR_DECISION'
  | 'PIPELINE_STAGE_TRANSITION'
  | 'EVIDENCE_ANCHOR_CREATED';

/**
 * Immutable supervisor audit trail entry.
 * Written to `supervisor_audit_log` table.
 * Never updated or deleted — the hash chain is the proof.
 */
export interface SupervisorAuditEntry {
  /** UUID primary key */
  id: string;

  /** Links this event to a specific audit/scan */
  scan_id: string;

  /** User who triggered the action (or system if automated) */
  user_id: string;

  /** Type of supervisor event */
  event_type: SupervisorAuditEventType;

  /** The actual event payload (structured data) */
  payload: Record<string, unknown>;

  /** SHA-256 hash of the serialized payload (integrity) */
  payload_hash: string;

  /** SHA-256 of the previous entry's full record (hash chain).
   *  Genesis entry uses 64 zeroes: "0000000000000000000000000000000000000000000000000000000000000000"
   */
  previous_hash: string;

  /** Full chain hash = SHA-256(previous_hash + payload_hash) */
  chain_hash: string;

  /** ISO 8601 timestamp when the entry was created */
  created_at: string;

  /** Optional: which agent / supervisor component emitted this */
  source_component?: string;

  /** Optional: human-readable note for investigation */
  note?: string;
}

/** Lightweight version for reads / API responses (excludes large payload) */
export interface SupervisorAuditEntrySummary {
  id: string;
  scan_id: string;
  user_id: string;
  event_type: SupervisorAuditEventType;
  created_at: string;
  source_component?: string;
  note?: string;
  has_payload: boolean;
}
/** A named entity reference streamed during entity extraction */
export interface EntityRef {
  name: string;
  /** SSFF family: 'source' | 'signal' | 'fact' | 'relationship' */
  type: string;
  confidence: number;
}

// ─── Citation Causality Graph ────────────────────────────────────────────────

/**
 * The causal tier a node belongs to in the citation causality graph.
 * Flows left-to-right: STRUCTURE → ENTITY → RETRIEVAL/TRUST → OUTCOME
 */
export type CausalityNodeType = 'STRUCTURE' | 'ENTITY' | 'RETRIEVAL' | 'TRUST' | 'OUTCOME';

/** A single node in the citation causality graph. */
export interface CausalityNode {
  id: string;
  type: CausalityNodeType;
  /** Human-readable label shown on the graph terminal */
  label: string;
  /** Normalized 0–1 influence score for this node */
  score: number;
  /** Set only for OUTCOME nodes , the AI model name */
  model?: string;
  /** Optional evidence ID (BRAG-XXXX format) linking to specific evidence artifact */
  evidenceId?: string;
  /** Citation lift contribution (e.g., +12% or +0.12) for causal nodes */
  citationLift?: number;
}

/**
 * Semantic edge type for citation causality graphs.
 * Distinguishes causal from structural from dependency relationships.
 */
export type CausalityEdgeType =
  | 'causal_positive'       // A directly improves B's citation probability
  | 'causal_negative'       // A suppresses B's citation probability
  | 'correlational'         // A and B co-occur but causality is unverified
  | 'structural'            // A is a structural prerequisite for B (e.g. crawl→schema)
  | 'retrieval_dependency'  // B cannot be extracted without A being present
  | 'entity_dependency';    // B's entity resolution depends on A's signal

/** A directed causal edge connecting two nodes in the citation causality graph. */
export interface CausalityEdge {
  source: string;
  target: string;
  /** Magnitude of causal pressure (0–1) */
  influence: number;
  /** Whether this edge increases (+) or decreases (−) citation probability */
  direction: 'positive' | 'negative';
  /** Model confidence in this edge (0–1) */
  confidence: number;
  /** Set for model-specific edges targeting OUTCOME nodes */
  model?: string;
  /** Semantic relationship type — distinguishes causal from structural/dependency edges */
  edgeType?: CausalityEdgeType;
  /** Evidence IDs (BRAG-XXXX or grounded finding evidenceKeys) anchoring this edge */
  evidenceRefs?: string[];
}

/** Complete citation causality graph , nodes + directed causal edges. */
export interface CausalityGraph {
  nodes: CausalityNode[];
  edges: CausalityEdge[];
}

/**
 * Grounded audit layer DTOs , deterministic, target-specific findings produced
 * by server/src/services/audit/grounding. Every clause is interpolated from the
 * target's real scrape, so findings can never describe AiVIS for a foreign target.
 */
export interface GroundedFinding {
  dimension: string;
  dimensionLabel: string;
  weight: number;
  status: 'present' | 'partial' | 'missing';
  /** Specific, value-bearing, target-grounded sentence. */
  statement: string;
  /** Evidence keys anchoring this finding (present in the run). */
  evidenceKeys: string[];
  /** Real extracted values for UI detail + validation. */
  values: Record<string, unknown>;
}

export interface GroundingValidation {
  valid: boolean;
  targetHost: string;
  isSelfTarget: boolean;
  /** True when a foreign-target narrative leaked AiVIS self-references. */
  contaminationFlag: boolean;
  matchedSelfTokens: string[];
  /** Which AI-policy/discovery files were actually evaluated. */
  checkedFiles: Record<string, boolean>;
  findingCount: number;
  anchoredFindingCount: number;
  warnings: string[];
  errors: string[];
}

// ─── Interpretation Model (single canonical transformation layer) ───────────
//
// Computed server-side once from ScanResult + ScoreSnapshot + AnalysisResponse.
// UI components consume ONLY this model — no client-side re-derivation.

/** A field-level evidence anchor binding a RadarAxisScore value to its source data. */
export interface InterpretationEvidenceRef {
  /** Dotted path to the source field in AnalysisResponse (e.g. "avs.pillars.authority.normalizedScore") */
  field: string;
  /** Actual observed value at that field */
  value: string | number | boolean | null;
  /** Links to a grounded_findings evidenceKey or BRAG evidence ID when applicable */
  evidenceKey?: string;
}

/** A single axis of the 8-family interpretation failure radar. */
export interface RadarAxisScore {
  key: string;
  label: string;
  shortLabel: string;
  /** Derived 0–100 score for this axis */
  value: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  /** Null when score ≥ 65 (no failure class) */
  failureClass: string | null;
  /** All field-level observations used to compute value — REQUIRED, non-empty */
  evidence: InterpretationEvidenceRef[];
  /** Deterministic formula reference string (for reproducibility audit trail) */
  computation: string;
  /** Human-readable evidence summary for display */
  evidenceSummary: string;
}

/**
 * Canonical server-generated interpretation of a single audit.
 * This is the ONLY place 8-family scoring is derived.
 * Frontend renders this model verbatim — no recomputation.
 */
export interface InterpretationModel {
  audit_id: string;
  url: string;
  computed_at: string;    // ISO 8601
  schema_version: '1.0';
  /** 8 interpretation failure families in deterministic order */
  radar: RadarAxisScore[];
  /** Mean of all radar values (0–100) */
  overall_score: number;
  overall_grade: 'A' | 'B' | 'C' | 'D' | 'F';
  /** Count of families with grade D or F */
  critical_count: number;
}

// ─── Model-Specific Citation Analysis ──────────────────────────────────────

export interface ModelCitationGap {
  label: string;
  severity: 'critical' | 'high' | 'medium';
  remediation: string;
}

export interface ModelCitationResult {
  model: 'chatgpt' | 'perplexity' | 'claude' | 'google_ai';
  name: string;
  /** How this model retrieves/cites (plain language). */
  retrieval: string;
  /** 0-100 model-specific citation readiness, from real page evidence. */
  score: number;
  crawlerAccess: 'allowed' | 'blocked' | 'unknown';
  strengths: string[];
  gaps: ModelCitationGap[];
}

// ─── Live Competitor Comparison ────────────────────────────────────────────

export interface LiveComparisonSite {
  url: string;
  host: string;
  ok: boolean;
  visibilityScore: number;
  entityClarity: number;
  schemaTypes: number;
  hasOrganization: boolean;
  sameAsCount: number;
  hasLlmsTxt: boolean;
  hasAiTxt: boolean;
  hasRobots: boolean;
  error?: string;
}

export interface LiveComparisonRow {
  feature: string;
  /** Display value per site, index 0 = your site, then competitors in order. */
  values: string[];
  /** Index of the winning site, or -1 for a tie/none. */
  winnerIndex: number;
  /** Plain-language, actionable tip. */
  tip: string;
}

export interface LiveComparisonResult {
  yourSite: LiveComparisonSite;
  competitors: LiveComparisonSite[];
  rows: LiveComparisonRow[];
  insights: string;
}

// ── Full Domain / Full Website Audit ──────────────────────────────────────

export type DomainAuditStatus =
  | 'discovering'
  | 'scanning'
  | 'aggregating'
  | 'complete'
  | 'failed';

export interface DomainAuditOptions {
  /** Max pages to scan (tier-capped server-side). */
  maxPages?: number;
  /** Max crawl depth from the root. */
  maxDepth?: number;
}

export interface DomainAuditPageResult {
  url: string;
  depth: number;
  isHomepage: boolean;
  weight: number;
  status: 'queued' | 'scanned' | 'failed';
  score: number | null;
  entityClarity: number | null;
  /** Grounded, value-bearing findings for this page (GroundedFinding shape). */
  findings: GroundedFinding[];
  error?: string | null;
}
export const CITATION_LEVELS = ["high", "medium", "low", "unknown"] as const;

export type CitationLevel = typeof CITATION_LEVELS[number];

export interface CitationStrength {
  domain: string;
  strength: CitationLevel;
  notes?: string;
}
export interface DomainEntityConsistency {
  /** Distinct brand/entity names seen across pages (lower = more consistent). */
  brandNames: string[];
  /** Distinct Organization @id values found. */
  organizationIds: string[];
  /** Pages exposing Organization schema / sameAs. */
  pagesWithOrganization: number;
  pagesWithSameAs: number;
  /** 0–100: how consistent the entity identity is across the site. */
  consistencyScore: number;
  issues: string[];
}

export interface DomainAuditSummary {
  rootUrl: string;
  rootHost: string;
  siteScore: number;
  entityResolutionScore: number;
  pagesScanned: number;
  /** Per-page readiness for the heatmap. */
  heatmap: Array<{ url: string; score: number; status: 'ready' | 'partial' | 'weak'; isHomepage: boolean }>;
  entityConsistency: DomainEntityConsistency;
  /** Plain-language executive summary. */
  executiveSummary: string;
  /** Best-effort external brand-mention signals (non-fatal; absent if unavailable). */
  externalMentions?: {
    brandName: string;
    platforms: Array<{ platform: string; found: boolean; count: number; topUrl?: string; note?: string }>;
    recommendations: string[];
  };
  /** Site-level prioritized remediation, simplest language. */
  remediation: Array<{
    priority: 'critical' | 'high' | 'medium';
    title: string;
    detail: string;
    pages: string[];
    /** The CITE LEDGER dimension this fix targets (when applicable). */
    dimension?: string;
    /** Real, copy-paste fix snippet for this gap. */
    fix?: { language: string; filename: string; code: string };
  }>;
}

export interface DomainAuditRun {
  id: string;
  rootUrl: string;
  rootHost: string;
  status: DomainAuditStatus;
  maxPages: number;
  maxDepth: number;
  discoveredCount: number;
  scannedCount: number;
  siteScore: number | null;
  entityResolutionScore: number | null;
  summary: DomainAuditSummary | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  pages?: DomainAuditPageResult[];
}

/** Final scan summary included with SCAN_COMPLETED */
export interface ScanSummary {
  url: string;
  score: number;
  layer_scores?: {
    crawl: number;
    semantic: number;
    authority: number;
    interpretation: number;
  };
  cite_count: number;
  entity_count: number;
  processing_ms: number;
  /** Pre-built preview result for the result card */
  status_line: string;
  findings: string[];
  recommendation: string;
  hard_blockers: string[];
  scanned_at: string;
  /** Probabilistic citation-readiness rank appended after deterministic scoring */
  citation_model_rank?: {
    ledgerScore: number;
    trustScore: number;
    retrievalScore: number;
    citationProbability: number;
    stabilityScore: number;
    finalModelRank: number;
    grade: string;
    eligibleForCitation: boolean;
  };
  /** Citation causality graph: CAUSE → RETRIEVAL → TRUST → OUTCOME */
  causality_graph?: CausalityGraph;
  /** Structured business identity card derived from JSON-LD, OG tags, and headings */
  business_identity?: {
    name: string;
    description: string;
    category: string;
    logo: string | null;
    url: string;
    social_profiles: string[];
    tagline: string | null;
    founded_year: number | null;
    pricing_page: string | null;
    about_page: string | null;
    features: string[];
    schema_types: string[];
    is_spa: boolean;
    spa_framework: string[];
    js_dependency_score: number;
    hydration_delta: number;
  };
  /** Crawl-discovered navigation endpoints for deeper multi-page audits */
  navigation_urls?: {
    about: string | null;
    pricing: string | null;
    docs: string | null;
    api: string | null;
    blog: string | null;
    contact: string | null;
    features: string | null;
    login: string | null;
    signup: string | null;
    legal: string | null;
    all_discovered: string[];
    missing_priority_paths: string[];
    discovery_source: {
      internal_anchor_count: number;
      sitemap_url_count: number;
    };
  };
  /** Inline visibility gaps derived from scrape + scoring (no deep pipeline required) */
  gaps?: Array<{
    gap_type: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    description: string;
    estimated_uplift: number;
    fix_hint: string;
  }>;
  /** Total number of detected visibility gaps */
  gap_count?: number;
  /** Number of gaps with severity = critical */
  critical_gap_count?: number;
  /** Actual entity names extracted from structured data (vs generic family labels) */
  entity_names?: string[];
  /** Grounded layer , deterministic, value-bearing narrative built from real evidence */
  grounded_summary?: string;
  /** Grounded layer , per-dimension, target-specific findings */
  grounded_findings?: GroundedFinding[];
  /** Grounded layer , anti-contamination + evidence-anchoring verdict */
  grounding_validation?: GroundingValidation;
}

/** Deterministic stage machine for live scan replay */
export type PipelineScanStage =
  | 'ingesting'
  | 'chunking'
  | 'chunked'
  | 'embedding'
  | 'entity_resolving'
  | 'entity_resolved'
  | 'claim_writing'
  | 'edge_building'
  | 'edge_generation'
  | 'scoring'
  | 'complete'
  | 'ingestion_complete'
  | 'ingestion_failed'
  | 'error';

/** Discriminated union of all events emitted over the SSE stream */
export type ScanEvent =
  | { type: 'SCAN_STARTED'; url: string; ts: number }
  | {
    type: 'scan:progress';
    step: string;
    percent: number;
    stage: PipelineScanStage;
    timestamp: number;
  }
  | {
    type: 'PIPELINE_STAGE';
    stage: PipelineScanStage;
    progress?: number;
    payload?: Record<string, unknown>;
    timestamp: number;
  }
  | { type: 'HTML_FETCHED'; bytes: number }
  | { type: 'DOM_PARSED'; nodes: number }
  | { type: 'CITE_FOUND'; cite: CiteEntry }
  | { type: 'cite:add'; cite: CiteEntry }
  | { type: 'ENTITY_EXTRACTED'; entity: EntityRef }
  | { type: 'INTERPRETATION'; message: string; cite_ids: string[] }
  | { type: 'issue:add'; issue: { id: string; fingerprint: string; citeRefs: string[]; severity: 'critical' | 'high' | 'medium' | 'low'; category: string } }
  | { type: 'fix:add'; fix: { id: string; fixArtifactId: string; issueFingerprint: string; citeRefs: string[]; patchType: 'content_addition' | 'schema_markup' | 'meta_update' | 'redirect' | 'canonical'; patchContent: string; targetUrl: string; prUrl?: string } }
  | { type: 'SCORE_UPDATED'; layer: 'crawl' | 'semantic' | 'authority' | 'interpretation'; value: number }
  | {
    type: 'score:update';
    layer: 'crawl' | 'semantic' | 'authority' | 'interpretation';
    value: number;
    citeRefs: string[];
    refs: { crawl: string[]; semantic: string[]; authority: string[]; interpretation: string[] };
  }
  | { type: 'ERROR'; stage: string; message: string }
  | { type: 'SCAN_COMPLETED'; summary: ScanSummary };

// ─── Citation Heatmap ─────────────────────────────────────────────────────────

/**
 * The four AI engines tested by the citation pipeline.
 * Matches the `platform` column values in citation_results.
 */
export type CitationEngine = 'chatgpt' | 'perplexity' | 'claude' | 'google_ai';

export const CITATION_ENGINES: CitationEngine[] = ['chatgpt', 'perplexity', 'claude', 'google_ai'];

/**
 * One cell in the Query × Engine surface.
 * Derived strictly from citation_results rows , no client-side computation.
 */
export interface HeatmapCell {
  engine: CitationEngine;
  /** Whether the entity was cited at least once for this query by this engine */
  cited: boolean;
  /** Number of times cited across all tests for this (query, engine) pair */
  citationCount: number;
  /** 0–100 confidence derived from mention_quality_score average */
  confidence: number;
  /** ISO timestamp of most recent positive citation */
  lastSeenAt: string | null;
  /** Representative excerpt from the most recent citation */
  excerpt: string | null;
}

/**
 * Corrective action tied to a dark or dim cell.
 * Generated server-side from gap analysis , never fabricated.
 */
export interface HeatmapGapAction {
  query: string;
  issue: 'no_citation' | 'weak_citation';
  cause: string;
  fix: string;
  expectedImpact: string;
}

/**
 * One row in the heatmap: one query across all four engines.
 */
export interface HeatmapRow {
  query: string;
  cells: HeatmapCell[];
  totalCitations: number;
  /** 0–1 fraction of engines that cited this entity for this query */
  visibilityProbability: number;
  /** Non-null for any row where visibilityProbability < 1 */
  gapAction: HeatmapGapAction | null;
}

/**
 * Change detected between the current and previous citation test.
 */
export interface HeatmapDelta {
  query: string;
  engine: CitationEngine;
  change: 'gained' | 'lost';
}

/**
 * Full Query × Engine × Citation Probability surface for one entity.
 * This is the ONLY valid representation of citation state.
 */
export interface HeatmapSurface {
  entity: string;
  url: string;
  rows: HeatmapRow[];
  generatedAt: string;
  /** Changes detected vs the previous citation test for this URL */
  deltas: HeatmapDelta[];
  totalCited: number;
  totalQueries: number;
}

/* ── Live LLM Tracker ───────────────────────────────────────────────────────
 *
 * A clickgiant-style per-prompt × engine tracking table built strictly from
 * citation_results + visibility_events. Each row is one prompt measured on one
 * AI engine, surfacing rank, sentiment, visibility, the brands the engine named,
 * and the sources it cited. No fabrication — every field is derived from stored
 * measurement rows.
 * ────────────────────────────────────────────────────────────────────────── */

export type TrackerSentiment = 'positive' | 'neutral' | 'negative' | 'absent';

export interface LlmTrackerRow {
  /** The prompt/query that was measured */
  prompt: string;
  /** Which AI engine answered */
  engine: CitationEngine;
  /** Whether the tracked entity was cited/mentioned in the answer */
  cited: boolean;
  /** Best (lowest) position the entity held in the answer; null when uncited */
  rank: number | null;
  /** Deterministic heuristic sentiment of the answer toward the entity */
  sentiment: TrackerSentiment;
  /** 0–100 visibility/confidence for this prompt+engine pair */
  visibility: number;
  /** Brands/competitors the engine named for this prompt, most frequent first */
  topBrands: string[];
  /** Count of distinct brands the engine named */
  brandCount: number;
  /** Sources (domains/URLs) the engine cited for this prompt */
  topSources: string[];
  /** Most recent representative excerpt */
  excerpt: string | null;
  /** Movement vs the previous test for this pair */
  movement: 'gained' | 'lost' | 'stable';
}

export interface LlmTrackerSurface {
  entity: string;
  url: string;
  rows: LlmTrackerRow[];
  generatedAt: string;
  /** Distinct prompts tracked */
  totalPrompts: number;
  /** Rows where the entity was cited */
  citedRows: number;
  /** Mean visibility across all rows (0–100) */
  meanVisibility: number;
  /** Engines covered, in display order */
  engines: CitationEngine[];
  /** Whether any data was available (false → never run a citation test) */
  hasData: boolean;
}

/* ── Probabilistic Claim Engine ─────────────────────────────────────────────
 *
 * The claim engine treats disagreement as signal tension, not failure.
 * Every factual assertion (from AI models, SERP, scrape, etc.) reduces to an
 * atomic Claim. Claims are grouped into clusters by subject + predicate, then
 * resolved probabilistically via softmax , contradictions degrade certainty
 * rather than collapsing the entire output to zero.
 *
 * Pipeline:
 *   raw signals → Claim[] → normalize → ClaimCluster[] → ConflictGraph →
 *   aggregate + penalty → softmax → ClaimResolution[] → composite_score
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Atomic claim , the fundamental unit of the probabilistic scoring model.
 * Every factual assertion about an entity must reduce to this shape before
 * entering the conflict resolution pipeline.
 */
export interface Claim {
  id: string;
  /** Canonical entity identifier (after alias deduplication) */
  subject: string;
  /** Normalized predicate key (after synonym mapping) */
  predicate: string;
  /** Normalized value (after format canonicalization) */
  object: string | number | boolean;
  valueType: 'string' | 'number' | 'boolean';
  /** Extraction confidence 0–1 as reported by the producing engine */
  confidence: number;
  source: {
    url: string;
    /** 0–1, normalized from domain authority signals */
    domainAuthority: number;
    /** 0–1, 1 = very recent, 0 = very old or unknown */
    freshness: number;
  };
  evidence: {
    /** Verbatim text where the claim was found */
    text: string;
    /** Character offsets [start, end] in the source document */
    position: [number, number];
    /** How the value was derived , affects evidenceQuality weight */
    matchType: 'exact' | 'fuzzy' | 'inferred';
  };
}

/* ── Brand Integrity Protection System ──────────────────────────────────────
 *
 * Real-time detection and remediation of brand threats in AI-generated content:
 * - Hallucinations (false claims about your brand)
 * - Misattributions (your content cited under competitor names)
 * - Citation absence (you should be cited but are not)
 * - Competitor displacement (competitors gaining your citation slots)
 * - Entity drift (score/presence decay)
 * - Schema corruption (structured data degradation)
 * - Crawl blocks (AI crawler suddenly blocked)
 * ────────────────────────────────────────────────────────────────────────── */

export type ThreatType =
  | 'CITATION_ABSENCE'        // you should be cited, you are not
  | 'MISATTRIBUTION'          // your content cited under competitor name
  | 'HALLUCINATION'           // AI saying false things about your brand
  | 'COMPETITOR_DISPLACEMENT' // competitor gaining your citation slots
  | 'ENTITY_DRIFT'            // your score/presence decaying
  | 'CRAWL_BLOCK'             // AI crawler suddenly blocked
  | 'SCHEMA_CORRUPTION'       // structured data degraded
  | 'CANONICAL_CONFLICT';     // URL canonicalization broken

export type ThreatSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type FactCategory =
  | 'founding_date'
  | 'founder_name'
  | 'product_description'
  | 'pricing'
  | 'feature_capability'
  | 'company_identity'
  | 'methodology';

export interface CanonicalFact {
  claim: string;           // "AiVIS Cite Ledger was founded in 2026"
  category: FactCategory;
  verifiedAt: string;      // ISO timestamp
  sourceUrl: string;       // canonical page that proves it
  bragId: string;          // evidence ID from citation_ledger
}

export interface BrandConfig {
  userId: string;
  brandId: string;
  brandTerms: string[];
  canonicalUrl: string;
  canonicalFacts: CanonicalFact[];
}

export interface DriftScoreResult {
  score: number;           // 0–1, fraction of facts contradicted
  claims: string[];        // drifted/contradicted claims
  corrections: string[];   // correct versions of the claims
}

export interface BrandThreat {
  id: string;              // UUID
  type: ThreatType;
  severity: ThreatSeverity;
  evidence: string;        // verbatim evidence snippet
  affectedModels: string[]; // ['gpt-4', 'claude-3', etc.]
  remediationPath: string; // step-by-step fix guidance
  estimatedImpact: number; // projected score points lost
  autoRemediable: boolean; // can Score Fix address this
  bragId: string;          // link to BRAG for audit trail
  detectedAt: string;      // ISO timestamp
  resolvedAt?: string;
  resolutionMethod?: string;
}

export interface IntegrityReport {
  threats: BrandThreat[];
  timestamp: string;       // ISO timestamp
  integrity_score?: number; // 0–100 overall brand integrity
}

export interface BrandIntegrityConfig {
  id: string;              // UUID
  userId: string;
  monitoringEnabled: boolean;
  checkIntervalMinutes: number;
  nextCheckAt: string;     // ISO timestamp
  lastReport: IntegrityReport | null;
  canonicalFacts: CanonicalFact[];
  alertChannels: string[]; // ['email', 'webhook', etc.]
}

/**
 * A cluster of claims about the same subject + predicate combination.
 * Conflict detection and resolution operate at cluster granularity.
 */
export interface ClaimCluster {
  subject: string;
  predicate: string;
  claims: Claim[];
}

/** Directed edge in the conflict graph , both endpoints are Claim ids */
export interface ConflictEdge {
  a: string;
  b: string;
}

/** Mini conflict graph for a single cluster */
export interface ClaimConflictGraph {
  nodes: Claim[];
  edges: ConflictEdge[];
}

/**
 * A candidate value with its posterior probability after softmax resolution.
 * All candidates for a single cluster sum to 1.0.
 */
export interface ResolutionCandidate {
  value: string;
  /** Posterior probability after softmax normalization (0–1) */
  probability: number;
  /** Raw accumulated support score before normalization */
  support: number;
  /** Values this candidate is in direct conflict with */
  conflictsWith: string[];
}

/**
 * Resolution status thresholds applied to the top candidate probability:
 *   VERIFIED       , probability ≥ 0.75
 *   DEGRADED       , probability 0.40–0.75
 *   CONTRADICTORY  , probability < 0.40 with high spread across candidates
 */
export type ResolutionStatus = 'VERIFIED' | 'DEGRADED' | 'CONTRADICTORY';

/**
 * Full probabilistic resolution for a single subject + predicate cluster.
 * Candidates are sorted descending by probability.
 */
export interface ClaimResolution {
  subject: string;
  predicate: string;
  candidates: ResolutionCandidate[];
  status: ResolutionStatus;
}

/**
 * The final output of the claim conflict resolver for a complete analysis run.
 * Composite score never collapses to zero on contradiction , degraded certainty
 * is preserved and surfaced through status_summary.
 */
export interface ClaimResolutionResult {
  /** ISO timestamp when resolution was computed */
  resolved_at: string;
  resolutions: ClaimResolution[];
  /**
   * Probabilistic visibility composite score (0–100).
   * Derived from top-candidate probabilities weighted by resolution status.
   * Contradictions reduce certainty, they do not destroy output.
   */
  composite_score: number;
  /** Distribution of clusters by status */
  status_summary: {
    verified: number;
    degraded: number;
    contradictory: number;
  };
  /** True when at least one CONTRADICTORY cluster was detected */
  has_contradictions: boolean;
}

// ─── AI Answer Simulation Engine ─────────────────────────────────────────────
// Predicts how AI answer engines would respond to queries about this entity,
// tracking which entities they use, what's missing, and cross-model overlap.
// This produces the AI Visibility Probability (AVP) metric.

/** Per-model simulation output */
export interface ModelSimulationOutput {
  /** Whether this model execution produced a usable response */
  status: 'ok' | 'error';
  /** The answer text generated by this model for the query */
  answer: string;
  /** Entities identified in the model's answer */
  entities_used: string[];
  /** Target entities that were missing from the model's answer */
  missing_entities: string[];
  /**
   * 0–1 score: how far the model's answer deviates from the truth graph.
   * 0 = no distortion, 1 = complete hallucination / displacement.
   */
  distortion_score: number;
  /** Whether the primary entity was cited by name */
  entity_cited: boolean;
  /** Source URLs cited inline by the model (if any) */
  cited_sources: string[];
  /** Present only when the provider call failed or returned unusable output */
  error_reason?: string;
}

/** Full simulation result across all models for a single query */
export interface QuerySimulationResult {
  /** The query used to probe AI answer engines */
  query: string;
  /** ISO timestamp when simulation was run */
  simulated_at: string;
  /** Whether all, some, or none of the model calls succeeded */
  execution_status: 'complete' | 'partial' | 'failed';
  /** Model calls attempted for this query */
  attempted_models: number;
  /** Model calls that returned usable outputs */
  successful_models: number;
  /** Model calls that failed or returned unusable outputs */
  failed_models: number;
  /** Per-model outputs keyed by model label */
  models: Record<string, ModelSimulationOutput>;
  /**
   * Fraction of models (0–1) that mentioned the same top entities.
   * High overlap = consistent entity presence; low = fragmented.
   */
  cross_model_overlap: number;
  /**
   * AI Visibility Probability (AVP) , 0–1.
   * Fraction of models that cited the primary entity, weighted by distortion.
   * This is the core metric: what is the probability that an AI answer engine
   * will include this entity in response to a relevant query?
   */
  citation_probability: number;
  /**
   * Derived visibility score 0–100.
   * Normalised from citation_probability and cross_model_overlap.
   */
  visibility_score: number;
}

/** Full simulation run across multiple queries */
export interface SimulationRunResult {
  /** The primary entity being simulated */
  primary_entity: string;
  /** The URL being analysed */
  url: string;
  /** scan_id this simulation is attached to (for ledger traceability) */
  scan_id: string | null;
  /** ISO timestamp */
  run_at: string;
  /** Per-query simulation outputs */
  queries: QuerySimulationResult[];
  /** Whether the full run completed, completed partially, or fully failed */
  execution_status: 'complete' | 'partial' | 'failed';
  /** Total model calls attempted across all queries */
  attempted_model_calls: number;
  /** Successful model calls across all queries */
  successful_model_calls: number;
  /** Failed model calls across all queries */
  failed_model_calls: number;
  /**
   * Aggregate AVP across all queries , the headline metric.
   * Average of per-query citation_probability values.
   */
  aggregate_avp: number;
  /**
   * Average cross-model overlap across all queries.
   * Low value = inconsistent entity representation across AI systems.
   */
  average_overlap: number;
  /**
   * Temporal drift delta: AVP change vs last known simulation for this URL.
   * null = no prior simulation exists.
   */
  avp_delta: number | null;
  /** Model labels used in this simulation run */
  models_used: string[];
}

// ─── Compatibility aliases & missing types ────────────────────────────────────

/** Alias for AuditEvidenceEntry (legacy import name used in some components) */
export type AuditEvidenceRecord = AuditEvidenceEntry;

/** Alias for AnalysisResponse (legacy import name used in some components) */
export type AuditResult = AnalysisResponse;

/**
 * CitationEvidence — evidence record from the citation test result API.
 * Returned by GET /api/citation-tests/:id/evidence.
 */
export interface CitationEvidence {
  id: string;
  test_id: string;
  query: string;
  engine: string;
  cited: boolean;
  excerpt?: string;
  confidence?: number;
  confidence_score?: number;
  source_url?: string;
  created_at: string;
  starred?: boolean;
  curated?: boolean;
}

/**
 * QueryPack — a saved bundle of queries for recurring citation testing.
 */
export interface QueryPack {
  id: string;
  user_id?: string;
  name: string;
  queries: string[];
  client_name?: string;
  description?: string;
  execution_count?: number;
  last_executed_at?: string;
  created_at?: string;
  updated_at?: string;
}

/**
 * RevCiteSuggestion — a reverse citation suggestion for improving citability.
 */
export interface RevCiteSuggestion {
  id: string;
  evidence_id: string;
  suggestion: string;
  rationale: string;
  impact_score?: number;
  created_at?: string;
  query?: string;
  expected_competition?: 'low' | 'medium' | 'high';
  intent_alignment?: number;
}

// ── Cite Ledger Proof Objects ──────────────────────────────────────────────────
//
// The cite ledger stores machine-verifiable proof objects that explain why
// something WOULD or WOULD NOT be cited by an AI system.
//
// Design invariant: every field must answer "why would an LLM cite this?"
// NEVER store raw SEO metrics, vague sentiment scores, or unstructured text
// blobs. Every field must contribute to a citation probability model.
//
// Six evidence classes cover the full citation causality graph:
//   structural → content parsing & chunking signals
//   entity     → named entity resolution & consistency
//   claim      → factual claim support & contradiction
//   retrieval  → query similarity & reranking position
//   trust      → freshness, redundancy, cross-source alignment
//   outcome    → verified per-model citation results

/** Structural Evidence , how well AI systems can parse and chunk this content */
export interface StructuralEvidence {
  type: 'structural';
  /** H1 nesting depth (1 = correct single H1, >1 = fragmented) */
  h1_depth: number;
  /** Average token count per semantic chunk boundary */
  avg_chunk_length: number;
  /** Whether Article or equivalent structured schema is present */
  has_article_schema: boolean;
  /** 0–1 clarity score derived from heading entropy */
  heading_clarity_score: number;
  /** Detected semantic chunk boundary markers (headings, paragraphs) */
  chunk_boundaries: string[];
  /** Sentence/paragraph density per 1000 chars */
  paragraph_density: number;
  /** All schema.org types detected (Article, FAQ, Product, etc.) */
  schema_types: string[];
  /** Whether content uses short, independently-verifiable atomic claims */
  has_atomic_claims: boolean;
  /** Number of internal anchor links (cross-page signal coherence) */
  internal_link_count: number;
}

/** Entity Evidence , named entity resolution quality and consistency */
export interface EntityEvidence {
  type: 'entity';
  /** Primary named entity this entry is anchored to */
  entity: string;
  /** 0–1 confidence that the entity resolves to a unique real-world referent */
  resolution_confidence: number;
  /** Known aliases (brand name variations, abbreviations, former names) */
  aliases: string[];
  /** 0–1 consistency of entity representation across multiple page contexts */
  consistency_score: number;
  /** 0–1 ambiguity (high = multiple distinct entities share this name) */
  ambiguity_score: number;
  /** 0–1 confidence from knowledge-graph cross-reference (Wikidata/DBpedia) */
  kg_resolution_confidence: number;
}

/** Claim Evidence , factual claim verifiability and support chain */
export interface ClaimEvidence {
  type: 'claim';
  /** The specific factual claim (verbatim or normalized) */
  claim: string;
  /** Whether at least one source supports this claim */
  supported: boolean;
  /** URLs or identifiers that support this claim */
  support_sources: string[];
  /** Whether support comes from an external independent source */
  external_support: boolean;
  /** Claims or sources that contradict or weaken this claim */
  contradiction_flags: string[];
  /** 0–1 confidence in claim support chain */
  confidence: number;
}

/** Retrieval Evidence , semantic retrieval signals from query-document matching */
export interface RetrievalEvidence {
  type: 'retrieval';
  /** The query used to probe retrieval */
  query: string;
  /** 0–1 cosine or semantic similarity between query and chunk */
  similarity_score: number;
  /** Ranking position after rerank (1 = top; higher = weaker) */
  rerank_position: number;
  /** 0–1 fraction of competing pages that share this content (dilution) */
  competitor_overlap: number;
}

/** Trust Evidence , freshness, redundancy, and cross-source alignment */
export interface TrustEvidence {
  type: 'trust';
  /** 0–1 freshness (1 = recently updated; 0 = stale/outdated) */
  freshness_score: number;
  /** 0–1 redundancy penalty (1 = highly unique; 0 = duplicated elsewhere) */
  redundancy_penalty: number;
  /** 0–1 agreement across independent sources (Wikipedia, news, official docs) */
  cross_source_alignment: number;
  /** Days since last meaningful content update (content-level, not HTTP header) */
  freshness_decay_days: number;
}

/** Citation Outcome , verified result from a specific AI model for a specific query */
export interface CitationOutcome {
  type: 'outcome';
  /** AI model identifier */
  model: 'gpt-5' | 'gpt-5-mini' | 'claude-sonnet' | 'claude-sonnet' | 'gemini' | 'perplexity' | string;
  /** The query that was asked */
  query: string;
  /** Whether this entity/URL was cited in the response */
  was_cited: boolean;
  /** How the content was cited */
  mode: 'paraphrased' | 'direct' | 'none';
  /** 1-indexed position in the AI answer context (null = not found) */
  context_rank: number | null;
  /** Unix epoch ms of this observation */
  timestamp: number;
}

/**
 * CiteLedgerProofEntry , the canonical simulation-grade proof object.
 *
 * Every entry must be re-runnable in a "what would this LLM do?" simulation.
 * Every field must contribute to a citation probability model.
 * Every outcome feeds back into scoring weights.
 *
 * content_hash is the idempotency key: re-running on identical content
 * MUST produce the same entry.
 */
export interface CiteLedgerProofEntry {
  /** UUID primary key */
  id: string;
  /** Tenant isolation ID (userId for non-agency; workspaceId for agency) */
  tenantId: string;
  /** Domain this entry belongs to */
  domainId: string;
  /** Semantic chunk identifier within the document */
  chunkId: string;
  /** SHA-256 of the chunk content , idempotency key, unique constraint */
  content_hash: string;
  /** Structural parsing signals */
  structural: StructuralEvidence;
  /** Primary entity resolution signals */
  entity: EntityEvidence;
  /** All factual claims extracted from this chunk */
  claims: ClaimEvidence[];
  /** Retrieval probe results (one per query variant tested) */
  retrieval: RetrievalEvidence[];
  /** Trust and freshness signals */
  trust: TrustEvidence;
  /** Verified citation outcome (null until a model probe is run) */
  outcome: CitationOutcome | null;
  meta: {
    /** Unix epoch ms of entry creation */
    created_at: number;
    /** AI model version used during extraction */
    model_version: string;
    /** Pipeline version that generated this entry */
    pipeline_version: string;
  };
}

/* ── Public benchmark types (shared by server service + client BenchmarksPage) ── */

/**
 * IQA-compliant stat label — every benchmark claim exposed publicly
 * carries sample size, methodology, and date range so consumers can
 * evaluate reproducibility. Mirrors OMB M-19-15 §3 pre-dissemination
 * review requirements for influential statistical information.
 */
export interface IQAStat {
  value: number | string;
  /** Human-readable unit or description of the value */
  unit: string;
  /** Number of data points the value is derived from */
  n: number;
  /** ISO-8601 date range of the sample */
  date_range: { from: string; to: string };
  /** Plain-English description of how the value was computed */
  methodology: string;
  /** Optional confidence level (0-1) if applicable */
  confidence?: number;
}

export interface FixOutcomeStudy {
  /** Total ScoreFix jobs with a completed rescan */
  sample_n: number;
  /** % of completed jobs where score_delta > 0 */
  pct_positive_delta: IQAStat;
  /** Average absolute score improvement across positive-delta jobs */
  avg_improvement_points: IQAStat;
  /** % of completed jobs where score improved 15+ points */
  pct_15plus_improvement: IQAStat;
  /** % of completed jobs where score improved 30+ points */
  pct_30plus_improvement: IQAStat;
  /** Median days from job creation to rescan completion */
  median_days_to_result: IQAStat;
  /** Score distribution: before vs after */
  before_distribution: Record<string, number>;
  after_distribution: Record<string, number>;
  /** Top 5 anonymised before/after examples (no PII) */
  examples: Array<{
    domain: string;
    score_before: number;
    score_after: number;
    delta: number;
    days_to_result: number;
  }>;
  /** ISO timestamp of the most recent included job */
  latest_job_at: string | null;
  /** IQA methodology statement */
  methodology: string;
}

export interface PublicBenchmarkPayload {
  success: true;
  benchmarks: {
    total_audits: number;
    avg_score: number;
    median_score: number;
    min_score: number;
    max_score: number;
    distribution: Record<string, number>;
    category_averages: Array<{ label: string; avg_score: number; sample_count: number }>;
    generated_at: string;
    source_breakdown: {
      audits_rows: number;
      cache_only_rows: number;
      imported_rows: number;
    };
    latest_audit_at: string | null;
    methodology: string;
    reliability: {
      avg_drift: number;
      high_drift_rows: number;
      legacy_normalized_rows: number;
    };
    /** Real before/after study from completed ScoreFix jobs */
    fix_outcome_study: FixOutcomeStudy | null;
  };
}

/** URL threat intelligence assessment from external provider scans. */
export interface UrlRiskAssessment {
  hostname: string;
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  risk_score: number;
  flags: string[];
  providers: {
    urlhaus?: { listed: boolean; threat?: string; tags?: string[]; error?: string };
    google_safe_browsing?: {
      listed: boolean;
      skipped?: boolean | string;
      threats?: string[];
      matches?: Array<{ threatType: string; platformType?: string;[key: string]: unknown }>;
      error?: string;
    };
    [key: string]: unknown;
  };
  scanned_at?: string;
}

/** SSFR audit result returned by the /api/audit/:id/ssfr endpoint. */
export interface SSFRAuditResult {
  evidence: SSFREvidenceItem[];
  rule_results: SSFRRuleResult[];
  fixpacks: SSFRFixpack[];
  summary: {
    passed_rules: number;
    total_rules: number;
    hard_blockers: number;
    effective_score_cap?: number | null;
    families: Partial<Record<SSFRFamily, { passed: number; failed: number }>>;
  };
}

/** Aggregated citation probability derived from a set of proof entries */
export interface CiteLedgerAggregate {
  domainId: string;
  tenantId: string;
  /** Total proof entries in the ledger for this domain */
  entry_count: number;
  /** Fraction of outcome probes where the domain was cited */
  citation_rate: number;
  /** Which evidence class is weakest (the bottleneck to improve) */
  weakest_class: 'structural' | 'entity' | 'claim' | 'retrieval' | 'trust';
  /** Average structural evidence score across all entries */
  avg_structural_score: number;
  /** Average entity resolution confidence across all entries */
  avg_entity_confidence: number;
  /** Average retrieval similarity across all entries */
  avg_retrieval_similarity: number;
  /** ISO 8601 timestamp of most recent outcome probe */
  last_probed_at: string | null;
}

// ─── JSON-LD entity extraction ────────────────────────────────────────────────

/** Method used to extract the JSON-LD block from the page. */
export type JsonLdExtractionMethod = 'extruct' | 'playwright' | 'manual' | 'playwright+manual';

/**
 * A single structured-data entity extracted from a JSON-LD block.
 *
 * Stored in the `json_ld_entities` table; one row per entity (or graph node)
 * found on a page. The `evidence_hash` seals the raw block at capture time so
 * the ledger can detect drift between audit runs.
 */
export interface JsonLdEntity {
  /** UUID primary key. */
  id: string;

  // ── Source tracking ──────────────────────────────────────────────────────
  /** FK → audits.id. NULL when entity is extracted outside an audit context. */
  audit_id: string | null;
  /** Full URL the JSON-LD was extracted from. */
  source_url: string;
  /** Hostname portion of source_url (indexed for host-scoped queries). */
  source_host: string;

  // ── Entity identity ──────────────────────────────────────────────────────
  /** The @id value from the JSON-LD block, if present. */
  entity_id: string | null;
  /** Primary @type value (e.g. "Organization", "FAQPage"). */
  entity_type: string;
  /** All @type values when the node is multi-typed. */
  entity_types: string[];

  // ── Core payload ─────────────────────────────────────────────────────────
  /** The schema `name` property, if present. */
  name: string | null;
  /** All remaining schema properties keyed by their schema.org name. */
  properties: Record<string, unknown>;

  // ── Graph context ────────────────────────────────────────────────────────
  /** True when this entity was found inside a top-level @graph array. */
  is_in_graph: boolean;
  /** The @id of the @graph container, if present. */
  graph_id: string | null;

  // ── Quality & verification ───────────────────────────────────────────────
  /** How the JSON-LD block was obtained. */
  extraction_method: JsonLdExtractionMethod;
  /** 0.00–1.00 confidence in extraction correctness. */
  confidence_score: number;
  /** True when a valid @context (schema.org or equivalent) was detected. */
  has_valid_context: boolean;

  // ── Evidence hashing ─────────────────────────────────────────────────────
  /** SHA-256 of the raw JSON-LD source block (immutable proof of capture). */
  evidence_hash: string | null;
  /** SHA-256 of the normalised key properties (for cross-run drift detection). */
  content_hash: string | null;

  // ── Timestamps ───────────────────────────────────────────────────────────
  extracted_at: string;
  created_at: string;
}

/** Row shape returned by the DB INSERT for new json_ld_entities rows. */
export type JsonLdEntityInsert = Omit<JsonLdEntity, 'id' | 'extracted_at' | 'created_at'>;

// ─────────────────────────────────────────────────────────────────────────────
// L1 — ContentModel (canonical truth layer)
//
// SYSTEM CONSTRAINT: No downstream code may re-parse raw HTML.
// Only ContentExtractor.extractContent() produces a ContentModel.
// All intelligence layers — agents, scoring, forecasting — operate on
// ContentModel fields. Violations create divergent semantic realities.
// ─────────────────────────────────────────────────────────────────────────────

// ── Entity layer ─────────────────────────────────────────────────────────────

/**
 * A single named entity detected on this page.
 * Populated during extraction; may be enriched by EntityResolutionService post-extraction.
 */
export interface EntitySnapshot {
  name: string;
  type: 'Organization' | 'Person' | 'Product' | 'SoftwareApplication' | 'Place' | 'Unknown';
  mentions: number;
  confidence: number;          // 0–1
  sameAs?: string[];           // Wikidata/Wikipedia/LinkedIn from JSON-LD sameAs
  canonicalId?: string;        // entity_registry.canonical_id if resolved
  source: 'json-ld' | 'heading' | 'title' | 'body' | 'og';
}

export interface EntityEdge {
  from: string;
  to: string;
  relation: 'mentions' | 'sameAs' | 'partOf' | 'uses' | 'competes';
  confidence: number;
}

/**
 * L2 Knowledge Graph — built from ContentModel.entities by EntityGraphBuilder.
 * Never derived from raw HTML directly.
 */
export interface EntityGraph {
  nodes: EntitySnapshot[];
  edges: EntityEdge[];
  primaryNode: string;
  resolvedAt?: string;
}

// ── Unified Content Model ─────────────────────────────────────────────────────

export interface PageModel {
  url: string;
  domain: string;
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  lang: string | null;
  statusCode?: number;
  contentType?: string;
  responseTimeMs?: number;
}

export interface ExtractionModel {
  rawHtml: string;
  bodyText: string;
  bodyExcerpt: string;        // first 2000 chars of clean body text
  wordCount: number;
  readingTimeMinutes: number;
}

export interface StructureModel {
  h1s: string[];
  h2s: string[];
  h3s: string[];
  faqs: Array<{ question: string; answer: string }>;
  /** Estimated ratio of boilerplate (nav/footer/cookie/CTA) to total content */
  boilerplateRatio: number;
  /** Ratio of text that is promotional/marketing copy */
  marketingRatio: number;
  /** Ratio of text that is direct factual/answer content */
  signalRatio: number;
  hasDefinitionBlock: boolean;
  hasTldr: boolean;
  hasComparison: boolean;
  hasStepList: boolean;
  hasCodeBlock: boolean;
}

export interface SchemaGraph {
  /** Raw extracted JSON-LD blocks */
  jsonLd: Array<Record<string, unknown>>;
  /** @type values found */
  types: string[];
  openGraph: Record<string, string>;
  twitterCard: Record<string, string>;
  microdata: Array<Record<string, unknown>>;
}

export interface LinkGraph {
  internal: Array<{ href: string; text: string; rel: string[] }>;
  external: Array<{ href: string; text: string; domain: string; rel: string[] }>;
  citedSources: string[];    // external links that look like citations/references
  brokenCount: number;
}

export interface MediaGraph {
  images: Array<{ src: string; alt: string | null; width?: number; height?: number }>;
  imagesWithoutAlt: number;
  videos: Array<{ src: string; title: string | null }>;
}

export interface SignalGraph {
  primaryEntity: string;
  aliases: string[];
  businessCategory: string;
  productTopics: string[];
  detectedIntents: string[];
  entityConfidence: number;   // 0–1
  ambiguityScore: number;     // 0–1
  competitors: string[];
}

/**
 * L1 canonical content object. Produced once per URL by ContentExtractor.
 * All strategy agents, scoring engines, and forecast layers consume this —
 * never raw HTML.
 */
export interface ContentModel {
  /** Stable ID: sha256(url + fetchedAt), hex-truncated to 16 chars */
  id: string;

  source: {
    url: string;
    fetchedAt: string;       // ISO timestamp of the HTTP fetch
    statusCode: number;
    contentHash: string;     // sha256(rawHtml), detects content changes between runs
    responseTimeMs?: number;
    contentType?: string;
  };

  page: PageModel;
  extraction: ExtractionModel;
  structure: StructureModel;
  schema: SchemaGraph;
  links: LinkGraph;
  media: MediaGraph;
  signals: SignalGraph;

  /** Named entities extracted from JSON-LD, headings, OG, and body. */
  entities: EntitySnapshot[];

  /** ISO timestamp marking when extraction completed. */
  extractedAt: string;
}

// ── Agent Contracts ──────────────────────────────────────────────────────────

export type AgentConfidence = number; // 0.00–1.00

export interface AgentRecommendation {
  id: string;
  title: string;
  description: string;
  /** Expected absolute visibility lift (0–100) */
  expectedImpact: number;
  /** Effort estimate in minutes for a developer */
  effortMinutes: number;
  confidence: AgentConfidence;
  evidenceSummary: string;
  /** Priority rank within this agent's output (lower = higher priority) */
  priority: number;
  /** Optional code/markup implementation */
  implementation?: string;
  /** Which other agent IDs produce inputs that affect this recommendation */
  dependsOn?: string[];
}

export interface AgentForecast {
  currentScore: number;
  projectedScore: number;
  confidenceInterval: [number, number];
  /** 0–1 confidence in the forecast */
  forecastConfidence: AgentConfidence;
  supportingPageCount?: number;
  estimatedCitationGain?: number;
  estimatedAnswerabilityGain?: number;
}

export interface AgentFinding {
  type: 'opportunity' | 'gap' | 'risk' | 'strength';
  label: string;
  detail: string;
  value?: number | string;
  confidence: AgentConfidence;
}

export interface AgentResult {
  agentId: string;
  agentName: string;
  url: string;
  executedAt: string;
  durationMs: number;
  findings: AgentFinding[];
  recommendations: AgentRecommendation[];
  forecast?: AgentForecast;
  /** Raw data the agent computed — agent-specific shape */
  data: Record<string, unknown>;
  /** Top-level confidence that this agent's output is reliable for this page */
  confidence: AgentConfidence;
  error?: string;
}

/**
 * Snapshot of a completed analysis pipeline run.
 * Used by L9 Memory Loop to track recommendation → outcome signals.
 */
export interface SimulationRun {
  runId: string;
  executedAt: string;
  contentHash: string;        // ContentModel.source.contentHash at time of run
  agentsRun: string[];
  topScore: number;
  results: AgentResult[];
}

/**
 * L3 Agent execution context — everything an agent may read.
 * Agents may not fetch URLs, re-parse HTML, or call external services
 * directly; they transform what is already here.
 */
export interface AnalysisContext {
  content: ContentModel;
  entityGraph?: EntityGraph;         // L2 — populated after entity resolution
  previousRuns?: SimulationRun[];    // L9 — historical runs for this URL
  tier: CanonicalTier;
  apiKey?: string;
  /** Results from agents that ran earlier in this pipeline pass */
  priorResults: Map<string, AgentResult>;
}

/** Convenience alias matching the agent spec naming convention */
export type AgentContext = AnalysisContext;

export interface FullAnalysisResult {
  url: string;
  executedAt: string;
  totalDurationMs: number;
  agentsRun: string[];
  results: AgentResult[];
  /** Merged top-10 recommendations across all agents, de-duped and ranked */
  topRecommendations: AgentRecommendation[];
  aggregateForecast?: AgentForecast;
}

export interface SiteEntityProfileSource {
  evidence_id: string;
  kind: 'homepage' | 'structured_data' | 'about' | 'privacy' | 'terms' | 'imprint';
  url: string;
  title?: string;
  excerpt: string;
}

export interface SiteEntityProfile {
  summary: string;
  word_count: number;
  method: 'llm_grounded' | 'deterministic' | 'insufficient_evidence';
  model?: string;
  facts: {
    name?: string;
    legal_name?: string;
    description?: string;
    founding_date?: string;
    location?: string;
    jurisdiction?: string;
    same_as: string[];
    legal_last_updated?: string;
  };
  sources: SiteEntityProfileSource[];
  missing: SiteEntityProfileSource['kind'][];
  generated_at: string;
  /** Model view vs code/schema checks, shown as key points under the profile. */
  assessment?: SiteEntityProfileAssessment;
}

export interface SiteEntityProfileCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'info';
  /** Written by code from the scrape, never by a model. */
  detail: string;
  evidence_ids: string[];
}

export interface SiteEntityProfileAssessment {
  method: 'model_mapped' | 'code_only';
  model?: string;
  headline: string;
  checks: SiteEntityProfileCheck[];
  points: Array<{
    relation: 'supported' | 'contradicted' | 'page_text_only' | 'code_only';
    /** Exact quote from the profile summary (validated server-side). Empty for code_only. */
    profile_quote: string;
    check_ids: string[];
    evidence_ids: string[];
  }>;
}
