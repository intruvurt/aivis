/**
 * 15 Dec 2026 readiness pass: plan features must be cumulative.
 * Before the fix, buildFeaturesFor() only applied each tier's own block, so
 * Alignment, Signal and Agency lost Starter features (bragEvidenceIds gates
 * citation query generation and citation tests), and Agency had none at all.
 */
import { describe, expect, it } from 'vitest';
import { CANONICAL_BILLING_PLANS, hasPlanFeature } from '@aivis/shared-types/server';

const LADDER = ['observer', 'starter', 'alignment', 'signal', 'agency'] as const;

describe('billing plan feature ladder', () => {
  it('every subscription tier keeps all features of the tiers below it', () => {
    for (let i = 1; i < LADDER.length; i++) {
      const lower = CANONICAL_BILLING_PLANS[LADDER[i - 1]].features as Record<string, boolean>;
      const higher = CANONICAL_BILLING_PLANS[LADDER[i]].features as Record<string, boolean>;
      for (const [key, on] of Object.entries(lower)) {
        if (on) expect(higher[key], `${LADDER[i]} lost ${key} that ${LADDER[i - 1]} has`).toBe(true);
      }
    }
  });

  it('Starter-gated citation features are open to every paid subscription tier', () => {
    for (const tier of ['starter', 'alignment', 'signal', 'agency']) {
      expect(hasPlanFeature(tier, 'bragEvidenceIds'), tier).toBe(true);
      expect(hasPlanFeature(tier, 'fixRecommendations'), tier).toBe(true);
    }
    expect(hasPlanFeature('observer', 'bragEvidenceIds')).toBe(false);
  });

  it('Alignment features reach Signal and Agency; apiAccess starts at Alignment like TIER_LIMITS', () => {
    for (const tier of ['alignment', 'signal', 'agency']) {
      expect(hasPlanFeature(tier, 'competitorRetrievalAnalysis'), tier).toBe(true);
      expect(hasPlanFeature(tier, 'apiAccess'), tier).toBe(true);
    }
    expect(hasPlanFeature('starter', 'apiAccess')).toBe(false);
  });

  it('white-label branding is Agency only (plan features and TIER_LIMITS agree)', async () => {
    const { TIER_LIMITS } = await import('@aivis/shared-types/types/index');
    for (const tier of ['observer', 'starter', 'alignment', 'signal', 'scorefix']) {
      expect(hasPlanFeature(tier, 'whiteLabelReports'), tier).toBe(false);
      expect((TIER_LIMITS as any)[tier].hasWhiteLabel, tier).toBe(false);
    }
    expect(hasPlanFeature('agency', 'whiteLabelReports')).toBe(true);
    expect((TIER_LIMITS as any).agency.hasWhiteLabel).toBe(true);
  });

  it('Score Fix one-time features stay off the subscription ladder, and Score Fix is unchanged', () => {
    for (const tier of LADDER) {
      expect(hasPlanFeature(tier, 'githubAutofixPr'), tier).toBe(false);
      expect(hasPlanFeature(tier, 'singleUrlDeepAudit'), tier).toBe(false);
    }
    expect(hasPlanFeature('scorefix', 'githubAutofixPr')).toBe(true);
    expect(hasPlanFeature('scorefix', 'bragEvidenceIds')).toBe(false);
  });
});
