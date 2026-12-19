/**
 * GET /api/auto-score-fix/status must answer signed-in users who have not
 * bought ScoreFix (17 Dec 2026). It sat behind the githubAutofixPr gate, so
 * the ScoreFix page got a 403 for every non-buyer.
 */
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
const mockSubmit = vi.fn();
const mockGetVcsToken = vi.fn();
const mockCredits = vi.fn();

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: 'user_1', tier: 'signal' };
    req.userId = 'user_1';
    next();
  },
}));
vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (req: any, _res: any, next: any) => {
    req.workspace = { id: 'ws_1' };
    next();
  },
}));
const mockEntitlements = vi.fn();
// Gate behaves like production for a user without the feature: 403.
vi.mock('../middleware/billingEntitlementGate.js', () => ({
  requireAnyBillingFeature: () => (_req: any, res: any) =>
    res.status(403).json({ error: 'Feature requires an upgraded plan', code: 'FEATURE_LOCKED' }),
}));
vi.mock('../services/entitlements.js', () => ({
  getWorkspaceEntitlements: (...args: unknown[]) => mockEntitlements(...args),
}));
vi.mock('../infra/queues/connection.js', () => ({ getBullMQConnection: () => null }));
vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: (...args: unknown[]) => mockQuery(...args) }),
  pool: { query: (...args: unknown[]) => mockQuery(...args) },
}));
vi.mock('../services/scanPackCredits.js', () => ({
  getAvailablePackCredits: (...args: unknown[]) => mockCredits(...args),
}));
vi.mock('../services/githubAppService.js', () => ({
  isGitHubAppConfigured: () => false,
  getInstallationForWorkspace: vi.fn(async () => null),
  getInstallationForUser: vi.fn(async () => null),
  listInstallationRepos: vi.fn(),
  listInstallationBranches: vi.fn(),
  listInstallationTree: vi.fn(),
}));
vi.mock('../services/scoreFixReadiness.js', () => ({
  getScoreFixAiGenerationReadiness: () => ({ codegen_chain: [] }),
}));
vi.mock('../services/autoScoreFixService.js', () => ({
  AUTO_SCORE_FIX_CREDIT_COST: 10,
  LEDGER_WATCH_CONFIG: { continuousMonitoring: false, intervalHours: 6, autoFixThreshold: 70, maxPRsPerWeek: 5 },
  saveVcsToken: vi.fn(),
  getVcsToken: (...args: unknown[]) => mockGetVcsToken(...args),
  decryptVcsToken: vi.fn(),
  listVcsTokens: vi.fn(),
  deleteVcsToken: vi.fn(),
  submitAutoScoreFixJob: (...args: unknown[]) => mockSubmit(...args),
  getJobsForUser: vi.fn(),
  getJobById: vi.fn(),
  approveJob: vi.fn(),
  rejectJob: vi.fn(),
  cancelJob: vi.fn(),
}));

import autoScoreFixRoutes from '../routes/autoScoreFixRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auto-score-fix', autoScoreFixRoutes);
  return app;
}

describe('GET /api/auto-score-fix/status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCredits.mockResolvedValue(0);
  });

  it('returns 200 with feature_unlocked false for a user without ScoreFix', async () => {
    mockEntitlements.mockResolvedValue({ features: { githubAutofixPr: false, githubPrGeneration: false } });
    const res = await request(makeApp()).get('/api/auto-score-fix/status');
    expect(res.status).toBe(200);
    expect(res.body.feature_unlocked).toBe(false);
    expect(res.body.tier_eligible).toBe(false);
    expect(res.body.eligible).toBe(false);
  });

  it('reports eligible only with the feature and enough credits', async () => {
    mockEntitlements.mockResolvedValue({ features: { githubAutofixPr: true } });
    mockCredits.mockResolvedValue(250);
    const res = await request(makeApp()).get('/api/auto-score-fix/status');
    expect(res.status).toBe(200);
    expect(res.body.feature_unlocked).toBe(true);
    expect(res.body.eligible).toBe(true);
  });

  it('still reports locked if the entitlement lookup fails', async () => {
    mockEntitlements.mockRejectedValue(new Error('db down'));
    mockCredits.mockResolvedValue(250);
    const res = await request(makeApp()).get('/api/auto-score-fix/status');
    expect(res.status).toBe(200);
    expect(res.body.eligible).toBe(false);
  });

  it('offers a Signal user the Alignment and Signal model choices, not Agency', async () => {
    mockEntitlements.mockResolvedValue({ features: { githubAutofixPr: true } });
    const res = await request(makeApp()).get('/api/auto-score-fix/status');
    expect(res.status).toBe(200);
    expect(res.body.model_picker).toEqual({
      available: true,
      default: 'auto',
      choices: [
        { id: 'claude-haiku-5.5', label: 'Claude Haiku 5.5' },
        { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro' },
      ],
    });
  });

  it('keeps every other route behind the feature gate', async () => {
    const app = makeApp();
    expect((await request(app).get('/api/auto-score-fix/jobs')).status).toBe(403);
    expect((await request(app).get('/api/auto-score-fix/tokens')).status).toBe(403);
    expect((await request(app).post('/api/auto-score-fix/jobs').send({})).status).toBe(403);
  });
});
