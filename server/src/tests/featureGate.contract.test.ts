import { describe, expect, it } from 'vitest';
import {
  TIER_LIMITS,
  meetsMinimumTier,
  type CanonicalTier,
} from '../../../shared/types.js';
import { getTierFeatures, hasFeatureAccess, type GatedFeature } from '../middleware/featureGate.js';

const TIERS: CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'];

const BOOLEAN_FEATURES: Array<{ feature: GatedFeature; key: keyof typeof TIER_LIMITS.observer }> = [
  { feature: 'exports', key: 'hasExports' },
  { feature: 'forceRefresh', key: 'hasForceRefresh' },
  { feature: 'apiAccess', key: 'hasApiAccess' },
  { feature: 'whiteLabel', key: 'hasWhiteLabel' },
  { feature: 'scheduledRescans', key: 'hasScheduledRescans' },
  { feature: 'reportHistory', key: 'hasReportHistory' },
  { feature: 'shareableLink', key: 'hasShareableLink' },
  { feature: 'mentionDigests', key: 'hasMentionDigests' },
  { feature: 'nicheDiscovery', key: 'hasNicheDiscovery' },
  { feature: 'tripleCheck', key: 'hasTripleCheck' },
  { feature: 'alertIntegrations', key: 'hasAlertIntegrations' },
  { feature: 'automationWorkflows', key: 'hasAutomationWorkflows' },
  { feature: 'priorityQueue', key: 'hasPriorityQueue' },
  { feature: 'autoPR', key: 'hasAutoFixPR' },
  { feature: 'batchRemediation', key: 'hasBatchRemediation' },
  { feature: 'evidenceLinkedPRs', key: 'hasEvidenceLinkedPRs' },
  { feature: 'continuousLedgerRepair', key: 'hasContinuousLedgerRepair' },
  { feature: 'ledgerWatchMode', key: 'hasLedgerWatchMode' },
  { feature: 'evidenceDeltaTracking', key: 'hasEvidenceDeltaTracking' },
  { feature: 'agencyDashboard', key: 'hasAgencyDashboard' },
  { feature: 'bulkFix', key: 'hasBulkFix' },
  { feature: 'orgBranding', key: 'hasOrgBranding' },
  { feature: 'embedWidgets', key: 'hasEmbedWidgets' },
  { feature: 'industryBenchmarks', key: 'hasIndustryBenchmarks' },
];

const MINIMUM_TIER_FEATURES: Array<{ feature: GatedFeature; minimumTier: CanonicalTier }> = [
  { feature: 'documentUpload', minimumTier: 'alignment' },
  { feature: 'reverseEngineer', minimumTier: 'alignment' },
  { feature: 'authorityCheck', minimumTier: 'alignment' },
  { feature: 'citationTesting', minimumTier: 'signal' },
];

describe('featureGate contract', () => {
  it('exposes the full gated feature set', () => {
    const featureKeys = Object.keys(getTierFeatures('observer')).sort();

    expect(featureKeys).toEqual([
      'agencyDashboard',
      'alertIntegrations',
      'apiAccess',
      'autoPR',
      'automationWorkflows',
      'batchRemediation',
      'bulkFix',
      'citationTesting',
      'competitorDiff',
      'continuousLedgerRepair',
      'documentUpload',
      'embedWidgets',
      'evidenceDeltaTracking',
      'evidenceLinkedPRs',
      'exports',
      'forceRefresh',
      'industryBenchmarks',
      'ledgerWatchMode',
      'mentionDigests',
      'multiPageCrawl',
      'nicheDiscovery',
      'orgBranding',
      'priorityQueue',
      'reportHistory',
      'reverseEngineer',
      'authorityCheck',
      'scheduledRescans',
      'shareableLink',
      'tripleCheck',
      'whiteLabel',
    ].sort());
  });

  it('mirrors canonical tier limits for every feature and tier', () => {
    for (const tier of TIERS) {
      const features = getTierFeatures(tier);
      const limits = TIER_LIMITS[tier];

      for (const { feature, key } of BOOLEAN_FEATURES) {
        expect(features[feature]).toBe(Boolean(limits[key]));
        expect(hasFeatureAccess(tier, feature)).toBe(Boolean(limits[key]));
      }

      expect(features.multiPageCrawl).toBe(limits.pagesPerScan > 1);
      expect(features.competitorDiff).toBe(limits.competitors > 0);
      expect(hasFeatureAccess(tier, 'multiPageCrawl')).toBe(limits.pagesPerScan > 1);
      expect(hasFeatureAccess(tier, 'competitorDiff')).toBe(limits.competitors > 0);

      for (const { feature, minimumTier } of MINIMUM_TIER_FEATURES) {
        expect(features[feature]).toBe(meetsMinimumTier(tier, minimumTier));
        expect(hasFeatureAccess(tier, feature)).toBe(meetsMinimumTier(tier, minimumTier));
      }
    }
  });

  it('keeps the critical tier ladder intact for key unlocks', () => {
    expect(hasFeatureAccess('observer', 'exports')).toBe(false);
    expect(hasFeatureAccess('observer', 'apiAccess')).toBe(false);
    // Public share-link GENERATION is intentionally available on the free Observer
    // tier as a viral/growth lever (viewing a shared report is always public).
    // This is a deliberate product decision, surfaced on the Observer pricing card.
    expect(hasFeatureAccess('observer', 'shareableLink')).toBe(true);
    expect(hasFeatureAccess('observer', 'multiPageCrawl')).toBe(true);

    expect(hasFeatureAccess('starter', 'exports')).toBe(true);
    expect(hasFeatureAccess('starter', 'shareableLink')).toBe(true);
    expect(hasFeatureAccess('starter', 'apiAccess')).toBe(false);

    expect(hasFeatureAccess('alignment', 'apiAccess')).toBe(true);
    expect(hasFeatureAccess('alignment', 'scheduledRescans')).toBe(true);
    expect(hasFeatureAccess('alignment', 'multiPageCrawl')).toBe(true);

    expect(hasFeatureAccess('signal', 'tripleCheck')).toBe(true);
    expect(hasFeatureAccess('signal', 'alertIntegrations')).toBe(true);
    expect(hasFeatureAccess('signal', 'automationWorkflows')).toBe(true);
    expect(hasFeatureAccess('signal', 'priorityQueue')).toBe(true);
    expect(hasFeatureAccess('signal', 'bulkFix')).toBe(true);

    expect(hasFeatureAccess('scorefix', 'bulkFix')).toBe(true);
    expect(hasFeatureAccess('scorefix', 'agencyDashboard')).toBe(false);
  });

  it('keeps scorefix-only ledger repair booleans on the canonical tier limits object', () => {
    const repairFlags = ['hasContinuousLedgerRepair', 'hasLedgerWatchMode', 'hasEvidenceDeltaTracking'] as const;

    for (const flag of repairFlags) {
      expect(TIER_LIMITS.observer[flag]).toBe(false);
      expect(TIER_LIMITS.starter[flag]).toBe(false);
      expect(TIER_LIMITS.alignment[flag]).toBe(false);
      expect(TIER_LIMITS.signal[flag]).toBe(false);
      expect(TIER_LIMITS.agency[flag]).toBe(false);
      expect(TIER_LIMITS.scorefix[flag]).toBe(true);
    }
  });
});