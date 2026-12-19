import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// 16 Dec 2026: a cleanup of the dead /api/aloe/prompts routes also deleted
// POST /api/aloe/autofix/run-all and the /autofix mount. The ALOE dashboard
// and gaps pages still call both, so their fix buttons returned 404.

const mockTenantQuery = vi.fn();

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: 'user_1', tier: String(req.headers['x-test-tier'] || 'observer') };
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
  getPool: () => ({ query: vi.fn() }),
  tenantQuery: (...args: unknown[]) => mockTenantQuery(...args),
}));

import aloeRoutes from '../routes/aloeRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/aloe', aloeRoutes);
  return app;
}

describe('ALOE autofix routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantQuery.mockResolvedValue({ rows: [{ url: 'https://example.com/' }] });
  });

  it('POST /autofix/run-all sends Alignment users to the fix wizard', async () => {
    const res = await request(makeApp())
      .post('/api/aloe/autofix/run-all')
      .set('x-test-tier', 'alignment')
      .send({ mode: 'safe' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('wizard_required');
    // A route the client actually has (App.tsx: /app/score-fix), with the wizard open.
    expect(res.body.remediation_wizard.path).toMatch(
      /^\/app\/score-fix\?wizard=1&source=aloe-autofix&mode=safe&url=https%3A%2F%2Fexample\.com%2F$/,
    );
    expect(res.body.remediation_wizard.path).not.toContain('/fixes/wizard');
    expect(res.body.url).toBe('https://example.com/');
  });

  it('POST /autofix/run-all is gated to Alignment and above', async () => {
    const res = await request(makeApp()).post('/api/aloe/autofix/run-all').send({});
    expect(res.status).toBe(403);
  });

  it('POST /autofix/:id is mounted (tier gate answers, not a 404)', async () => {
    const res = await request(makeApp()).post('/api/aloe/autofix/gap_1').send({});
    expect(res.status).toBe(403);
  });

  it('registers run-all before the /autofix mount so it is not shadowed', () => {
    const stack = (aloeRoutes as any).stack as any[];
    const runAll = stack.findIndex((l) => l.route?.path === '/autofix/run-all' && l.route?.methods?.post);
    const mount = stack.findIndex((l) => !l.route && l.matchers?.some?.((m: any) => m('/autofix/x')) );
    expect(runAll).toBeGreaterThanOrEqual(0);
    if (mount >= 0) expect(runAll).toBeLessThan(mount);
  });
});
