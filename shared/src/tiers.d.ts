export declare const CANONICAL_TIERS: readonly ["observer", "starter", "alignment", "signal", "agency", "scorefix"];
export type CanonicalTier = (typeof CANONICAL_TIERS)[number];
export declare const TIER_LIMITS: import("../types/index.js").Readonly<Record<import("../types/index.js").CanonicalTier, import("../types/index.js").TierLimits>>;
export declare const TRIAL_LIMIT_MODIFIER: number;
export declare function uiTierFromCanonical(tier: string): CanonicalTier | 'unknown';
export { getTierDisplayName, getTierPositioning, getTierAudience, getTierLimitsForUser, getTierLimits } from '../types/index.js';
declare const _default: {
    CANONICAL_TIERS: readonly ["observer", "starter", "alignment", "signal", "agency", "scorefix"];
    TIER_LIMITS: import("../types/index.js").Readonly<Record<import("../types/index.js").CanonicalTier, import("../types/index.js").TierLimits>>;
    uiTierFromCanonical: typeof uiTierFromCanonical;
    TRIAL_LIMIT_MODIFIER: number;
};
export default _default;
//# sourceMappingURL=tiers.d.ts.map