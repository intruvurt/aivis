import { describe, expect, it } from 'vitest';
import { TIER_LIMITS, meetsMinimumTier, type CanonicalTier } from '@aivis/shared-types';
import { TIER_PAGES_CONFIG } from './sitemapExpansions.js';

const TIER_SLUGS: CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal', 'scorefix'];

function getTierPageFeatures(tier: CanonicalTier): string[] {
  const page = TIER_PAGES_CONFIG.find((entry) => entry.slug === tier);
  if (!page) {
    throw new Error(`Missing tier page config for ${tier}`);
  }
  return page.features;
}

describe('tier page feature generation', () => {
  it('mirrors canonical limits for key unlocks', () => {
    for (const tier of TIER_SLUGS) {
      const features = getTierPageFeatures(tier);
      const limits = TIER_LIMITS[tier];

      expect(features.some((feature) => /multi-format exports/i.test(feature))).toBe(
        limits.hasExports
      );
      expect(features.some((feature) => /shareable public report link/i.test(feature))).toBe(
        limits.hasShareableLink
      );
      expect(features.some((feature) => /api access/i.test(feature))).toBe(limits.hasApiAccess);
      expect(features.some((feature) => /scheduled rescans/i.test(feature))).toBe(
        limits.hasScheduledRescans
      );
      expect(
        features.some((feature) => feature.includes(`${limits.cacheDays}-day report history`))
      ).toBe(limits.hasReportHistory);
      expect(features.some((feature) => /triple-check citation pipeline/i.test(feature))).toBe(
        limits.hasTripleCheck
      );
      expect(features.some((feature) => /queued export jobs \+ export logs/i.test(feature))).toBe(
        meetsMinimumTier(tier, 'alignment')
      );
    }
  });

  it('does not advertise exports on Observer, but does advertise share links', () => {
    const features = getTierPageFeatures('observer');

    expect(features.some((feature) => /multi-format exports/i.test(feature))).toBe(false);
    // Observer includes shareable public report links (TIER_LIMITS.observer.hasShareableLink).
    expect(features.some((feature) => /shareable public report link/i.test(feature))).toBe(true);
  });
});
