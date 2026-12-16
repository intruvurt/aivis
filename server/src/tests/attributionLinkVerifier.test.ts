import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));

import { verifyPromptAttributionLinks } from '../services/attributionLinkVerifier.js';
import { resolveAttribution } from '../services/crewFindings.js';
import type { PromptAttributionLink } from '@aivis/shared-types/types/brandAuthorityEvidence';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const AUDIT = 'a0000000-0000-4000-8000-000000000001';
const SCAN = 's0000000-0000-4000-8000-000000000001';
const Q1 = 'q0000000-0000-4000-8000-000000000001';
const Q2 = 'q0000000-0000-4000-8000-000000000002';

const link = (over: Partial<PromptAttributionLink> = {}): PromptAttributionLink => ({
  scanQueryId: Q1, auditId: AUDIT, brandId: 'brand-1', tenantId: TENANT,
  attributionStatus: 'misattributed', evidenceHash: 'h1', ...over,
});
const row = (over: Record<string, unknown> = {}) => ({
  scan_query_id: Q1, scan_id: SCAN, audit_id: AUDIT, user_id: TENANT, scan_status: 'completed', ...over,
});

beforeEach(() => query.mockReset());

describe('verifyPromptAttributionLinks', () => {
  it('accepts a link only when query, audit, tenant and committed scan all match', async () => {
    query.mockResolvedValueOnce({ rows: [row()] });
    const res = await verifyPromptAttributionLinks([link()], TENANT);
    expect(res.accepted).toHaveLength(1);
    expect(res.rejected).toHaveLength(0);
  });

  it('rejects a link whose scan query does not exist (historical record)', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const res = await verifyPromptAttributionLinks([link()], TENANT);
    expect(res.accepted).toHaveLength(0);
    expect(res.rejected[0].reason).toBe('scan_query_not_found');
  });

  it('rejects a link whose audit does not match the scan', async () => {
    query.mockResolvedValueOnce({ rows: [row({ audit_id: 'a0000000-0000-4000-8000-0000000000ff' })] });
    const res = await verifyPromptAttributionLinks([link()], TENANT);
    expect(res.rejected[0].reason).toBe('audit_mismatch');
  });

  it('rejects a cross-tenant link, even when the scan is owned by someone else', async () => {
    query.mockResolvedValueOnce({ rows: [row({ user_id: OTHER })] });
    const res = await verifyPromptAttributionLinks([link({ tenantId: OTHER })], TENANT);
    expect(res.rejected[0].reason).toBe('tenant_mismatch_or_unowned');
  });

  it('fails closed when a scan has no audit, so no owner can be proven', async () => {
    query.mockResolvedValueOnce({ rows: [row({ audit_id: null, user_id: null })] });
    const res = await verifyPromptAttributionLinks([link()], TENANT);
    expect(res.rejected[0].reason).toBe('scan_has_no_audit');
  });

  it('rejects a link whose scan has not committed', async () => {
    query.mockResolvedValueOnce({ rows: [row({ scan_status: 'running' })] });
    const res = await verifyPromptAttributionLinks([link()], TENANT);
    expect(res.rejected[0].reason).toBe('scan_not_committed');
  });

  it('keeps the same prompt across scans separate: only the verified scan query counts', async () => {
    query.mockResolvedValueOnce({ rows: [row({ scan_query_id: Q1 })] });
    const res = await verifyPromptAttributionLinks(
      [link({ scanQueryId: Q1 }), link({ scanQueryId: Q2 })],
      TENANT,
    );
    expect(res.accepted.map((l) => l.scanQueryId)).toEqual([Q1]);
    expect(res.rejected.map((r) => r.link.scanQueryId)).toEqual([Q2]);
  });

  it('empty input makes no query', async () => {
    const res = await verifyPromptAttributionLinks([], TENANT);
    expect(res.accepted).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('verified links feed attribution', () => {
  const target = { scanQueryId: Q1, auditId: AUDIT, brandId: 'brand-1', tenantId: TENANT };

  it('a rejected link never produces misattribution', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const verified = await verifyPromptAttributionLinks([link()], TENANT);
    expect(resolveAttribution({ promptAttributions: verified.accepted }, target)).toBeNull();
  });

  it('a verified misattribution link is honoured for the same brand only', async () => {
    query.mockResolvedValueOnce({ rows: [row()] });
    const verified = await verifyPromptAttributionLinks([link()], TENANT);
    expect(resolveAttribution({ promptAttributions: verified.accepted }, target)).toBe('misattributed');
    expect(resolveAttribution({ promptAttributions: verified.accepted }, { ...target, brandId: 'brand-2' })).toBeNull();
  });
});
