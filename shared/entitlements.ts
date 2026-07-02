import {
  TIER_LIMITS,
  meetsMinimumTier,
  uiTierFromCanonical,
  type CanonicalTier,
  type LegacyTier,
} from '@aivis/shared-types';

export type Plan = CanonicalTier;
export type AccessLevel = boolean | "limited";

export type EntitlementKey =
  | "fullEvidence"
  | "competitorTracking"
  | "citationTracking"
  | "history"
  | "alerts"
  | "fixVerification"
  | "apiAccess"
  | "whiteLabel"
  | "scheduledRescans"
  | "teamWorkspace"
  | "tripleCheck"
  | "autoFixPR"
  | "continuousLedgerRepair"
  | "ledgerWatchMode"
  | "evidenceDeltaTracking";

export type PlanEntitlements = {
  auditsTotal?: number;
  auditsMonthly?: number;
  pagesPerAudit?: number;
  remediation?: boolean;
  verification?: boolean;
  fullEvidence: AccessLevel;
  competitorTracking: AccessLevel;
  citationTracking: AccessLevel;
  history: AccessLevel;
  alerts: AccessLevel;
  fixVerification: AccessLevel;
  apiAccess: AccessLevel;
  whiteLabel: AccessLevel;
  scheduledRescans: AccessLevel;
  teamWorkspace: AccessLevel;
  tripleCheck: AccessLevel;
  autoFixPR: AccessLevel;
  continuousLedgerRepair: AccessLevel;
  ledgerWatchMode: AccessLevel;
  evidenceDeltaTracking: AccessLevel;
};

function tierEntitlements(tier: CanonicalTier): PlanEntitlements {
  const limits = TIER_LIMITS[tier];
  const isObserver = tier === "observer";
  const isStarter = tier === "starter";

  return {
    ...(isObserver ? { auditsTotal: limits.scansPerMonth } : { auditsMonthly: limits.scansPerMonth }),
    pagesPerAudit: limits.pagesPerScan,
    remediation: limits.hasAutoFixPR || limits.hasBatchRemediation || limits.hasContinuousLedgerRepair,
    verification: limits.hasTripleCheck || meetsMinimumTier(tier, "starter"),
    fullEvidence: isObserver ? false : true,
    competitorTracking: limits.competitors > 0 ? (limits.competitors === 1 ? "limited" : true) : false,
    citationTracking: meetsMinimumTier(tier, "signal") ? true : limits.hasReportHistory ? "limited" : false,
    history: limits.hasReportHistory ? (isStarter || tier === "alignment" ? "limited" : true) : false,
    alerts: limits.hasAlertIntegrations,
    fixVerification: limits.hasEvidenceLinkedPRs || limits.hasAutoFixPR,
    apiAccess: limits.hasApiAccess,
    whiteLabel: limits.hasWhiteLabel,
    scheduledRescans: limits.hasScheduledRescans,
    teamWorkspace: limits.hasTeamWorkspaces,
    tripleCheck: limits.hasTripleCheck,
    autoFixPR: limits.hasAutoFixPR,
    continuousLedgerRepair: limits.hasContinuousLedgerRepair,
    ledgerWatchMode: limits.hasLedgerWatchMode,
    evidenceDeltaTracking: limits.hasEvidenceDeltaTracking,
  };
}

export const ENTITLEMENTS: Readonly<Record<Plan, PlanEntitlements>> = {
  observer: tierEntitlements("observer"),
  starter: tierEntitlements("starter"),
  alignment: tierEntitlements("alignment"),
  signal: tierEntitlements("signal"),
  agency: tierEntitlements("agency"),
  scorefix: tierEntitlements("scorefix"),
};

export function normalizePlan(plan: CanonicalTier | LegacyTier): Plan {
  return uiTierFromCanonical(plan);
}

export function canAccess(feature: EntitlementKey, plan: CanonicalTier | LegacyTier): AccessLevel {
  const normalized = normalizePlan(plan);
  return ENTITLEMENTS[normalized][feature];
}
