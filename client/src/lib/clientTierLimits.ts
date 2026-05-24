// client/src/lib/clientTierLimits.ts
// Client-safe tier limits and helpers for AiVIS
import type { CanonicalTier, TierLimits } from '../../../shared/types';
import { TIER_LIMITS } from '../../../shared/types';

// Defensive: Only expose a safe subset for client use
export function getClientTierLimits(tier: CanonicalTier | string | null | undefined): TierLimits {
    if (!tier || !(tier in TIER_LIMITS)) {
        return TIER_LIMITS.observer;
    }
    return TIER_LIMITS[tier as CanonicalTier];
}

export function getTierLabel(tier: CanonicalTier | string | null | undefined): string {
    switch (tier) {
        case 'observer': return 'Observer';
        case 'starter': return 'Starter';
        case 'alignment': return 'Alignment';
        case 'signal': return 'Signal';
        case 'agency': return 'Agency';
        case 'scorefix': return 'Score Fix';
        default: return 'Observer';
    }
}

export function formatTierLimit(value: number | string): string {
    if (value === -1) return 'Unlimited';
    if (value === 0) return 'None';
    if (typeof value === 'string') return value.charAt(0).toUpperCase() + value.slice(1);
    return String(value);
}
