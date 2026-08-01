import {
    TIER_LIMITS as CANONICAL_TIER_LIMITS,
    TRIAL_LIMIT_MODIFIER as CANONICAL_TRIAL_LIMIT_MODIFIER,
    UI_DISPLAY_NAMES,
    uiTierFromCanonical as canonicalUiTierFromCanonical,
    getTierDisplayName,
    getTierPositioning,
    getTierAudience,
    getTierLimitsForUser,
    getTierLimits,
} from '../types/index.js';

export const CANONICAL_TIERS = [
    'observer',
    'starter',
    'alignment',
    'signal',
    'agency',
    'scorefix',
] as const;

export type CanonicalTier = (typeof CANONICAL_TIERS)[number];

export const TIER_LIMITS = CANONICAL_TIER_LIMITS;
export const TRIAL_LIMIT_MODIFIER = CANONICAL_TRIAL_LIMIT_MODIFIER;

export function uiTierFromCanonical(tier: string): CanonicalTier | 'unknown' {
    const normalized = canonicalUiTierFromCanonical(tier as any);
    if ((CANONICAL_TIERS as readonly string[]).includes(normalized)) {
        return normalized as CanonicalTier;
    }
    return 'unknown';
}

export {
    UI_DISPLAY_NAMES,
    getTierDisplayName,
    getTierPositioning,
    getTierAudience,
    getTierLimitsForUser,
    getTierLimits,
};

export default {
    CANONICAL_TIERS,
    TIER_LIMITS,
    uiTierFromCanonical,
    TRIAL_LIMIT_MODIFIER,
};
