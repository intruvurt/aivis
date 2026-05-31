import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPoolQuery = vi.fn();

vi.mock('../services/postgresql.js', () => ({
  dbConfigured: true,
  getPool: () => ({ query: mockPoolQuery }),
}));

import { reconcileEntitlementBilling } from '../services/billingReconciliation.js';

describe('billingReconciliation', () => {
  beforeEach(() => {
    mockPoolQuery.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('treats payment lifecycle rows and active platform trials as valid billing context', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] });

    const report = await reconcileEntitlementBilling();

    expect(report.severity).toBe('ok');
    expect(report.entitledNoPayment).toBe(0);
    expect(report.payingNoEntitlement).toBe(0);
    expect(report.totalRecurringPaidUsers).toBe(0);

    const entitledNoPaymentSql = String(mockPoolQuery.mock.calls[0][0]);
    expect(entitledNoPaymentSql).toContain('WITH active_billing AS');
    expect(entitledNoPaymentSql).toContain('FROM payments p');
    expect(entitledNoPaymentSql).toContain("COALESCE(p.subscription_status, p.status) IN ('active', 'trialing', 'past_due', 'completed')");
    expect(entitledNoPaymentSql).toContain('trial_ends_at IS NOT NULL');

    const totalSql = String(mockPoolQuery.mock.calls[2][0]);
    expect(totalSql).toContain('trial_ends_at IS NOT NULL');
    expect(console.info).toHaveBeenCalledWith('[BillingReconciliation] clean', {
      gapPercent: 0,
      totalRecurringPaidUsers: 0,
    });
  });

  it('still reports paid-tier entitlements without billing evidence as critical gaps', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [{ user_id: 'user-1', tier: 'signal' }] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
      .mockResolvedValueOnce({ rows: [{ c: 1 }] });

    const report = await reconcileEntitlementBilling();

    expect(report.severity).toBe('critical');
    expect(report.entitledNoPayment).toBe(1);
    expect(report.gapPercent).toBe(100);
    expect(report.sampleEntitledNoPayment).toEqual([{ user_id: 'user-1', tier: 'signal' }]);
    expect(console.error).toHaveBeenCalledWith('[BillingReconciliation] GAP DETECTED', {
      severity: 'critical',
      gapPercent: 100,
      entitledNoPayment: 1,
      payingNoEntitlement: 0,
      totalRecurringPaidUsers: 1,
    });
  });
});
