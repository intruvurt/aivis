export declare const CANONICAL_TIERS: readonly ["observer", "starter", "alignment", "signal", "agency", "scorefix"];
export type CanonicalTier = (typeof CANONICAL_TIERS)[number];
export declare const TIER_LIMITS: Record<CanonicalTier, {
    scansPerMonth: number;
}>;
export declare function uiTierFromCanonical(tier: string): CanonicalTier | 'unknown';
declare const _default: {
    CANONICAL_TIERS: readonly ["observer", "starter", "alignment", "signal", "agency", "scorefix"];
    TIER_LIMITS: Record<"observer" | "starter" | "alignment" | "signal" | "agency" | "scorefix", {
        scansPerMonth: number;
    }>;
    uiTierFromCanonical: typeof uiTierFromCanonical;
};
export default _default;
//# sourceMappingURL=tiers.d.ts.map