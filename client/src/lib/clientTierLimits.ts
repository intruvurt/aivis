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

export type AiVISTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

export type TierLimitView = {
  label: string;
  auditsPerMonth: number | 'custom';
  reports: number | 'custom';
  scoreHistory: boolean;
  publicShareReports: boolean;
  tamAgent: 'none' | 'basic' | 'advanced';
  remediation: 'none' | 'guided' | 'advanced' | 'done-with-you';
};

export const CLIENT_TIER_LIMITS: Record<AiVISTier, TierLimitView> = {
  observer: {
    label: 'Observer',
    auditsPerMonth: 1,
    reports: 1,
    scoreHistory: false,
    publicShareReports: true,
    tamAgent: 'none',
    remediation: 'none',
  },
  starter: {
    label: 'Starter',
    auditsPerMonth: 5,
    reports: 5,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'basic',
    remediation: 'guided',
  },
  alignment: {
    label: 'Alignment',
    auditsPerMonth: 15,
    reports: 15,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'guided',
  },
  signal: {
    label: 'Signal',
    auditsPerMonth: 40,
    reports: 40,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'advanced',
  },
  agency: {
    label: 'Agency',
    auditsPerMonth: 'custom',
    reports: 'custom',
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'advanced',
  },
  scorefix: {
    label: 'ScoreFix',
    auditsPerMonth: 'custom',
    reports: 'custom',
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'done-with-you',
  },
};

export function getClientTierLimits(tier: AiVISTier | string | null | undefined): TierLimitView {
  if (!tier || !(tier in CLIENT_TIER_LIMITS)) {
    return CLIENT_TIER_LIMITS.observer;
  }

  return CLIENT_TIER_LIMITS[tier as AiVISTier];
}

export function getTierLabel(tier: AiVISTier | string | null | undefined): string {
  return getClientTierLimits(tier).label;
}

export function formatTierLimit(value: number | 'custom'): string {
  return value === 'custom' ? 'Custom' : String(value);

};
