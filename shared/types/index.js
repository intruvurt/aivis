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
export * from "./aiResponse.js";
export * from "./analytics.js";
export * from "./bragContract.js";
export * from "../auditDegradation.js";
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
export * from "./probeLab.js";
export * from "../domain.js";
export * from "./brandAuthorityEvidence.js";
export * from "../canonicalEntity.js";
export * from "../canonicalIntent.js";
export * from "../entityTemplates.js";
export * from "../extension.js";
export * from "./plans.js";
// Re-export billing constants from the package runtime location.
// Use ../billing.js so emitted declarations reference `dist/billing.js`.
export { BILLING_FEATURE_REQUIRED_PLAN } from "../billing.js";
export * from "../queryTrustTypes.js";
export {
  CANONICAL_DIMENSIONS,
  CANONICAL_WEIGHTS,
  CANONICAL_DIMENSION_META,
} from "./scoring.js";
// Telemetry types
export * from "./telemetry/types.js";
export const AIVIS_POSITIONING = {
  core_statement:
    "AIVIS Cite Ledger is the system of record for whether AI models can cite you , with immutable ledger evidence, not vanity analytics.",
  tagline: "Not where you rank. Whether AI will quote you at all.",
  product_class: "AI Citation Truth Engine",
  evidence_layers: {
    cloudflare:
      "Behavior + traffic physics layer , AI crawler detection, cache hit/latency reliability, trust gate scoring.",
    geekflare:
      "Technical citability layer , Lighthouse, load time, TLS, broken links as AI-crawl readiness signals.",
    serp_kg:
      "Authority + entity validation layer , SERP presence and Knowledge Graph entity confirmation.",
    gsc: "Demand + intent drift layer , query decline, topic shift, demand-to-ledger gap mapping.",
  },
  moat: [
    "Deterministic execution: same pipeline, same stage order, every time.",
    "Immutable citation ledger: every claim is audit-traceable after the fact.",
    "Derived registry only: no fabricated scores , all metrics computed from committed ledger rows.",
    "Evidence-tied remediation: every fix action is traceable to a specific ledger gap.",
  ],
  operating_model: [
    "Input: URL + optional brand seed",
    "Evidence scan: run canonical pipeline, resolve cited vs uncited",
    "Truth record: commit scan_id + citation ledger rows",
    "Decision layer: derive registry, identify exact missing presence",
    "Action layer: generate fix actions linked to ledger evidence",
  ],
  gtm_use_cases: [
    "Pre-launch AI readiness audit , technical + entity + citation baseline before publish",
    "Post-publish citation verification , confirm whether models actually cite you after launch",
    "Competitive displacement watch , surface where competitors are cited and you are not",
    "Always-on score repair (Scorefix) , recurring retention loop tied to citation decay",
  ],
};
/* ========================= Tier lookup maps ========================= */
const LEGACY_TO_UI_TIER = {
  // canonical pass-through
  observer: "observer",
  starter: "starter",
  alignment: "alignment",
  signal: "signal",
  agency: "agency",
  scorefix: "scorefix",
  // legacy aliases
  free: "observer",
  core: "alignment",
  premium: "signal",
};
export const UI_DISPLAY_NAMES = {
  observer: "Observer (Free)",
  starter: "Starter",
  alignment: "Alignment (Core)",
  signal: "Signal (Pro)",
  agency: "Agency (VaaS)",
  scorefix: "Score Fix",
};
const TIER_POSITIONING = {
  observer:
    "free citation probe , see whether AI systems can parse and cite your page; immutable ledger record included",
  starter:
    "full citation audit , complete evidence scan with prioritized fix actions tied to ledger gaps",
  alignment:
    "structured citation engineering , turn evidence failures into citation-ready pages with step-by-step ledger-backed fixes",
  signal:
    "triple-verified citation truth , triple-check consensus across 3 AI models with peer validation and score reconciliation",
  agency:
    "multi-client citation operations , bulk evidence scanning, org-level citation registries, white-label ledger reports",
  scorefix:
    "continuous citation repair , automated ledger monitoring, citation decay detection, and GitHub PR remediation tied to real evidence gaps",
};
const TIER_AUDIENCE = {
  observer: "curious builders • founders testing the mirror • free forever",
  starter:
    "solo founders • side-project owners • early-stage builders who need fixes not just scores",
  alignment:
    "solo builders • early founders • no-code creators • production ready audits",
  signal:
    "agencies • studios • internal teams • triple-verified citation truth",
  agency:
    "digital agencies • VaaS operators • consultancies managing multi-client AI visibility",
  scorefix:
    "teams that cannot afford citation decay • CI/CD integration • always-on ledger repair",
};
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
/**
 * Valid tier strings accepted at runtime (includes legacy + canonical).
 * 'enterprise' and 'pro' are intentionally excluded - they have no defined
 * mapping and will be rejected by isAuthUser() rather than silently
 * falling through to 'observer'.
 */
const VALID_TIER_STRINGS = new Set([
  "observer",
  "starter",
  "agency",
  "alignment",
  "signal",
  "scorefix",
  "free",
  "core",
  "premium",
]);
/* ========================= Tier utility functions ========================= */
/**
 * Converts canonical or legacy tier string to the corresponding UiTier.
 * Falls back to 'observer' for unrecognized values - log a warning in callers
 * if this fallback is reached unexpectedly.
 */
export function uiTierFromCanonical(tier) {
  return LEGACY_TO_UI_TIER[tier] ?? "observer";
}
/**
 * Converts UiTier to CanonicalTier.
 * UiTier === CanonicalTier today; this function exists as a seam in case
 * they diverge in future.
 */
export function canonicalTierFromUi(tier) {
  return tier;
}
/**
 * Get the human-readable display name for a tier (supports legacy).
 */
export function getTierDisplayName(tier) {
  return (
    UI_DISPLAY_NAMES[uiTierFromCanonical(tier)] ?? UI_DISPLAY_NAMES.observer
  );
}
/**
 * Get the one-line positioning tagline for a canonical tier.
 */
export function getTierPositioning(tier) {
  return TIER_POSITIONING[tier];
}
/**
 * Get the target audience descriptor for a canonical tier.
 */
export function getTierAudience(tier) {
  return TIER_AUDIENCE[tier];
}
/**
 * Returns true if the user's tier meets or exceeds the required tier.
 */
export function meetsMinimumTier(userTier, requiredTier) {
  const userRank = TIER_HIERARCHY[userTier] ?? 0;
  const requiredRank = TIER_HIERARCHY[requiredTier] ?? 0;
  return userRank >= requiredRank;
}
// auditsPerMonth/reports MUST equal PRICING[tier].limits.scans. PRICING is declared
// later in this module (TDZ forbids referencing it here), so these literals are kept
// in lockstep by hand and verified by the pricing-contract test. Do NOT put a price
// (15/49/149) in auditsPerMonth , that was the prior drift bug (Signal showed 200/wrong).
export const CLIENT_TIER_LIMITS = {
  observer: {
    label: "Observer",
    auditsPerMonth: 3,
    reports: 3,
    scoreHistory: false,
    publicShareReports: true,
    tamAgent: "none",
    remediation: "none",
  },
  starter: {
    label: "Starter",
    auditsPerMonth: 30,
    reports: 30,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: "basic",
    remediation: "guided",
  },
  alignment: {
    label: "Alignment",
    auditsPerMonth: 100,
    reports: 100,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: "advanced",
    remediation: "guided",
  },
  signal: {
    label: "Signal",
    auditsPerMonth: 400,
    reports: 400,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: "advanced",
    remediation: "advanced",
  },
  agency: {
    label: "Agency",
    auditsPerMonth: "custom",
    reports: "custom",
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: "advanced",
    remediation: "advanced",
  },
  scorefix: {
    label: "ScoreFix",
    auditsPerMonth: 250,
    reports: 250,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: "advanced",
    remediation: "done-with-you",
  },
};
export function getClientTierLimits(tier) {
  if (!tier) return CLIENT_TIER_LIMITS.observer;
  const uiTier = uiTierFromCanonical(tier);
  return CLIENT_TIER_LIMITS[uiTier] ?? CLIENT_TIER_LIMITS.observer;
}
export function getTierLabel(tier) {
  return getClientTierLimits(tier).label;
}
export function formatTierLimit(value) {
  return value === "custom" ? "Custom" : String(value);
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
    name: "Observer",
    billing: { monthly: 0, yearly: 0 },
    limits: { scans: 3, competitors: 0, citations: 0 },
  },
  starter: {
    name: "Starter",
    billing: { monthly: 15, yearly: 140, yearlyDiscount: 0.1 },
    limits: { scans: 30, competitors: 0, citations: 5 },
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
    /** Above 1,500 audits/mo is sold as a custom enterprise plan via sales. */
    unlimitedContactSales: true,
  },
  scorefix: {
    name: "Score Fix",
    billing: { monthly: 299, yearly: 0, yearlyDiscount: 0 },
    credits: 250,
    /** Output range (code lines) varies by issue complexity , internal only */
    output: { low: 1000, medium: 700, high: 400 },
    // ScoreFix grants a 250-audit allowance (usable within the 30-day re-audit
    // window). This is the single source of truth for both TIER_LIMITS and the
    // canonical billing plan auditLimit.
    limits: { scans: 250, competitors: 10, citations: 250 },
  },
};
/** Effective monthly price when billed annually (derived from PRICING) */
export function annualMonthlyPrice(tier) {
  const p = PRICING[tier].billing;
  return Math.round((p.yearly / 12) * 100) / 100;
}
export const TIER_LIMITS = {
  observer: {
    scansPerMonth: PRICING.observer.limits.scans,
    pagesPerScan: 2,
    competitors: 0,
    cacheDays: 7,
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
    maxTeamMembers: 0,
    maxStoredAudits: 10,
    maxApiRequestsPerMonth: 0,
    hasAgencyDashboard: false,
    hasBulkFix: false,
    hasOrgBranding: false,
    hasEmbedWidgets: false,
    hasIndustryBenchmarks: false,
    hasCustomDomain: false,
    maxProjects: 0,
    maxCitationQueries: 10,
    maxCitationTestsPerMonth: PRICING.observer.limits.citations,
    dailyAiTokenLimit: 50_000,
  },
  starter: {
    scansPerMonth: PRICING.starter.limits.scans,
    pagesPerScan: 8,
    competitors: 0,
    cacheDays: 14,
    hasExports: true,
    hasForceRefresh: true,
    hasApiAccess: false,
    hasWhiteLabel: false,
    hasScheduledRescans: true,
    hasReportHistory: true,
    hasShareableLink: true,
    hasMentionDigests: true,
    hasNicheDiscovery: true,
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
    hasTeamWorkspaces: true,
    maxScheduledRescans: 1,
    allowedRescanFrequencies: ["monthly"],
    maxApiKeys: 0,
    maxWebhooks: 0,
    maxReportDeliveries: 2,
    maxTeamMembers: 2,
    maxStoredAudits: 25,
    maxApiRequestsPerMonth: 0,
    hasAgencyDashboard: false,
    hasBulkFix: false,
    hasOrgBranding: false,
    hasEmbedWidgets: false,
    hasIndustryBenchmarks: false,
    hasCustomDomain: false,
    maxProjects: 2,
    maxCitationQueries: 10,
    maxCitationTestsPerMonth: PRICING.starter.limits.citations,
    dailyAiTokenLimit: 500_000,
  },
  alignment: {
    scansPerMonth: PRICING.alignment.limits.scans,
    pagesPerScan: 35,
    competitors: 1,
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
    hasTeamWorkspaces: true,
    maxScheduledRescans: 2,
    allowedRescanFrequencies: ["weekly", "monthly"],
    maxApiKeys: 1,
    maxWebhooks: 2,
    maxReportDeliveries: 5,
    maxTeamMembers: 3,
    maxStoredAudits: 50,
    maxApiRequestsPerMonth: 500,
    hasAgencyDashboard: false,
    hasBulkFix: false,
    hasOrgBranding: false,
    hasEmbedWidgets: false,
    hasIndustryBenchmarks: false,
    hasCustomDomain: false,
    maxProjects: 3,
    maxCitationQueries: 50,
    maxCitationTestsPerMonth: PRICING.alignment.limits.citations,
    dailyAiTokenLimit: 2_000_000,
  },
  signal: {
    scansPerMonth: PRICING.signal.limits.scans,
    pagesPerScan: 100,
    competitors: 10,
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
    hasAutoFixPR: false,
    hasBatchRemediation: true,
    hasEvidenceLinkedPRs: false,
    hasContinuousLedgerRepair: false,
    hasLedgerWatchMode: false,
    hasEvidenceDeltaTracking: false,
    hasTeamWorkspaces: true,
    maxScheduledRescans: 20,
    allowedRescanFrequencies: ["daily", "weekly", "biweekly", "monthly"],
    maxApiKeys: 10,
    maxWebhooks: 20,
    maxReportDeliveries: 50,
    maxTeamMembers: 10,
    maxStoredAudits: 1000,
    maxApiRequestsPerMonth: 5000,
    hasAgencyDashboard: true,
    hasBulkFix: true,
    hasOrgBranding: true,
    hasEmbedWidgets: true,
    hasIndustryBenchmarks: true,
    hasCustomDomain: false,
    maxProjects: 25,
    maxCitationQueries: 200,
    maxCitationTestsPerMonth: PRICING.signal.limits.citations,
    dailyAiTokenLimit: 5_000_000,
  },
  agency: {
    scansPerMonth: PRICING.agency.limits.scans,
    pagesPerScan: 200,
    competitors: 50,
    cacheDays: 90,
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
    hasAutoFixPR: false,
    hasBatchRemediation: true,
    hasEvidenceLinkedPRs: false,
    hasContinuousLedgerRepair: false,
    hasLedgerWatchMode: false,
    hasEvidenceDeltaTracking: false,
    hasTeamWorkspaces: true,
    maxScheduledRescans: -1,
    allowedRescanFrequencies: ["daily", "weekly", "biweekly", "monthly"],
    maxApiKeys: 50,
    maxWebhooks: 100,
    maxReportDeliveries: -1,
    maxTeamMembers: 30,
    maxStoredAudits: -1,
    maxApiRequestsPerMonth: 20000,
    hasAgencyDashboard: true,
    hasBulkFix: true,
    hasOrgBranding: true,
    hasEmbedWidgets: true,
    hasIndustryBenchmarks: true,
    hasCustomDomain: true,
    maxProjects: -1,
    maxCitationQueries: 200,
    maxCitationTestsPerMonth: PRICING.agency.limits.citations,
    dailyAiTokenLimit: -1,
  },
  scorefix: {
    scansPerMonth: PRICING.scorefix.limits.scans,
    pagesPerScan: 220,
    competitors: 10,
    cacheDays: 90,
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
    maxScheduledRescans: -1,
    allowedRescanFrequencies: ["daily", "weekly", "biweekly", "monthly"],
    maxApiKeys: 5,
    maxWebhooks: 10,
    maxReportDeliveries: 50,
    maxTeamMembers: 10,
    maxStoredAudits: 500,
    maxApiRequestsPerMonth: 5000,
    hasAgencyDashboard: false,
    hasBulkFix: true,
    hasOrgBranding: false,
    hasEmbedWidgets: false,
    hasIndustryBenchmarks: true,
    hasCustomDomain: false,
    maxProjects: 10,
    maxCitationQueries: 400,
    maxCitationTestsPerMonth: PRICING.scorefix.limits.citations,
    dailyAiTokenLimit: 15_000_000,
  },
};
export const INTERPRETATION_DRIFT_POLICY = {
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
};
/**
 * Get feature limits for a tier, with legacy tier support.
 */
export function getTierLimitsForUser(tier) {
  return TIER_LIMITS[uiTierFromCanonical(tier)];
}
/** Alias for getTierLimitsForUser */
export const getTierLimits = getTierLimitsForUser;
/**
 * Get feature limits adjusted for trial users (50% of numeric caps).
 * Boolean features remain unchanged; only numeric limits are halved.
 */
export function getTrialAdjustedLimits(tier) {
  const base = getTierLimitsForUser(tier);
  return {
    ...base,
    scansPerMonth: Math.max(
      1,
      Math.floor(base.scansPerMonth * TRIAL_LIMIT_MODIFIER),
    ),
    pagesPerScan: Math.max(
      1,
      Math.floor(base.pagesPerScan * TRIAL_LIMIT_MODIFIER),
    ),
    maxScheduledRescans: Math.floor(
      base.maxScheduledRescans * TRIAL_LIMIT_MODIFIER,
    ),
    maxApiKeys: Math.floor(base.maxApiKeys * TRIAL_LIMIT_MODIFIER),
    maxWebhooks: Math.floor(base.maxWebhooks * TRIAL_LIMIT_MODIFIER),
    maxReportDeliveries: Math.floor(
      base.maxReportDeliveries * TRIAL_LIMIT_MODIFIER,
    ),
    maxTeamMembers: Math.floor(base.maxTeamMembers * TRIAL_LIMIT_MODIFIER),
    maxStoredAudits: Math.floor(base.maxStoredAudits * TRIAL_LIMIT_MODIFIER),
    maxApiRequestsPerMonth: Math.floor(
      base.maxApiRequestsPerMonth * TRIAL_LIMIT_MODIFIER,
    ),
    maxProjects: Math.floor(base.maxProjects * TRIAL_LIMIT_MODIFIER),
  };
}
export const CANONICAL_TIER_PRICING = {
  observer: {
    monthlyUsd: PRICING.observer.billing.monthly,
    yearlyUsd: PRICING.observer.billing.yearly,
    oneTimeUsd: 0,
    billingModel: "free",
  },
  starter: {
    monthlyUsd: PRICING.starter.billing.monthly,
    yearlyUsd: PRICING.starter.billing.yearly,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
  alignment: {
    monthlyUsd: PRICING.alignment.billing.monthly,
    yearlyUsd: PRICING.alignment.billing.yearly,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
  signal: {
    monthlyUsd: PRICING.signal.billing.monthly,
    yearlyUsd: PRICING.signal.billing.yearly,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
  scorefix: {
    monthlyUsd: 0,
    yearlyUsd: 0,
    oneTimeUsd: PRICING.scorefix.billing.monthly,
    billingModel: "one_time",
  },
  agency: {
    monthlyUsd: PRICING.agency.billing.monthly,
    yearlyUsd: PRICING.agency.billing.yearly,
    oneTimeUsd: 0,
    billingModel: "subscription",
  },
};
export function getAnalysisExecutionClass(result) {
  const r = result;
  const explicit = r.analysis_integrity?.execution_class ?? r.execution_class;
  if (
    explicit === "LIVE" ||
    explicit === "DETERMINISTIC_FALLBACK" ||
    explicit === "SCRAPE_ONLY" ||
    explicit === "UPLOAD"
  )
    return explicit;
  if (result.scrape_warning) return "SCRAPE_ONLY";
  if ((result.url || "").startsWith("upload://")) return "UPLOAD";
  if (result.visibility_score > 0) return "LIVE";
  return "DETERMINISTIC_FALLBACK";
}
export const TOOL_CREDIT_COSTS = {
  citation_query: {
    freeMonthly: {
      observer: 0,
      starter: 0,
      alignment: 5,
      signal: 20,
      scorefix: 10,
      agency: 50,
    },
    creditCost: 1,
  },
  reverse_engineer: {
    freeMonthly: {
      observer: 0,
      starter: 0,
      alignment: 3,
      signal: 10,
      scorefix: 5,
      agency: 20,
    },
    creditCost: 2,
  },
  mention_scan: {
    freeMonthly: {
      observer: 0,
      starter: 0,
      alignment: 3,
      signal: 10,
      scorefix: 5,
      agency: 20,
    },
    creditCost: 1,
  },
  competitor_scan: {
    freeMonthly: {
      observer: 0,
      starter: 0,
      alignment: 2,
      signal: 5,
      scorefix: 3,
      agency: 10,
    },
    creditCost: 2,
  },
  mention_juice: {
    freeMonthly: {
      observer: 0,
      starter: 0,
      alignment: 3,
      signal: 10,
      scorefix: 5,
      agency: 20,
    },
    creditCost: 1,
  },
};
export const MILESTONES = [
  {
    key: "first_audit",
    label: "First Audit",
    description: "Run your first AI visibility audit",
    icon: "🔍",
    creditReward: 1,
  },
  {
    key: "power_scanner_25",
    label: "Power Scanner",
    description: "Complete 25 audits",
    icon: "⚡",
    creditReward: 3,
  },
  {
    key: "century_club_100",
    label: "Century Club",
    description: "Complete 100 audits",
    icon: "🏆",
    creditReward: 5,
  },
  {
    key: "score_improver_10",
    label: "Score Improver",
    description: "Improve a site score by 10+ points",
    icon: "📈",
    creditReward: 2,
  },
  {
    key: "citation_hunter_10",
    label: "Citation Hunter",
    description: "Run 10 citation tests",
    icon: "📝",
    creditReward: 2,
  },
  {
    key: "competitor_watcher_3",
    label: "Competitor Watcher",
    description: "Track 3 competitors",
    icon: "🥊",
    creditReward: 2,
  },
  {
    key: "streak_7_days",
    label: "7-Day Streak",
    description: "Use the platform 7 consecutive days",
    icon: "🔥",
    creditReward: 3,
  },
  {
    key: "referral_star_3",
    label: "Referral Star",
    description: "Successfully refer 3 users",
    icon: "⭐",
    creditReward: 5,
  },
];
export const PRIVATE_EXPOSURE_SCAN_PACKAGING = {
  observer: {
    available: false,
    label: "Not available",
    maxTargetsPerScan: 0,
    description:
      "Upgrade to Starter or Alignment to access Private Exposure Scans.",
  },
  starter: {
    available: false,
    label: "Not available",
    maxTargetsPerScan: 0,
    description: "Upgrade to Alignment to access Private Exposure Scans.",
  },
  alignment: {
    available: true,
    label: "Standard",
    maxTargetsPerScan: 3,
    description: "Run private exposure scans on up to 3 targets per request.",
  },
  signal: {
    available: true,
    label: "Advanced",
    maxTargetsPerScan: 10,
    description:
      "Full private exposure scanning with up to 10 targets per request.",
  },
  scorefix: {
    available: true,
    label: "Premium",
    maxTargetsPerScan: 20,
    description: "Unlimited private exposure scanning logic.",
  },
  agency: {
    available: true,
    label: "Agency",
    maxTargetsPerScan: 50,
    description: "Full private exposure scanning for agency clients.",
  },
};
export function validateAIPlatformScores(scores) {
  return Object.values(scores).every(
    (score) => typeof score === "number" && score >= 0 && score <= 100,
  );
}
/**
 * Law 1 (No Audit Without Evidence) + Law 2 (Synthetic Must Never Masquerade
 * As Production). The components every forensic audit must produce. If any is
 * missing the audit is NON_FORENSIC and must not be silently treated as real.
 */
export const REQUIRED_FORENSIC_COMPONENTS = [
  "audit_id",
  "evidence_bundle",
  "raw_capture",
  "model_output",
  "brag_chain",
  "hash",
];
/**
 * Canonical, verbatim labels that MUST accompany any synthetic result in every
 * surface (UI, API, exports, PDFs). Do not paraphrase — these strings are the
 * contract that prevents synthetic output from masquerading as production.
 */
export const SYNTHETIC_LABELS = [
  "SYNTHETIC",
  "NOT SUITABLE FOR SCORING",
  "NOT INCLUDED IN LEDGER",
];
export function isValidAnalysisResponse(obj) {
  if (!obj || typeof obj !== "object") return false;
  const r = obj;
  return (
    typeof r.visibility_score === "number" &&
    (r.avs === undefined || typeof r.avs === "object") &&
    typeof r.url === "string" &&
    typeof r.analyzed_at === "string" &&
    Array.isArray(r.recommendations) &&
    !!r.ai_platform_scores &&
    typeof r.ai_platform_scores === "object"
  );
}
export function toUserProfileUi(user) {
  const emailPrefix = user.email.includes("@")
    ? user.email.split("@")[0]
    : user.email;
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
export function isAuthUser(obj) {
  if (!obj || typeof obj !== "object") return false;
  const u = obj;
  return (
    typeof u.id === "string" &&
    typeof u.email === "string" &&
    typeof u.tier === "string" &&
    VALID_TIER_STRINGS.has(u.tier)
  );
}
/**
 * Returns true when the user has consumed all scans for the current period.
 * Uses >= so the limit blocks on the NEXT attempt after reaching the ceiling.
 * If scansPerMonth is -1 (unlimited), always returns false.
 */
export function hasExceededLimits(usage, tier) {
  const limits = TIER_LIMITS[tier];
  if (limits.scansPerMonth === -1) return false;
  return usage.analyses_count >= limits.scansPerMonth;
}
export function isApiSuccess(response) {
  return response.success === true;
}
export function isApiError(response) {
  return response.success === false;
}
/**
 * Determines which intelligence engines a given tier can access.
 * - Comparison: available for alignment+ tiers
 * - Repair: available for scorefix tier only
 */
export function getEnginesForTier(tier) {
  return {
    hasComparison:
      tier === "alignment" || tier === "signal" || tier === "scorefix",
    hasRepair: tier === "scorefix",
  };
}
/* ── BRAG constants ─────────────────────────────────────────────────────── */
export const BRAG_ACRONYM = "BRAG";
export const BRAG_EXPANSION = "Based-Retrieval-Auditable-Grading";
export const BRAG_TRAIL_LABEL = "BRAG Trail";
export const META_TAG_CHAR_REQUIREMENTS = {
  title: { min: 52, max: 58 },
  description: { min: 155, max: 160 },
};
export const DEFAULT_SITE_PROFILE = {
  site_name: "",
  brand_name: "",
  product_name: "",
  site_type: "general_saas",
  aliases: [],
  include_branded_queries: true,
  use_brandless_queries: true,
  query_families: [
    "definition",
    "features",
    "pricing",
    "comparison",
    "alternatives",
    "reviews",
    "how_it_works",
    "use_case",
  ],
  exclude_terms: [],
  only_use_page_evidence: true,
  max_queries: 10,
  min_queries: 6,
  confidence_threshold: 0.7,
};
export const SCRAPE_METHOD_LABELS = {
  http_fetch: "HTTP Fetch",
  playwright: "Playwright Browser",
  browser_worker: "Browser Worker",
  cf_browser_run: "CF Browser Run",
  geekflare_scrape: "Geekflare JS Scrape",
  firecrawl: "Firecrawl Full-Page Extract",
};
export const SCRAPE_METHOD_BADGE_COLORS = {
  http_fetch: { bg: "#064e3b", text: "#6ee7b7", border: "#10b981" },
  playwright: { bg: "#1e1b4b", text: "#a5b4fc", border: "#6366f1" },
  browser_worker: { bg: "#1f2937", text: "#93c5fd", border: "#38bdf8" },
  cf_browser_run: { bg: "#7c2d12", text: "#fdba74", border: "#f97316" },
  geekflare_scrape: { bg: "#1e3a5f", text: "#93c5fd", border: "#3b82f6" },
  firecrawl: { bg: "#1e293b", text: "#e2e8f0", border: "#64748b" },
};
/** Pipeline execution order for scrape methods */
export const SCRAPE_PIPELINE_ORDER = [
  "http_fetch",
  "playwright",
  "geekflare_scrape",
  "browser_worker",
  "cf_browser_run",
];
/** Free trial modifier: trial users get 50% of their tier's numeric limits */
export const TRIAL_LIMIT_MODIFIER = 0.5;
export function getTextSummaryDepth(tier) {
  switch (tier) {
    case "signal":
      return "detailed";
    case "scorefix":
      return "detailed";
    case "alignment":
      return "standard";
    case "starter":
      return "standard";
    default:
      return "brief";
  }
}
export const SUPPORT_TICKET_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "billing", label: "Billing" },
  { value: "technical", label: "Technical" },
  { value: "account", label: "Account" },
  { value: "audit_results", label: "Audit Results" },
  { value: "api_integration", label: "API Integration" },
  { value: "feature_request", label: "Feature Request" },
  { value: "bug_report", label: "Bug Report" },
];
/** Maps a preset to the equivalent interval_hours value */
export const CITATION_PRESET_HOURS = {
  "2x_month": 360, // 15 days
  "4x_month": 180, // 7.5 days
  weekly: 168, // 7 days
  daily: 24, // 1 day
  custom: 0, // caller provides interval_hours directly
};
export const DATASET_VERTICALS = {
  ai_governance: {
    name: "AI Governance",
    description:
      "AI-related torts, regulations, insurance acts, and compliance frameworks",
    primarySources: ["justia.com", "law.cornell.edu", "eur-lex.europa.eu"],
    schemaType: "LegalDocument",
  },
  incident_response: {
    name: "Incident Response",
    description:
      "Annotated telemetry from data breaches and cybersecurity incidents",
    primarySources: ["nvd.nist.gov", "cve.mitre.org", "cisa.gov"],
    schemaType: "SecurityIncident",
  },
  agentic_interaction: {
    name: "Agentic Interaction",
    description:
      "Logs of human-LLM interaction patterns for trust and verification research",
    primarySources: ["arxiv.org", "dl.acm.org", "openreview.net"],
    schemaType: "InteractionLog",
  },
  citation_remediation: {
    name: "Citation Remediation",
    description:
      "Validated fixes for structured data, JSON-LD schema, entity clarity, and AI citation probability , seeded from production audit evidence",
    primarySources: ["schema.org", "google.com/search/docs", "aivis.biz"],
    schemaType: "HowTo",
  },
  ecommerce_visibility: {
    name: "E-commerce Visibility",
    description:
      "Product-level AI visibility evidence, catalog quality, and citation-backed remediation outputs",
    primarySources: [
      "schema.org",
      "shopify.dev",
      "woocommerce.github.io",
      "developers.etsy.com",
    ],
    schemaType: "Product",
  },
};
export const CITATION_LEVELS = ["high", "medium", "low", "unknown"];
export const CITATION_ENGINES = [
  "chatgpt",
  "perplexity",
  "claude",
  "google_ai",
];
//# sourceMappingURL=index.js.map
