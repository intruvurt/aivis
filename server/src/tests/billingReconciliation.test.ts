import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPoolQuery = vi.fn();

vi.mock('../services/postgresql.js', () => ({
  dbConfigured: true,
  getPool: () => ({ query: mockPoolQuery }),
}));

import { reconcileEntitlementBilling } from '../services/billingReconciliation.js';

describe('billingReconciliation', () => {
  beforeEach(() => {
    delete process.env.ELEVATED_TIER_ALLOWLIST_EMAILS;
    delete process.env.ADMIN_ELEVATED_ALLOWLIST_EMAILS;
    mockPoolQuery.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('treats payment lifecycle rows and active platform trials as valid billing context', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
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
    expect(entitledNoPaymentSql).toContain('FROM users u_sub');
    expect(entitledNoPaymentSql).toContain("NULLIF(BTRIM(u_sub.stripe_subscription_id), '') IS NOT NULL");
    expect(entitledNoPaymentSql).toContain("COALESCE(p.subscription_status, p.status) IN ('active', 'trialing', 'past_due', 'completed')");
    expect(entitledNoPaymentSql).toContain('trial_ends_at IS NOT NULL');
    expect(entitledNoPaymentSql).toContain('COALESCE(u.is_test, FALSE) = FALSE');

    const payingNoEntitlementSql = String(mockPoolQuery.mock.calls[2][0]);
    expect(payingNoEntitlementSql).toContain('COALESCE(u.is_test, FALSE) = FALSE');
    expect(payingNoEntitlementSql).toContain("LOWER(COALESCE(u.email, '')) = ANY($1::text[])");

    const totalSql = String(mockPoolQuery.mock.calls[3][0]);
    expect(totalSql).toContain("LOWER(COALESCE(email, '')) = ANY($2::text[])");
    expect(totalSql).toContain('trial_ends_at IS NOT NULL');
    expect(totalSql).toContain('COALESCE(is_test, FALSE) = FALSE');
    expect(console.info).toHaveBeenCalledWith('[BillingReconciliation] clean', {
      gapPercent: 0,
      manualGrants: 0,
      totalRecurringPaidUsers: 0,
    });
  });

  it('still reports paid-tier entitlements without billing evidence as critical gaps', async () => {
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [{ user_id: 'user-1', tier: 'signal' }] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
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
      manualGrants: 0,
      totalRecurringPaidUsers: 1,
    });
  });

  it('merges both elevated allowlist environment variables before reconciliation', async () => {
    process.env.ELEVATED_TIER_ALLOWLIST_EMAILS = 'Owner@Aivis.biz';
    process.env.ADMIN_ELEVATED_ALLOWLIST_EMAILS = 'analyst@aivis.biz, owner@aivis.biz, operator@aivis.biz';
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] });

    const report = await reconcileEntitlementBilling();

    expect(report.severity).toBe('ok');
    expect(mockPoolQuery.mock.calls[0][1]).toEqual([
      ['starter', 'alignment', 'signal', 'agency'],
      ['owner@aivis.biz', 'analyst@aivis.biz', 'operator@aivis.biz'],
    ]);
    expect(mockPoolQuery.mock.calls[1][1]).toEqual([
      ['starter', 'alignment', 'signal', 'agency'],
      ['owner@aivis.biz', 'analyst@aivis.biz', 'operator@aivis.biz'],
    ]);
    expect(mockPoolQuery.mock.calls[2][1]).toEqual([
      ['owner@aivis.biz', 'analyst@aivis.biz', 'operator@aivis.biz'],
    ]);
    expect(mockPoolQuery.mock.calls[3][1]).toEqual([
      ['starter', 'alignment', 'signal', 'agency'],
      ['owner@aivis.biz', 'analyst@aivis.biz', 'operator@aivis.biz'],
    ]);
  });

  it('excludes platform-owner elevated allowlist accounts from leakage totals', async () => {
    process.env.ELEVATED_TIER_ALLOWLIST_EMAILS = 'Owner@Aivis.biz, analyst@aivis.biz';
    mockPoolQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] })
      .mockResolvedValueOnce({ rows: [{ c: 0 }] });

    const report = await reconcileEntitlementBilling();

    expect(report.severity).toBe('ok');
    expect(mockPoolQuery.mock.calls[0][1]).toEqual([
      ['starter', 'alignment', 'signal', 'agency'],
      ['owner@aivis.biz', 'analyst@aivis.biz'],
    ]);
    expect(mockPoolQuery.mock.calls[1][1]).toEqual([
      ['starter', 'alignment', 'signal', 'agency'],
      ['owner@aivis.biz', 'analyst@aivis.biz'],
    ]);
    expect(mockPoolQuery.mock.calls[2][1]).toEqual([
      ['owner@aivis.biz', 'analyst@aivis.biz'],
    ]);
    expect(mockPoolQuery.mock.calls[3][1]).toEqual([
      ['starter', 'alignment', 'signal', 'agency'],
      ['owner@aivis.biz', 'analyst@aivis.biz'],
    ]);
  });
});
