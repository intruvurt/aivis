import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: 'u1', tier: 'alignment' };
    next();
  },
}));
vi.mock('../lib/authSession.js', () => ({
  getRequestAuthToken: (req: any) => String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''),
}));
const fetchPublicUrl = vi.fn();
vi.mock('../services/citationVerifier.js', () => {
  class BlockedUrlError extends Error {}
  return { fetchPublicUrl: (...a: unknown[]) => fetchPublicUrl(...a), BlockedUrlError };
});
vi.mock('../agents/strategy/AgentRegistry.js', () => ({
  AgentRegistry: {
    list: () => [],
    get: () => ({ id: 'a' }),
    runOne: async () => ({ ok: true }),
    runAll: async () => ({ ok: true }),
  },
}));
vi.mock('../agents/strategy/ContentExtractor.js', () => ({ extractContent: () => ({}) }));

async function makeApp() {
  const { default: routes } = await import('../routes/a2aAnalysisRoutes.js');
  const app = express();
  app.use(express.json());
  app.use('/api/a2a/analysis', routes);
  return app;
}

describe('a2a analysis access gate (x402 not settleable)', () => {
  beforeEach(() => {
    fetchPublicUrl.mockReset();
    fetchPublicUrl.mockResolvedValue({ status: 200, text: async () => '<html></html>' });
  });

  it('refuses anonymous callers instead of running for free', async () => {
    const app = await makeApp();
    const res = await request(app).post('/api/a2a/analysis/full').send({ url: 'https://example.com' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_REQUIRED');
    expect(fetchPublicUrl).not.toHaveBeenCalled();
  });

  it('runs for a signed-in account through the SSRF-safe fetcher', async () => {
    const app = await makeApp();
    const res = await request(app)
      .post('/api/a2a/analysis/full')
      .set('Authorization', 'Bearer t')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(200);
    expect(fetchPublicUrl).toHaveBeenCalledWith('https://example.com/', expect.objectContaining({ method: 'GET' }));
  });
});
