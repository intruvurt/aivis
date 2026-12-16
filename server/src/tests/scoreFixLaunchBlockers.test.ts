/**
 * ScoreFix launch blockers (16 Dec 2026).
 *
 * 1. POST /api/auto-score-fix/jobs never told the service which mode to run,
 *    so it fell back to dry_run: no job row, no PR, no credit charge, and the
 *    client got a JSON plan string as its "job_id".
 * 2. POST /api/scorefix/run answered 202 "queued" while nothing was queued.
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
vi.mock('../middleware/billingEntitlementGate.js', () => ({
  requireAnyBillingFeature: () => (_req: any, _res: any, next: any) => next(),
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
import scoreFixRoutes from '../routes/scoreFixRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auto-score-fix', autoScoreFixRoutes);
  app.use('/api/scorefix', scoreFixRoutes);
  return app;
}

const JOB_BODY = {
  audit_id: 'audit_1',
  target_url: 'https://example.com',
  vcs_provider: 'github',
  repo_owner: 'acme',
  repo_name: 'site',
  repo_branch: 'main',
  screenshot_mode: 'off',
};

describe('POST /api/auto-score-fix/jobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCredits.mockResolvedValue(250);
    mockGetVcsToken.mockResolvedValue({ encrypted: 'enc:tok' });
    mockQuery.mockResolvedValue({
      rowCount: 1,
      rows: [{ visibility_score: 48, result: { recommendations: [{ title: 'Add Organization schema', evidence_ids: ['ev_1'] }] } }],
    });
    mockSubmit.mockResolvedValue('6f1c1c9e-1b1a-4b8e-9d55-1c3f7a0e2b11');
  });

  it('submits a real PR job (review_pr), not the dry_run preview', async () => {
    const res = await request(makeApp()).post('/api/auto-score-fix/jobs').send(JOB_BODY);
    expect(res.status).toBe(202);
    expect(mockSubmit).toHaveBeenCalledTimes(1);
    const input = mockSubmit.mock.calls[0][0];
    expect(input.mode).toBe('review_pr');
    expect(input.repoBranch).toBe('main');
    expect(input.workspaceId).toBe('ws_1');
    expect(res.body.job_id).toBe('6f1c1c9e-1b1a-4b8e-9d55-1c3f7a0e2b11');
  });

  it('refuses with 402 and submits nothing when the buyer has fewer than 10 credits', async () => {
    mockCredits.mockResolvedValue(0);
    const res = await request(makeApp()).post('/api/auto-score-fix/jobs').send(JOB_BODY);
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('INSUFFICIENT_CREDITS');
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('does not submit when the audit belongs to another workspace', async () => {
    mockQuery.mockResolvedValue({ rowCount: 0, rows: [] });
    const res = await request(makeApp()).post('/api/auto-score-fix/jobs').send(JOB_BODY);
    expect(res.status).toBe(404);
    expect(mockSubmit).not.toHaveBeenCalled();
  });
});

describe('POST /api/scorefix/run', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says plainly that repair cycles are not available instead of claiming "queued"', async () => {
    const res = await request(makeApp()).post('/api/scorefix/run').send({ url: 'https://example.com' });
    expect(res.status).toBe(501);
    expect(res.body.ok).toBe(false);
    expect(res.body.code).toBe('REPAIR_CYCLE_NOT_AVAILABLE');
    expect(JSON.stringify(res.body)).not.toMatch(/queued/i);
    expect(res.body.use_instead).toBe('POST /api/auto-score-fix/jobs');
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('still rejects an invalid URL', async () => {
    const res = await request(makeApp()).post('/api/scorefix/run').send({ url: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_URL');
  });
});
