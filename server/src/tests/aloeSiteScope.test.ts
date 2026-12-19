import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Per-site isolation: the ALOE home dashboard, gaps, pages and run-all used
// the user's latest audit across every site. With ?site_id= they must read
// only that site's audits and citation tests; without it they keep the old
// user-wide behaviour.

const SITE = '11111111-2222-4333-8444-555555555555';
const mockTenantQuery = vi.fn();
const mockPoolQuery = vi.fn();

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: 'user_1', tier: String(req.headers['x-test-tier'] || 'alignment') };
    next();
  },
}));
vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (_req: any, _res: any, next: any) => next(),
}));
vi.mock('../middleware/tenantContext.js', () => ({
  resolveTenantContext: (_req: any, _res: any, next: any) => next(),
}));
vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: (...args: unknown[]) => mockPoolQuery(...args) }),
  tenantQuery: (...args: unknown[]) => mockTenantQuery(...args),
}));

import aloeRoutes from '../routes/aloeRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/aloe', aloeRoutes);
  return app;
}

function auditCalls(): Array<[string, unknown[]]> {
  return mockTenantQuery.mock.calls.filter(([sql]) => /FROM audits/.test(String(sql))) as any;
}
function citationCalls(): Array<[string, unknown[]]> {
  return mockTenantQuery.mock.calls.filter(([sql]) => /FROM citation_tests/.test(String(sql))) as any;
}

describe('ALOE routes scoped by site', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantQuery.mockResolvedValue({ rows: [] });
    mockPoolQuery.mockResolvedValue({ rows: [{ id: SITE, domain: 'example.com', workspace_id: 'ws1' }] });
  });

  it('GET /dashboard filters audits by site_id and citation tests by the site domain', async () => {
    const res = await request(makeApp()).get(`/api/aloe/dashboard?site_id=${SITE}`);
    expect(res.status).toBe(200);
    expect(res.body.hero.site).toEqual({ id: SITE, domain: 'example.com' });
    const audits = auditCalls();
    expect(audits.length).toBeGreaterThan(0);
    for (const [sql, params] of audits) {
      expect(sql).toMatch(/site_id = \$2/);
      expect(params).toEqual(['user_1', SITE]);
    }
    const cts = citationCalls();
    expect(cts.length).toBeGreaterThan(0);
    for (const [sql, params] of cts) {
      expect(sql).toMatch(/aivis_site_host\(ct\.url\)/);
      expect(params).toEqual(['user_1', 'example.com']);
    }
    // Membership check ran with the signed-in user, not a client claim.
    expect(mockPoolQuery.mock.calls[0][1]).toEqual([SITE, 'user_1']);
  });

  it('GET /dashboard without site_id stays user-wide', async () => {
    const res = await request(makeApp()).get('/api/aloe/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.hero.site).toBeNull();
    for (const [sql, params] of [...auditCalls(), ...citationCalls()]) {
      expect(sql).not.toMatch(/site_id =|aivis_site_host/);
      expect(params).toEqual(['user_1']);
    }
    expect(mockPoolQuery).not.toHaveBeenCalled();
  });

  it('GET /dashboard without site_id describes only the latest audit domain, from that one audit', async () => {
    const latest = {
      id: 'audit_latest',
      url: 'https://www.saashub.com/',
      visibility_score: 91,
      created_at: '2026-12-18T10:00:00Z',
      result: {
        category_grades: [
          { label: 'Schema & Structured Data', score: 40, grade: 'D' },
          { label: 'Authority & E-E-A-T', score: 88.4, grade: 'B+' },
          { label: '', score: 10 },
        ],
        evidence_records: [
          { evidence_id: 'EV-1', label: 'JSON-LD blocks', status: 'missing' },
          { label: 'no id, left out' },
        ],
        recommendations: [{ title: 'Add FAQPage schema', description: 'No JSON-LD', evidence_ids: ['EV-1'] }],
      },
    };
    mockTenantQuery.mockImplementation(async (sql: string) => {
      if (/FROM audits/.test(sql) && /LIMIT 1/.test(sql) && /SELECT id, url/.test(sql)) return { rows: [latest] };
      if (/SELECT visibility_score/.test(sql)) return { rows: [{ visibility_score: 85 }] };
      return { rows: [] };
    });

    const res = await request(makeApp()).get('/api/aloe/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.hero).toMatchObject({
      visibility_score: 91,
      previous_visibility_score: 85,
      audit_id: 'audit_latest',
      focus_domain: 'saashub.com',
      site: null,
    });
    expect(res.body.families).toEqual([
      { name: 'Schema & Structured Data', score: 40, weight: 18, grade: 'D' },
      { name: 'Authority & E-E-A-T', score: 88, weight: 12, grade: 'B+' },
    ]);
    expect(res.body.evidence).toEqual([{ evidence_id: 'EV-1', label: 'JSON-LD blocks', status: 'missing' }]);
    expect(res.body.gaps.total_gaps).toBe(1);
    expect(res.body.gaps.by_type.find((g: any) => g.type === 'missing_schema').count).toBe(1);

    // Everything after the latest-audit lookup is limited to that audit's domain.
    const [, ...laterAudits] = auditCalls();
    expect(laterAudits.length).toBeGreaterThan(0);
    for (const [sql, params] of laterAudits) {
      expect(sql).toMatch(/aivis_site_host\(url\)/);
      expect(params.slice(0, 2)).toEqual(['user_1', 'saashub.com']);
    }
    const cts = citationCalls();
    expect(cts.length).toBeGreaterThan(0);
    for (const [sql, params] of cts) {
      expect(sql).toMatch(/aivis_site_host\(ct\.url\)/);
      expect(params).toEqual(['user_1', 'saashub.com']);
    }
    // The previous-score lookup excludes the latest audit itself.
    const prev = laterAudits.find(([sql]) => /SELECT visibility_score/.test(sql))!;
    expect(prev[1]).toContain('audit_latest');
  });

  it('GET /dashboard shows no delta and no families when the audit stored none', async () => {
    mockTenantQuery.mockImplementation(async (sql: string) => {
      if (/SELECT id, url/.test(sql))
        return { rows: [{ id: 'a1', url: 'https://example.com', visibility_score: 50, created_at: '2026-12-01', result: {} }] };
      return { rows: [] };
    });
    const res = await request(makeApp()).get('/api/aloe/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.hero.previous_visibility_score).toBeNull();
    expect(res.body.families).toEqual([]);
    expect(res.body.evidence).toEqual([]);
    expect(res.body.gaps).toMatchObject({ total_gaps: 0, evidence_status: 'no_completed_audit_recommendations' });
  });

  it('GET /gaps names the audit it read and only gives insights for gap types it found', async () => {
    mockTenantQuery.mockImplementation(async (sql: string) => {
      if (/FROM audits/.test(sql))
        return {
          rows: [
            {
              id: 'audit_9',
              url: 'https://www.aivis.biz/pricing',
              created_at: '2026-12-18T10:00:00Z',
              result: {
                recommendations: [
                  { title: 'Add FAQPage schema', description: 'No JSON-LD on page', evidence_ids: ['EV-7'] },
                  { title: 'Organization schema missing', description: 'Add JSON-LD' },
                ],
              },
            },
          ],
        };
      return { rows: [] };
    });
    const res = await request(makeApp()).get('/api/aloe/gaps');
    expect(res.status).toBe(200);
    expect(res.body.scan_id).toBe('audit_9');
    expect(res.body.audit).toEqual({
      id: 'audit_9',
      url: 'https://www.aivis.biz/pricing',
      domain: 'aivis.biz',
      created_at: '2026-12-18T10:00:00.000Z',
    });
    expect(res.body.total_gaps).toBe(2);
    const schema = res.body.breakdown.find((g: any) => g.type === 'missing_schema');
    expect(schema).toMatchObject({ count: 2, evidence_ids: ['EV-7'] });
    expect(schema).not.toHaveProperty('affected_pages');
    expect(res.body.top_insights.map((i: any) => i.gap_type)).toEqual(['missing_schema']);
  });

  it('GET /gaps with no completed audit says so instead of inventing insights', async () => {
    const res = await request(makeApp()).get('/api/aloe/gaps');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      total_gaps: 0,
      scan_id: null,
      audit: null,
      evidence_status: 'no_completed_audit_recommendations',
      top_insights: [],
    });
  });

  it('GET /gaps is refused below Alignment', async () => {
    const res = await request(makeApp()).get('/api/aloe/gaps').set('x-test-tier', 'starter');
    expect(res.status).toBe(403);
    expect(auditCalls()).toHaveLength(0);
  });

  it("refuses a site from a workspace the user isn't in, before reading any audit", async () => {
    mockPoolQuery.mockResolvedValue({ rows: [] });
    for (const path of ['/dashboard', '/gaps', '/pages']) {
      const res = await request(makeApp()).get(`/api/aloe${path}?site_id=${SITE}`);
      expect(res.status, path).toBe(404);
      expect(res.body.code).toBe('SITE_NOT_FOUND');
    }
    expect(auditCalls()).toHaveLength(0);
  });

  it('rejects a malformed site_id with 400', async () => {
    const res = await request(makeApp()).get('/api/aloe/gaps?site_id=not-a-uuid');
    expect(res.status).toBe(400);
    expect(auditCalls()).toHaveLength(0);
  });

  it('GET /gaps and /pages read only the picked site', async () => {
    await request(makeApp()).get(`/api/aloe/gaps?site_id=${SITE}`).expect(200);
    await request(makeApp()).get(`/api/aloe/pages?site_id=${SITE}`).expect(200);
    const audits = auditCalls();
    expect(audits).toHaveLength(2);
    for (const [sql, params] of audits) {
      expect(sql).toMatch(/site_id = \$2/);
      expect(params).toEqual(['user_1', SITE]);
    }
  });

  it('POST /autofix/run-all falls back to the picked site, not the last audit anywhere', async () => {
    mockTenantQuery.mockResolvedValue({ rows: [{ url: 'https://example.com/pricing' }] });
    const res = await request(makeApp()).post('/api/aloe/autofix/run-all').send({ site_id: SITE });
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://example.com/pricing');
    const [sql, params] = auditCalls()[0];
    expect(sql).toMatch(/site_id = \$2/);
    expect(params).toEqual(['user_1', SITE]);
  });
});
