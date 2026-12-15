import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANONICAL_BILLING_PLANS, canonicalizeBillingTier, findPlanByStripePriceId, hasPlanFeature } from '@aivis/shared-types/server';
import { deriveUsagePeriod } from '../services/entitlements.js';

describe('canonical billing plan contract', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it('matches public pricing promises and locks paid evidence for Observer', () => {
    expect(CANONICAL_BILLING_PLANS.observer.auditLimit).toBe(3);
    expect(CANONICAL_BILLING_PLANS.starter.auditLimit).toBe(30);
    expect(CANONICAL_BILLING_PLANS.alignment.auditLimit).toBe(100);
    expect(CANONICAL_BILLING_PLANS.signal.auditLimit).toBe(400);
    expect(CANONICAL_BILLING_PLANS.scorefix.auditLimit).toBe(250);

    expect(hasPlanFeature('observer', 'dimensionScores')).toBe(true);
    expect(hasPlanFeature('observer', 'citeLedgerScore')).toBe(true);
    expect(hasPlanFeature('observer', 'bragEvidenceIds')).toBe(false);
    expect(hasPlanFeature('observer', 'competitorAnalysis')).toBe(false);
    expect(hasPlanFeature('observer', 'priorityFixPacks')).toBe(false);
  });

  it('gates Starter, Alignment, Signal, and Score Fix features exactly by contract', () => {
    expect(hasPlanFeature('starter', 'bragEvidenceIds')).toBe(true);
    expect(hasPlanFeature('starter', 'fixRecommendations')).toBe(true);
    expect(hasPlanFeature('starter', 'multiModelValidation')).toBe(false);
    expect(hasPlanFeature('starter', 'githubPrGeneration')).toBe(false);

    expect(hasPlanFeature('alignment', 'competitorRetrievalAnalysis')).toBe(true);
    expect(hasPlanFeature('alignment', 'historicalScoreTracking')).toBe(true);
    expect(hasPlanFeature('alignment', 'priorityFixPacks')).toBe(true);
    expect(hasPlanFeature('alignment', 'tripleCheckConsensus')).toBe(false);

    expect(hasPlanFeature('signal', 'tripleCheckPipeline')).toBe(true);
    expect(hasPlanFeature('signal', 'multiModelConsensus')).toBe(true);
    expect(hasPlanFeature('signal', 'whiteLabelReports')).toBe(false);
    expect(hasPlanFeature('agency', 'whiteLabelReports')).toBe(true);
    expect(hasPlanFeature('signal', 'apiAccess')).toBe(true);
    expect(hasPlanFeature('signal', 'githubPrGeneration')).toBe(false);

    expect(hasPlanFeature('scorefix', 'singleUrlDeepAudit')).toBe(true);
    expect(hasPlanFeature('scorefix', 'githubAutofixPr')).toBe(true);
    expect(hasPlanFeature('scorefix', 'schemaPatchFiles')).toBe(true);
    expect(hasPlanFeature('scorefix', 'reAuditIncluded')).toBe(true);
  });

  it('maps Stripe price IDs only from canonical environment-backed config', () => {
    const priceId = CANONICAL_BILLING_PLANS.starter.priceMonthly;
    if (priceId) {
      expect(findPlanByStripePriceId(priceId)).toEqual({ planKey: 'starter', interval: 'monthly' });
    } else {
      expect(findPlanByStripePriceId('price_missing')).toBeNull();
    }
  });

  it('normalizes legacy billing aliases to canonical tiers', () => {
    expect(canonicalizeBillingTier('free')).toBe('observer');
    expect(canonicalizeBillingTier('core')).toBe('alignment');
    expect(canonicalizeBillingTier('premium')).toBe('signal');
    expect(canonicalizeBillingTier('business')).toBe('signal');
    expect(canonicalizeBillingTier('enterprise')).toBe('signal');
    expect(canonicalizeBillingTier('whitelabel')).toBe('signal');
    expect(canonicalizeBillingTier('buyout')).toBe('signal');
    expect(canonicalizeBillingTier('pro')).toBe('alignment');
  });

  it('accepts legacy Stripe price environment aliases used by production deployment docs', async () => {
    vi.resetModules();
    vi.stubEnv('STRIPE_STARTER_MONTHLY_PRICE_ID', 'price_1234567890starter');
    vi.stubEnv('STRIPE_STARTER_YEARLY_PRICE_ID', 'price_1234567890startyr');
    vi.stubEnv('STRIPE_ALIGNMENT_MONTHLY_PRICE_ID', 'price_1234567890alignm');
    vi.stubEnv('STRIPE_ALIGNMENT_YEARLY_PRICE_ID', 'price_1234567890aligny');
    vi.stubEnv('STRIPE_SIGNAL_MONTHLY_PRICE_ID', 'price_1234567890signalm');
    vi.stubEnv('STRIPE_SIGNAL_YEARLY_PRICE_ID', 'price_1234567890signaly');
    vi.stubEnv('STRIPE_AGENCY_MONTHLY_PRICE_ID', 'price_1234567890agencm');
    vi.stubEnv('STRIPE_AGENCY_YEARLY_PRICE_ID', 'price_1234567890agency');
    vi.stubEnv('STRIPE_SCOREFIX_PRICE_ID', 'price_1234567890scoref');

    const plans = await import('@aivis/shared-types/server');

    expect(plans.CANONICAL_BILLING_PLANS.starter.priceMonthly).toBe('price_1234567890starter');
    expect(plans.CANONICAL_BILLING_PLANS.alignment.priceYearly).toBe('price_1234567890aligny');
    expect(plans.CANONICAL_BILLING_PLANS.signal.priceMonthly).toBe('price_1234567890signalm');
    expect(plans.CANONICAL_BILLING_PLANS.agency.priceYearly).toBe('price_1234567890agency');
    expect(plans.CANONICAL_BILLING_PLANS.scorefix.priceOneTime).toBe('price_1234567890scoref');
    expect(plans.findPlanByStripePriceId('price_1234567890scoref')).toEqual({ planKey: 'scorefix', interval: 'one_time' });

    vi.stubEnv('ENABLE_STRIPE_SCOREFIX_CHECKOUT', 'true');
    const stripeConfig = await import('../config/stripeConfig.js');
    expect(stripeConfig.validateStripeConfig().missingPrices).toEqual([]);
  });

  it('resets yearly subscriptions into monthly usage buckets because audits are promised per month', () => {
    const period = deriveUsagePeriod({
      planKey: 'signal',
      interval: 'yearly',
      currentPeriodStart: '2026-01-15T00:00:00.000Z',
      currentPeriodEnd: '2027-01-15T00:00:00.000Z',
      now: new Date('2026-05-31T12:00:00.000Z'),
    });
    expect(period.source).toBe('yearly_month_bucket');
    expect(period.start.toISOString()).toBe('2026-05-01T00:00:00.000Z');
    expect(period.end.toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });
  it('proves each public pricing promise is either runnable or locked by canonical plan gates', () => {
    const plan = CANONICAL_BILLING_PLANS;

    expect(plan.observer.auditLimit).toBe(3);
    expect(plan.observer.features.bragEvidenceIds).toBe(false);
    expect(plan.observer.features.competitorRetrievalAnalysis).toBe(false);
    expect(plan.observer.features.priorityFixPacks).toBe(false);

    expect(plan.starter.auditLimit).toBe(30);
    expect(plan.starter.features.bragEvidenceIds).toBe(true);
    expect(plan.starter.features.priorityRankedFindings).toBe(true);
    expect(plan.starter.features.fixRecommendations).toBe(true);
    expect(plan.starter.features.multiModelValidation).toBe(false);
    expect(plan.starter.features.githubPrGeneration).toBe(false);

    expect(plan.alignment.auditLimit).toBe(100);
    expect(plan.alignment.features.competitorRetrievalAnalysis).toBe(true);
    expect(plan.alignment.features.historicalScoreTracking).toBe(true);
    expect(plan.alignment.features.priorityFixPacks).toBe(true);
    expect(plan.alignment.features.tripleCheckConsensus).toBe(false);
    expect(plan.alignment.trialDays).toBe(14);

    expect(plan.signal.auditLimit).toBe(400);
    expect(plan.signal.features.tripleCheckPipeline).toBe(true);
    expect(plan.signal.features.multiModelConsensus).toBe(true);
    expect(plan.signal.features.whiteLabelReports).toBe(false);
    expect(plan.agency.features.whiteLabelReports).toBe(true);
    expect(plan.signal.features.apiAccess).toBe(true);
    expect(plan.signal.features.githubPrGeneration).toBe(false);

    expect(plan.scorefix.purchaseType).toBe('one_time');
    expect(plan.scorefix.auditLimit).toBe(250);
    expect(plan.scorefix.reAuditWindowDays).toBe(30);
    expect(plan.scorefix.features.singleUrlDeepAudit).toBe(true);
    expect(plan.scorefix.features.githubAutofixPr).toBe(true);
    expect(plan.scorefix.features.schemaPatchFiles).toBe(true);
    expect(plan.scorefix.features.reAuditIncluded).toBe(true);
  });

});
