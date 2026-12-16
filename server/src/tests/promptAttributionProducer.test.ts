import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));

import {
  bindPromptToBrand,
  recordAttributionCheck,
  recordManualOverride,
  loadPromptAttributionLinks,
  PromptAttributionError,
} from '../services/promptAttributionProducer.js';
import { verifyPromptAttributionLinks } from '../services/attributionLinkVerifier.js';
import { resolveAttribution } from '../services/crewFindings.js';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const AUDIT = 'a0000000-0000-4000-8000-000000000001';
const Q = 'q0000000-0000-4000-8000-000000000001';

const ctx = (over: Record<string, unknown> = {}) => ({
  scan_query_id: Q, audit_id: AUDIT, user_id: USER, scan_status: 'completed', brand_id: 'brand-1', ...over,
});

beforeEach(() => query.mockReset());

describe('bindPromptToBrand', () => {
  it('binds an unbound prompt to a brand', async () => {
    query.mockResolvedValueOnce({ rows: [ctx({ brand_id: null })] }).mockResolvedValueOnce({ rows: [] });
    await bindPromptToBrand(USER, Q, 'brand-1');
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('brand_id IS NULL'), [Q, 'brand-1']);
  });

  it('refuses to rebind a prompt to a different brand', async () => {
    query.mockResolvedValueOnce({ rows: [ctx({ brand_id: 'brand-1' })] });
    await expect(bindPromptToBrand(USER, Q, 'brand-2')).rejects.toBeInstanceOf(PromptAttributionError);
  });

  it('refuses a prompt that belongs to another tenant', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await expect(bindPromptToBrand(OTHER, Q, 'brand-1')).rejects.toBeInstanceOf(PromptAttributionError);
  });
});

describe('recordAttributionCheck', () => {
  const input = {
    scanQueryId: Q, brandId: 'brand-1', attributionStatus: 'verified' as const, evidenceHash: 'h1',
    method: 'entity_identification_v1', modelVersion: 'm-1', rawResponse: 'raw text', reason: 'entity_matches_intended_brand',
  };

  it('records a check for a committed, owned, bound prompt', async () => {
    query.mockResolvedValueOnce({ rows: [ctx()] }).mockResolvedValueOnce({ rows: [{ id: 7 }] });
    const id = await recordAttributionCheck(USER, input);
    expect(id).toBe(7);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('INSERT INTO prompt_attribution_checks'), [Q, AUDIT, USER, 'brand-1', 'verified', 'h1', 'entity_identification_v1', 'm-1', 'raw text', 'entity_matches_intended_brand']);
  });

  it('refuses an uncommitted scan', async () => {
    query.mockResolvedValueOnce({ rows: [ctx({ scan_status: 'running' })] });
    await expect(recordAttributionCheck(USER, input)).rejects.toThrow('not committed');
  });

  it('refuses a prompt with no brand binding (no inference)', async () => {
    query.mockResolvedValueOnce({ rows: [ctx({ brand_id: null })] });
    await expect(recordAttributionCheck(USER, input)).rejects.toThrow('not bound');
  });

  it('refuses a check for a different brand than the prompt is bound to', async () => {
    query.mockResolvedValueOnce({ rows: [ctx({ brand_id: 'brand-9' })] });
    await expect(recordAttributionCheck(USER, input)).rejects.toThrow('not bound');
  });

  it('refuses a scan with no audit (no provable owner)', async () => {
    query.mockResolvedValueOnce({ rows: [ctx({ audit_id: null, user_id: null })] });
    await expect(recordAttributionCheck(USER, input)).rejects.toThrow('no provable owner');
  });
});

describe('manual override', () => {
  it('allowed only on an ambiguous automatic result, appended, never overwriting', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 3, attribution_status: 'unresolved' }] }).mockResolvedValueOnce({ rows: [] });
    await recordManualOverride(USER, 3, 'verified', 'checked the page');
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('INSERT INTO prompt_attribution_overrides'), [3, USER, 'verified', 'checked the page']);
    expect(query.mock.calls.some((c) => /UPDATE prompt_attribution_checks/.test(String(c[0])))).toBe(false);
  });

  it('refuses to override a verified or misattributed automatic result', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 3, attribution_status: 'misattributed' }] });
    await expect(recordManualOverride(USER, 3, 'verified', 'x')).rejects.toThrow('Only ambiguous');
  });

  it("refuses another tenant's check", async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await expect(recordManualOverride(OTHER, 3, 'verified', 'x')).rejects.toBeInstanceOf(PromptAttributionError);
  });
});

describe('end to end: producer output through verifier and attribution', () => {
  it('a recorded misattribution is honoured for that brand only, after verification', async () => {
    query.mockResolvedValueOnce({ rows: [{
      audit_id: AUDIT, tenant_id: USER, scan_query_id: Q, brand_id: 'brand-1',
      effective_status: 'misattributed', evidence_hash: 'h1',
    }] });
    const links = await loadPromptAttributionLinks(USER, AUDIT);
    expect(links).toHaveLength(1);

    query.mockResolvedValueOnce({ rows: [{ scan_query_id: Q, scan_id: 's', audit_id: AUDIT, user_id: USER, scan_status: 'completed' }] });
    const verified = await verifyPromptAttributionLinks(links, USER);
    const target = { scanQueryId: Q, auditId: AUDIT, brandId: 'brand-1', tenantId: USER };
    expect(resolveAttribution({ promptAttributions: verified.accepted }, target)).toBe('misattributed');
    expect(resolveAttribution({ promptAttributions: verified.accepted }, { ...target, brandId: 'brand-2' })).toBeNull();
  });

  it('with no recorded checks, nothing is attributed', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const links = await loadPromptAttributionLinks(USER, AUDIT);
    const verified = await verifyPromptAttributionLinks(links, USER);
    expect(resolveAttribution({ promptAttributions: verified.accepted }, { scanQueryId: Q, auditId: AUDIT, brandId: 'brand-1', tenantId: USER })).toBeNull();
  });
});
