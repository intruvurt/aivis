import type { CanonicalTier } from '../../../shared/types';
import { PRICING } from '../../../shared/types';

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
    auditsPerMonth: PRICING.observer.limits.scans,
    pagesPerScan: 2,
    competitors: PRICING.observer.limits.competitors,
    reports: 1,
    scoreHistory: false,
    publicShareReports: true,
    tamAgent: 'none',
    remediation: 'none',
  },
  starter: {
    label: 'Starter',
    auditsPerMonth: PRICING.starter.limits.scans,
    pagesPerScan: 8,
    competitors: PRICING.starter.limits.competitors,
    reports: 5,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'basic',
    remediation: 'guided',
  },
  alignment: {
    label: 'Alignment',
    auditsPerMonth: PRICING.alignment.limits.scans,
    pagesPerScan: 35,
    competitors: PRICING.alignment.limits.competitors,
    reports: 15,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'guided',
  },
  signal: {
    label: 'Signal',
    auditsPerMonth: PRICING.signal.limits.scans,
    pagesPerScan: 100,
    competitors: PRICING.signal.limits.competitors,
    reports: 40,
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'advanced',
  },
  agency: {
    label: 'Agency',
    auditsPerMonth: PRICING.agency.limits.scans,
    pagesPerScan: 200,
    competitors: PRICING.agency.limits.competitors,
    reports: 'custom',
    scoreHistory: true,
    publicShareReports: true,
    tamAgent: 'advanced',
    remediation: 'advanced',
  },
  scorefix: {
    label: 'ScoreFix',
    auditsPerMonth: PRICING.scorefix.limits.scans,
    pagesPerScan: 220,
    competitors: PRICING.scorefix.limits.competitors,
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
