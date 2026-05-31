import { describe, expect, it } from 'vitest';
import { CANONICAL_BILLING_PLANS, findPlanByStripePriceId, hasPlanFeature } from '../../../shared/billing/plans.js';
import { deriveUsagePeriod } from '../services/entitlements.js';

describe('canonical billing plan contract', () => {
  it('matches public pricing promises and locks paid evidence for Observer', () => {
    expect(CANONICAL_BILLING_PLANS.observer.auditLimit).toBe(3);
    expect(CANONICAL_BILLING_PLANS.starter.auditLimit).toBe(30);
    expect(CANONICAL_BILLING_PLANS.alignment.auditLimit).toBe(100);
    expect(CANONICAL_BILLING_PLANS.signal.auditLimit).toBe(400);
    expect(CANONICAL_BILLING_PLANS.scorefix.auditLimit).toBe(1);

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
    expect(hasPlanFeature('signal', 'whiteLabelReports')).toBe(true);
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
});
