/**
 * ScoreFix purchases must come with 250 repair credits (16 Dec 2026). Before,
 * the Stripe webhook only unlocked the feature, so every new buyer got
 * INSUFFICIENT_CREDITS on the first 10-credit job.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;
const ledger: Row[] = [];
let packBalance = 0;

const fakeDb = {
  query: vi.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes('SELECT id FROM credit_ledger')) {
      return { rows: ledger.filter((r) => r.user_id === params[0] && r.request_id === params[1]).map((r) => ({ id: r.id })) };
    }
    if (sql.includes('SELECT delta FROM credit_ledger')) {
      return { rows: ledger.filter((r) => r.user_id === params[0] && r.request_id === params[1]).map((r) => ({ delta: r.delta })) };
    }
    if (sql.includes('INSERT INTO scan_pack_credits')) {
      packBalance += Number(params[1] || 0);
      return { rows: [] };
    }
    if (sql.includes('UPDATE scan_pack_credits')) {
      packBalance = Math.max(0, packBalance - Number(params[1] || 0));
      return { rows: [] };
    }
    return { rows: [] };
  }),
};

vi.mock('../services/creditLedger.js', () => ({
  appendCreditLedgerEvent: vi.fn(async (args: any) => {
    ledger.push({ id: `l${ledger.length}`, user_id: args.userId, request_id: args.requestId, delta: args.delta, type: args.type });
    return { inserted: true };
  }),
  getCreditLedgerBalance: vi.fn(async (userId: string) =>
    Math.max(ledger.filter((r) => r.user_id === userId).reduce((sum, r) => sum + r.delta, 0), packBalance)),
  withCreditDecisionLock: vi.fn(async (_u: string, _r: string, fn: () => any) => fn()),
}));
vi.mock('../services/notificationService.js', () => ({ createUserNotification: vi.fn(async () => undefined) }));
vi.mock('../services/postgresql.js', () => ({
  getPool: () => fakeDb,
  executeTransaction: async (fn: (c: any) => any) => fn(fakeDb),
}));

import {
  grantScoreFixRepairCredits,
  revokeScoreFixRepairCredits,
  SCOREFIX_REPAIR_CREDITS,
} from '../services/scanPackCredits.js';

describe('ScoreFix repair credits', () => {
  beforeEach(() => {
    ledger.length = 0;
    packBalance = 0;
    vi.clearAllMocks();
  });

  it('grants 250 credits for a purchase, enough for 25 ten-credit jobs', async () => {
    const result = await grantScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_1', provider: 'stripe' }, fakeDb);
    expect(SCOREFIX_REPAIR_CREDITS).toBe(250);
    expect(result).toMatchObject({ granted: true, creditsAdded: 250, totalRemaining: 250 });
    expect(ledger).toHaveLength(1);
    expect(ledger[0].request_id).toBe('scorefix:grant:cs_1');
    expect(packBalance).toBe(250);
  });

  it('never grants twice for the same purchase (webhook replay)', async () => {
    await grantScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_1', provider: 'stripe' }, fakeDb);
    const again = await grantScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_1', provider: 'stripe' }, fakeDb);
    expect(again.granted).toBe(false);
    expect(ledger).toHaveLength(1);
    expect(packBalance).toBe(250);
  });

  it('grants separately for a second purchase', async () => {
    await grantScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_1', provider: 'stripe' }, fakeDb);
    const second = await grantScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'paypal:ord_9', provider: 'paypal' }, fakeDb);
    expect(second.granted).toBe(true);
    expect(packBalance).toBe(500);
  });

  it('rejects a grant without a purchase reference', async () => {
    await expect(grantScoreFixRepairCredits({ userId: 'u1', purchaseRef: ' ', provider: 'stripe' }, fakeDb)).rejects.toThrow();
    expect(ledger).toHaveLength(0);
  });

  it('on refund takes back only unspent credits, once', async () => {
    await grantScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_1', provider: 'stripe' }, fakeDb);
    // Two jobs ran (20 credits).
    ledger.push({ id: 'spend', user_id: 'u1', request_id: 'job', delta: -20, type: 'usage' });
    packBalance -= 20;
    const first = await revokeScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_1' }, fakeDb);
    expect(first.revoked).toBe(230);
    const second = await revokeScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_1' }, fakeDb);
    expect(second.revoked).toBe(0);
    expect(packBalance).toBe(0);
  });

  it('revokes nothing for a purchase that was never granted', async () => {
    const result = await revokeScoreFixRepairCredits({ userId: 'u1', purchaseRef: 'cs_unknown' }, fakeDb);
    expect(result.revoked).toBe(0);
  });
});
