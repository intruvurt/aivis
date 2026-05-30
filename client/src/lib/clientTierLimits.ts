import type { CanonicalTier } from '../../../shared/types';

export type AiVisTier = CanonicalTier;
export type AiVISTier = AiVisTier;

export type TierLimitView = {
  label: string;
  auditsPerMonth: number | 'custom';
  pagesPerScan: number | 'custom';
  competitors: number | 'custom';
  reports: number | 'custom';
  scoreHistory: boolean;
  publicShareReports: boolean;
  tamAgent: 'none' | 'basic' | 'advanced';
  remediation: 'none' | 'guided' | 'advanced' | 'done-with-you';
};

export const CLIENT_TIER_LIMITS: Record<AiVisTier, TierLimitView> = {
  observer: {
    label: 'Observer',
    auditsPerMonth: 3,
    pagesPerScan: 2,
    competitors: 0,
    reports: 1,
    scoreHistory: false,
    publicShareReports: true,
    tamAgent: 'none',
    remediation: 'none',
  },
  starter: {
    label: 'Starter',
    auditsPerMonth: 15,
    pagesPerScan: 8,
    competitors: 0,
    reports: 5,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'basic',
    remediation: 'guided',
  },
  alignment: {
    label: 'Alignment',
    auditsPerMonth: 60,
    pagesPerScan: 35,
    competitors: 1,
    reports: 15,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'guided',
  },
  signal: {
    label: 'Signal',
    auditsPerMonth: 200,
    pagesPerScan: 100,
    competitors: 10,
    reports: 40,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'advanced',
  },
  agency: {
    label: 'Agency',
    auditsPerMonth: 1000,
    pagesPerScan: 200,
    competitors: 50,
    reports: 'custom',
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'advanced',
  },
  scorefix: {
    label: 'ScoreFix',
    auditsPerMonth: 250,
    pagesPerScan: 220,
    competitors: 10,
    reports: 'custom',
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'done-with-you',
  },
};

export function getClientTierLimits(tier: AiVisTier | string | null | undefined): TierLimitView {
  if (!tier || !(tier in CLIENT_TIER_LIMITS)) {
    return CLIENT_TIER_LIMITS.observer;
  }

  return CLIENT_TIER_LIMITS[tier as AiVisTier];
}

export function getTierLabel(tier: AiVisTier | string | null | undefined): string {
  return getClientTierLimits(tier).label;
}

export function formatTierLimit(value: number | 'custom'): string {
  return value === 'custom' ? 'Custom' : String(value);
}
