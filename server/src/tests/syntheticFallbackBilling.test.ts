import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { currentDir } from '../utils/runtimePaths.js';
import {
  refundSyntheticAuditUsage,
  SYNTHETIC_FALLBACK_FUNDING_SOURCE,
  PROCESSING_FAILED_FUNDING_SOURCE,
  THIN_CONTENT_FUNDING_SOURCE,
} from '../services/syntheticAuditBilling.js';

const __dirname = currentDir(import.meta.url);
const SERVER_ENTRY = path.resolve(__dirname, '..', 'server.ts');
const INCREMENT_USAGE = path.resolve(__dirname, '..', 'middleware', 'incrementUsage.ts');

function makeDeps(opts: { txFails?: boolean; releaseFails?: boolean; released?: boolean } = {}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const executeTransaction = vi.fn(async (fn: any) => {
    if (opts.txFails) throw new Error('db down');
    return fn({
      query: async (sql: string, params: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
    });
  });
  const releaseUsage = vi.fn(async () => {
    if (opts.releaseFails) throw new Error('ledger down');
    return opts.released === false ? null : { id: 'res_1' };
  });
  return { queries, executeTransaction, releaseUsage };
}

describe('refundSyntheticAuditUsage', () => {
  it('refunds metered monthly scans and releases the usage reservation', async () => {
    const deps = makeDeps();
    const billing = await refundSyntheticAuditUsage({
      userId: 'user_1',
      requestId: 'req_1',
      dailyIncrements: 2,
      reservationId: 'res_1',
      deps: deps as any,
    });

    expect(billing).toMatchObject({
      charged: false,
      credits_charged: 0,
      funding_source: SYNTHETIC_FALLBACK_FUNDING_SOURCE,
      monthly_scans_refunded: 2,
      usage_reservation_released: true,
    });
    expect(billing.refund_errors).toBeUndefined();
    expect(deps.queries).toHaveLength(1);
    expect(deps.queries[0].sql).toMatch(/UPDATE usage_daily/);
    expect(deps.queries[0].sql).toMatch(/GREATEST\(requests - \$2, 0\)/);
    expect(deps.queries[0].params).toEqual(['user_1', 2]);
    expect(deps.releaseUsage).toHaveBeenCalledWith('res_1', {
      reason: 'synthetic_fallback_not_billed',
    });
  });

  it('touches nothing when the request metered no usage', async () => {
    const deps = makeDeps();
    const billing = await refundSyntheticAuditUsage({
      userId: 'user_1',
      requestId: 'req_2',
      dailyIncrements: 0,
      deps: deps as any,
    });

    expect(billing.charged).toBe(false);
    expect(billing.monthly_scans_refunded).toBe(0);
    expect(billing.usage_reservation_released).toBe(false);
    expect(deps.executeTransaction).not.toHaveBeenCalled();
    expect(deps.releaseUsage).not.toHaveBeenCalled();
  });

  it('ignores negative, fractional and non-numeric increment counts', async () => {
    for (const dailyIncrements of [-3, Number.NaN, 'abc' as any]) {
      const deps = makeDeps();
      const billing = await refundSyntheticAuditUsage({
        userId: 'user_1',
        requestId: 'req_3',
        dailyIncrements,
        deps: deps as any,
      });
      expect(billing.monthly_scans_refunded).toBe(0);
      expect(deps.executeTransaction).not.toHaveBeenCalled();
    }

    const deps = makeDeps();
    await refundSyntheticAuditUsage({
      userId: 'user_1',
      requestId: 'req_3b',
      dailyIncrements: 1.9,
      deps: deps as any,
    });
    expect(deps.queries[0].params).toEqual(['user_1', 1]);
  });

  it('does not refund without a user id', async () => {
    const deps = makeDeps();
    const billing = await refundSyntheticAuditUsage({
      userId: '',
      requestId: 'req_4',
      dailyIncrements: 1,
      deps: deps as any,
    });
    expect(billing.monthly_scans_refunded).toBe(0);
    expect(deps.executeTransaction).not.toHaveBeenCalled();
  });

  it('never throws when the refund or release fails, and still reports not charged', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const deps = makeDeps({ txFails: true, releaseFails: true });
    const billing = await refundSyntheticAuditUsage({
      userId: 'user_1',
      requestId: 'req_5',
      dailyIncrements: 1,
      reservationId: 'res_5',
      deps: deps as any,
    });
    errSpy.mockRestore();

    expect(billing.charged).toBe(false);
    expect(billing.credits_charged).toBe(0);
    expect(billing.monthly_scans_refunded).toBe(0);
    expect(billing.usage_reservation_released).toBe(false);
    expect(billing.refund_errors).toHaveLength(2);
  });

  it('labels thin-content refunds with their own reason and release tag', async () => {
    const deps = makeDeps();
    const billing = await refundSyntheticAuditUsage({
      userId: 'user_1',
      requestId: 'req_thin',
      kind: 'thin_content',
      dailyIncrements: 1,
      reservationId: 'res_thin',
      deps: deps as any,
    });
    expect(billing).toMatchObject({
      charged: false,
      credits_charged: 0,
      funding_source: THIN_CONTENT_FUNDING_SOURCE,
      monthly_scans_refunded: 1,
      usage_reservation_released: true,
    });
    expect(billing.reason).toMatch(/scrape-only/);
    expect(deps.releaseUsage).toHaveBeenCalledWith('res_thin', {
      reason: 'thin_content_not_billed',
    });
  });

  it('labels failed-upload refunds with their own reason and release tag', async () => {
    const deps = makeDeps();
    const billing = await refundSyntheticAuditUsage({
      userId: 'user_1',
      requestId: 'req_failed',
      kind: 'processing_failed',
      dailyIncrements: 1,
      reservationId: 'res_failed',
      deps: deps as any,
    });
    expect(billing).toMatchObject({
      charged: false,
      credits_charged: 0,
      funding_source: PROCESSING_FAILED_FUNDING_SOURCE,
      monthly_scans_refunded: 1,
      usage_reservation_released: true,
    });
    expect(billing.reason).toMatch(/fails or times out/);
    expect(deps.releaseUsage).toHaveBeenCalledWith('res_failed', {
      reason: 'processing_failed_not_billed',
    });
  });

  it('reports an already-settled reservation as not released', async () => {
    const deps = makeDeps({ released: false });
    const billing = await refundSyntheticAuditUsage({
      userId: 'user_1',
      requestId: 'req_6',
      dailyIncrements: 0,
      reservationId: 'res_6',
      deps: deps as any,
    });
    expect(billing.usage_reservation_released).toBe(false);
  });
});

describe('/api/analyze synthetic fallback billing wiring (regression: Phase 13 G4)', () => {
  const source = fs.readFileSync(SERVER_ENTRY, 'utf8');

  function syntheticFallbackBlock(): string {
    const start = source.indexOf('score_source: "deterministic_fallback" as const');
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf('Soft deadline exceeded', start);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
  }

  it('does not consume audit credits on the deterministic fallback path', () => {
    const block = syntheticFallbackBlock();
    expect(block).not.toMatch(/consumeAuditCreditsOrThrow\s*\(/);
    expect(block).not.toMatch(/consumePackCredits\s*\(/);
  });

  it('refunds metered usage and marks the response as not billed', () => {
    const block = syntheticFallbackBlock();
    expect(block).toMatch(/refundSyntheticAuditUsage\(\{/);
    expect(block).toMatch(/dailyIncrements:\s*Number\(req\.usageDailyIncrements/);
    expect(block).toMatch(/reservationId:\s*req\.usageReservationId/);
    expect(block).toMatch(/billing:\s*syntheticBilling/);
  });

  it('keeps the SYNTHETIC provenance label on the fallback result', () => {
    const block = syntheticFallbackBlock();
    expect(block).toMatch(/provenance:\s*buildAuditProvenance\(\{\s*scoreSource:\s*"deterministic_fallback"/);
    expect(block).toMatch(/fallback_mode:\s*"partial-analysis-failure"/);
  });

  it('does not consume audit credits on the thin-content (scrape-only) path', () => {
    const start = source.indexOf('const thinResult = attachTruthSignals({');
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf('applyTierResultStripping(thinPayload', start);
    expect(end).toBeGreaterThan(start);
    const block = source.slice(start, end);
    expect(block).not.toMatch(/consumeAuditCreditsOrThrow\s*\(/);
    expect(block).not.toMatch(/consumePackCredits\s*\(/);
    expect(block).toMatch(/kind:\s*"thin_content"/);
    expect(block).toMatch(/billing:\s*thinBilling/);
  });

  it('only the live AI path charges credits', () => {
    const calls = source.match(/await consumeAuditCreditsOrThrow\(\)/g) || [];
    expect(calls).toHaveLength(1);
  });

  it('still charges credits on the live AI path', () => {
    expect(source).toMatch(/const liveCreditCharge = await consumeAuditCreditsOrThrow\(\)/);
  });

  it('counts usage_daily increments in both metering sites so they can be refunded', () => {
    expect(source).toMatch(/req\.usageDailyIncrements = Number\(req\.usageDailyIncrements \|\| 0\) \+ 1/);
    const middleware = fs.readFileSync(INCREMENT_USAGE, 'utf8');
    expect(middleware).toMatch(/usageDailyIncrements = Number\(\(req as any\)\.usageDailyIncrements \|\| 0\) \+ 1/);
  });
});
