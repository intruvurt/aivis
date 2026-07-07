export const CANONICAL_TIERS = [
    'observer',
    'starter',
    'alignment',
    'signal',
    'agency',
    'scorefix',
] as const;

export type CanonicalTier = (typeof CANONICAL_TIERS)[number];

export const TIER_LIMITS: Record<CanonicalTier, { scansPerMonth: number }> = {
    observer: { scansPerMonth: 3 },
    starter: { scansPerMonth: 15 },
    alignment: { scansPerMonth: 60 },
    signal: { scansPerMonth: 200 },
    agency: { scansPerMonth: 1000 },
    scorefix: { scansPerMonth: 250 },
};

export function uiTierFromCanonical(tier: string): CanonicalTier | 'unknown' {
    if ((CANONICAL_TIERS as readonly string[]).includes(tier)) return tier as CanonicalTier;
    return 'unknown';
}

export default {
    CANONICAL_TIERS,
    TIER_LIMITS,
    uiTierFromCanonical,
};
