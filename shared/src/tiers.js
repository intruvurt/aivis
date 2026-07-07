export const CANONICAL_TIERS = [
    'observer',
    'starter',
    'alignment',
    'signal',
    'agency',
    'scorefix',
];
export const TIER_LIMITS = {
    observer: { scansPerMonth: 3 },
    starter: { scansPerMonth: 15 },
    alignment: { scansPerMonth: 60 },
    signal: { scansPerMonth: 200 },
    agency: { scansPerMonth: 1000 },
    scorefix: { scansPerMonth: 250 },
};
export function uiTierFromCanonical(tier) {
    if (CANONICAL_TIERS.includes(tier))
        return tier;
    return 'unknown';
}
export default {
    CANONICAL_TIERS,
    TIER_LIMITS,
    uiTierFromCanonical,
};
