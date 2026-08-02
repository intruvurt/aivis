import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const getAnalyzeCompilerJobScopedMock = vi.hoisted(() => vi.fn());
const publishAnalyzeCompilerJobScopedMock = vi.hoisted(() => vi.fn());
const rescanAnalyzeCompilerJobScopedMock = vi.hoisted(() => vi.fn());

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: 'user_1', tier: 'signal' };
    next();
  },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (req: any, _res: any, next: any) => {
    req.workspace = { id: 'ws_1' };
    req.workspaceId = 'ws_1';
    next();
  },
}));

vi.mock('../middleware/usageGate.js', () => ({
  usageGate: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/incrementUsage.js', () => ({
  incrementUsage: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/billingEntitlementGate.js', () => ({
  billingUsageGate: (_req: any, _res: any, next: any) => next(),
  consumeBillingAuditUsage: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../infra/queues/analyzeCompilerQueue.js', () => ({
  enqueueAnalyzeCompilerJob: vi.fn(async () => undefined),
}));

vi.mock('../services/pageCompiler/compilerService.js', () => ({
  createAnalyzeCompilerJob: vi.fn(async () => ({ jobId: 'job_created', queued: true })),
  getAnalyzeCompilerJob: vi.fn(async () => null),
  getAnalyzeCompilerJobScoped: getAnalyzeCompilerJobScopedMock,
  publishAnalyzeCompilerJob: vi.fn(async () => undefined),
  publishAnalyzeCompilerJobScoped: publishAnalyzeCompilerJobScopedMock,
  rescanAnalyzeCompilerJob: vi.fn(async () => ({ delta: 0.1 })),
  rescanAnalyzeCompilerJobScoped: rescanAnalyzeCompilerJobScopedMock,
}));

describe('analyzeCompilerRoutes tenant ownership guard', async () => {
  const { default: router } = await import('../routes/analyzeCompilerRoutes.js');

  function createApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/analyze', router);
    return app;
  }

  it('returns 404 when scoped job lookup is denied', async () => {
    getAnalyzeCompilerJobScopedMock.mockResolvedValueOnce(null);
    const app = createApp();

    const res = await request(app).get('/api/analyze/compiler/job_other_workspace');

    expect(res.status).toBe(404);
    expect(getAnalyzeCompilerJobScopedMock).toHaveBeenCalledWith({
      jobId: 'job_other_workspace',
      userId: 'user_1',
      workspaceId: 'ws_1',
    });
  });

  it('rejects publish on unowned job id', async () => {
    publishAnalyzeCompilerJobScopedMock.mockResolvedValueOnce(false);
    const app = createApp();

    const res = await request(app).post('/api/analyze/compiler/job_forbidden/publish').send({});

    expect(res.status).toBe(404);
    expect(publishAnalyzeCompilerJobScopedMock).toHaveBeenCalledWith({
      jobId: 'job_forbidden',
      userId: 'user_1',
      workspaceId: 'ws_1',
    });
  });

  it('rejects rescan on unowned job id', async () => {
    rescanAnalyzeCompilerJobScopedMock.mockResolvedValueOnce(null);
    const app = createApp();

    const res = await request(app).post('/api/analyze/compiler/job_forbidden/rescan').send({});

    expect(res.status).toBe(404);
    expect(rescanAnalyzeCompilerJobScopedMock).toHaveBeenCalledWith({
      jobId: 'job_forbidden',
      userId: 'user_1',
      workspaceId: 'ws_1',
    });
  });
});
