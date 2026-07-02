import type { CanonicalTier, TierLimits } from '@aivis/shared-types';
import { PRICING, getTierLimitsForUser } from '@aivis/shared-types';

export type AiVisTier = CanonicalTier;
export type AiVISTier = AiVisTier;

/**
 * Enforcement fields surfaced from the canonical TIER_LIMITS contract in
 * @aivis/shared-types — never hardcoded here. getClientTierLimits() merges them
 * in from getTierLimitsForUser() so UI gating always matches enforcement.
 */
type TierEnforcementView = Pick<
  TierLimits,
  'hasApiAccess' | 'hasAutoFixPR' | 'hasTeamWorkspaces' | 'maxTeamMembers'
>;

type TierDisplayView = {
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

export type TierLimitView = TierDisplayView & TierEnforcementView;

const CLIENT_TIER_DISPLAY: Record<AiVisTier, TierDisplayView> = {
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

function mergeWithEnforcement(tier: AiVisTier): TierLimitView {
  const canonical = getTierLimitsForUser(tier);
  return {
    ...CLIENT_TIER_DISPLAY[tier],
    hasApiAccess: canonical.hasApiAccess,
    hasAutoFixPR: canonical.hasAutoFixPR,
    hasTeamWorkspaces: canonical.hasTeamWorkspaces,
    maxTeamMembers: canonical.maxTeamMembers,
  };
}

export function getClientTierLimits(tier: AiVisTier | string | null | undefined): TierLimitView {
  if (!tier || !(tier in CLIENT_TIER_DISPLAY)) {
    return mergeWithEnforcement('observer');
  }
  return mergeWithEnforcement(tier as AiVisTier);
}

export function getTierLabel(tier: AiVisTier | string | null | undefined): string {
  return getClientTierLimits(tier).label;
}

export function formatTierLimit(value: number | 'custom'): string {
  return value === 'custom' ? 'Custom' : String(value);
}
