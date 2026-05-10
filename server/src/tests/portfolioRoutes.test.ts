import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
  userId: 'user_portfolio_1',
  tier: 'observer' as string,
  workspaceId: 'ws_portfolio_1',
}));

const mockRunBulkFix = vi.fn();
const mockGetBulkFixJob = vi.fn();

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: authState.userId, tier: authState.tier };
    next();
  },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (req: any, _res: any, next: any) => {
    req.workspace = { id: authState.workspaceId };
    next();
  },
}));

vi.mock('../services/agencyAutomationService.js', () => ({
  createPortfolioProject: vi.fn(),
  getPortfolioOverview: vi.fn(),
  listPortfolioProjects: vi.fn(),
  listPortfolioTasks: vi.fn(),
  runPortfolioDailyAutomation: vi.fn(),
  updatePortfolioTaskStatus: vi.fn(),
  runBulkFix: (...args: unknown[]) => mockRunBulkFix(...args),
  getBulkFixJob: (...args: unknown[]) => mockGetBulkFixJob(...args),
}));

import portfolioRoutes from '../routes/portfolioRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/portfolio', portfolioRoutes);
  return app;
}

describe('portfolioRoutes bulk-fix gating', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.userId = 'user_portfolio_1';
    authState.tier = 'observer';
    authState.workspaceId = 'ws_portfolio_1';
  });

  it('blocks observer and alignment tiers from bulk-fix', async () => {
    authState.tier = 'alignment';

    const app = makeApp();
    const res = await request(app)
      .post('/api/portfolio/bulk-fix')
      .send({ project_ids: ['p1'], fix_type: 'schema' });

    expect(res.status).toBe(403);
    expect(res.body.requiredTier).toBe('signal');
    expect(mockRunBulkFix).not.toHaveBeenCalled();
  });

  it('enqueues bulk-fix jobs for signal tier with workspace context', async () => {
    authState.tier = 'signal';
    mockRunBulkFix.mockResolvedValue({ job_id: 'job_bulk_1', queued: true });

    const app = makeApp();
    const res = await request(app)
      .post('/api/portfolio/bulk-fix')
      .send({ project_ids: ['p1', 'p2'], fix_type: 'schema' });

    expect(res.status).toBe(202);
    expect(res.body.success).toBe(true);
    expect(mockRunBulkFix).toHaveBeenCalledWith({
      userId: 'user_portfolio_1',
      workspaceId: 'ws_portfolio_1',
      projectIds: ['p1', 'p2'],
      fixType: 'schema',
    });
  });

  it('returns bulk-fix job progress for signal tier', async () => {
    authState.tier = 'signal';
    mockGetBulkFixJob.mockResolvedValue({ id: 'job_1', status: 'queued' });

    const app = makeApp();
    const res = await request(app).get('/api/portfolio/bulk-fix/job_1');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.job).toEqual({ id: 'job_1', status: 'queued' });
    expect(mockGetBulkFixJob).toHaveBeenCalledWith('user_portfolio_1', 'job_1');
  });
});