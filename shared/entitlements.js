import { TIER_LIMITS, meetsMinimumTier, uiTierFromCanonical, } from './types/index.js';
let entitlementsCache = null;
function tierEntitlements(tier) {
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
export function getEntitlements() {
    if (entitlementsCache)
        return entitlementsCache;
    entitlementsCache = {
        observer: tierEntitlements("observer"),
        starter: tierEntitlements("starter"),
        alignment: tierEntitlements("alignment"),
        signal: tierEntitlements("signal"),
        agency: tierEntitlements("agency"),
        scorefix: tierEntitlements("scorefix"),
    };
    return entitlementsCache;
}
export const ENTITLEMENTS = new Proxy({}, {
    get(_target, prop) {
        return getEntitlements()[prop];
    },
});
export function normalizePlan(plan) {
    return uiTierFromCanonical(plan);
}
export function canAccess(feature, plan) {
    const normalized = normalizePlan(plan);
    return getEntitlements()[normalized][feature];
}
//# sourceMappingURL=entitlements.js.map