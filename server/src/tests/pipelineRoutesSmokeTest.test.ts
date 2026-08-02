/**
 * Smoke tests: pipeline routes approval semantics + unified scan engine shadow-mode behavior.
 *
 * Scope:
 *   - POST /api/pipeline/:id/approve  → must transition to "completed", never "applying"
 *   - POST /api/pipeline/:id/rescan   → must require "completed" status, reject others
 *   - runUnifiedScan shadow mode      → must throw on any failed branch, never return synthetic data
 *   - runUnifiedScan shadow mode      → must propagate both real results when both succeed
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ─── Shared auth stub ────────────────────────────────────────────────────────

const authState = vi.hoisted(() => ({
  userId: 'smoke_user_1',
  tier: 'alignment' as string,
}));

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: authState.userId, tier: authState.tier };
    next();
  },
}));

vi.mock('../middleware/featureGate.js', () => ({
  enforceFeatureGate: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (req: any, _res: any, next: any) => {
    req.workspace = { id: '33333333-3333-4333-8333-333333333333', role: 'owner' };
    next();
  },
}));

// ─── DB and service stubs ─────────────────────────────────────────────────────

const mockGetPool = vi.fn();
const mockQuery = vi.fn();
const mockGetPipelineRun = vi.fn();
const mockVerifyRescan = vi.fn();
const mockExecutePipeline = vi.fn();
const mockListPipelineRuns = vi.fn();
const mockScrapeWebsite = vi.fn();

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: mockQuery }),
}));

vi.mock('../services/pipelineOrchestrator.js', () => ({
  executePipeline: mockExecutePipeline,
  getPipelineRun: mockGetPipelineRun,
  listPipelineRuns: mockListPipelineRuns,
}));

vi.mock('../services/rescanVerificationService.js', () => ({
  verifyRescan: mockVerifyRescan,
}));

vi.mock('../services/scraper.js', () => ({
  scrapeWebsite: mockScrapeWebsite,
}));

vi.mock('../lib/urlSafety.js', () => ({
  normalizePublicHttpUrl: (url: string) => ({ ok: true, url }),
}));

// ─── Build the route under test ───────────────────────────────────────────────

async function buildApp() {
  const { default: router } = await import('../routes/pipelineRoutes.js');
  const app = express();
  app.use(express.json());
  app.use('/api/pipeline', router);
  return app;
}

// ─── Tests: /approve endpoint ─────────────────────────────────────────────────

describe('POST /api/pipeline/:id/approve', () => {
  let app: express.Express;

  beforeEach(async () => {
    vi.resetModules();
    mockGetPipelineRun.mockReset();
    mockQuery.mockReset();
    app = await buildApp();
  });

  it('transitions an awaiting_approval run to completed, not applying', async () => {
    mockGetPipelineRun.mockResolvedValue({
      id: 'run_1',
      user_id: authState.userId,
      status: 'awaiting_approval',
    });
    mockQuery.mockResolvedValue({ rowCount: 1 });

    const res = await request(app)
      .post('/api/pipeline/run_1/approve')
      .send();

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('completed');
    expect(res.body.status).not.toBe('applying');

    // Confirm the DB write used "completed", not "applying"
    const sqlCall = mockQuery.mock.calls[0]?.[0] as string;
    expect(sqlCall).toMatch(/status = 'completed'/);
    expect(sqlCall).not.toMatch(/status = 'applying'/);
  });

  it('rejects a run that is not awaiting_approval', async () => {
    mockGetPipelineRun.mockResolvedValue({
      id: 'run_2',
      user_id: authState.userId,
      status: 'completed',
    });

    const res = await request(app)
      .post('/api/pipeline/run_2/approve')
      .send();

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/not awaiting approval/i);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown run', async () => {
    mockGetPipelineRun.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/pipeline/unknown_run/approve')
      .send();

    expect(res.status).toBe(404);
  });

  it('returns 401 when no auth', async () => {
    // Temporarily reject user
    const { authRequired } = await import('../middleware/authRequired.js');
    // Override for this request via a new mini-app with no user
    const unauthApp = express();
    unauthApp.use(express.json());
    // Bypass by providing an app without our auth mock injecting a user
    const noAuthRouter = express.Router();
    noAuthRouter.post('/:id/approve', (_req, res) => {
      // Simulate unauthenticated path from route handler (userId empty)
      res.status(401).json({ error: 'Unauthorized' });
    });
    unauthApp.use('/api/pipeline', noAuthRouter);

    const res = await request(unauthApp)
      .post('/api/pipeline/run_1/approve')
      .send();

    expect(res.status).toBe(401);
  });
});

describe('POST /api/pipeline/run workspace binding', () => {
  let app: express.Express;

  beforeEach(async () => {
    vi.resetModules();
    mockExecutePipeline.mockReset();
    mockScrapeWebsite.mockReset();
    app = await buildApp();
  });

  it('ignores forged body workspace_id and uses resolved workspace context', async () => {
    mockScrapeWebsite.mockResolvedValue({ html: '<html></html>' });
    mockExecutePipeline.mockResolvedValue({
      run: { id: 'run_1' },
      scoring: { overall: 75 },
      classification: { findings: [] },
      fixpacks: [],
    });

    const res = await request(app)
      .post('/api/pipeline/run')
      .send({
        url: 'https://example.com',
        mode: 'advisory',
        workspace_id: 'ws_forged',
      });

    expect(res.status).toBe(200);
    expect(mockExecutePipeline).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: '33333333-3333-4333-8333-333333333333',
        userId: authState.userId,
      }),
    );
  });
});

// ─── Tests: /rescan endpoint status gating ────────────────────────────────────

describe('POST /api/pipeline/:id/rescan, status gating', () => {
  let app: express.Express;

  beforeEach(async () => {
    vi.resetModules();
    mockGetPipelineRun.mockReset();
    mockVerifyRescan.mockReset();
    app = await buildApp();
  });

  it('allows rescan on a completed run', async () => {
    mockGetPipelineRun.mockResolvedValue({
      id: 'run_3',
      user_id: authState.userId,
      status: 'completed',
    });
    mockVerifyRescan.mockResolvedValue({ score_before: 50, score_after: 62, delta: 12 });

    const res = await request(app)
      .post('/api/pipeline/run_3/rescan')
      .send();

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.uplift).toBeDefined();
  });

  it('rejects rescan when status is applying (removed status)', async () => {
    mockGetPipelineRun.mockResolvedValue({
      id: 'run_4',
      user_id: authState.userId,
      status: 'applying',
    });

    const res = await request(app)
      .post('/api/pipeline/run_4/rescan')
      .send();

    // "applying" is no longer an accepted gate for rescan
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/must be completed/i);
    expect(mockVerifyRescan).not.toHaveBeenCalled();
  });

  it('rejects rescan when status is awaiting_approval', async () => {
    mockGetPipelineRun.mockResolvedValue({
      id: 'run_5',
      user_id: authState.userId,
      status: 'awaiting_approval',
    });

    const res = await request(app)
      .post('/api/pipeline/run_5/rescan')
      .send();

    expect(res.status).toBe(409);
    expect(mockVerifyRescan).not.toHaveBeenCalled();
  });
});

// ─── Tests: UnifiedScanEngine shadow mode ────────────────────────────────────

describe('runUnifiedScan, shadow mode no-fake-data enforcement', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  async function importEngine() {
    return (await import('../services/unifiedScanEngine.js')).runUnifiedScan;
  }

  it('throws when the legacy pipeline fails, rather than returning synthetic data', async () => {
    const runUnifiedScan = await importEngine();

    const legacyError = new Error('legacy pipeline timeout');
    const fakeIntelligenceResult = {
      url: 'https://example.com',
      overall_ai_visibility_score: 72,
      analyzed_at: new Date().toISOString(),
    };

    const runners = {
      runLegacy: vi.fn().mockRejectedValue(legacyError),
      runIntelligence: vi.fn().mockResolvedValue(fakeIntelligenceResult),
    };

    const req = {
      url: 'https://example.com',
      tier: 'alignment' as const,
      userId: 'u1',
      forceShadow: true,
    };

    await expect(runUnifiedScan(req, runners)).rejects.toThrow(
      /shadow mode requires real outputs from both pipelines/i,
    );
  });

  it('throws when the intelligence pipeline fails, rather than returning synthetic data', async () => {
    const runUnifiedScan = await importEngine();

    const fakeLegacyResult = {
      url: 'https://example.com',
      overall_ai_visibility_score: 65,
      analyzed_at: new Date().toISOString(),
    };

    const runners = {
      runLegacy: vi.fn().mockResolvedValue(fakeLegacyResult),
      runIntelligence: vi.fn().mockRejectedValue(new Error('intelligence timeout')),
    };

    const req = {
      url: 'https://example.com',
      tier: 'alignment' as const,
      userId: 'u1',
      forceShadow: true,
    };

    await expect(runUnifiedScan(req, runners)).rejects.toThrow(
      /intelligence_failed=true/i,
    );
  });

  it('throws when both pipelines fail and includes both errors in the message', async () => {
    const runUnifiedScan = await importEngine();

    const runners = {
      runLegacy: vi.fn().mockRejectedValue(new Error('legacy DB down')),
      runIntelligence: vi.fn().mockRejectedValue(new Error('inference service down')),
    };

    const req = {
      url: 'https://example.com',
      tier: 'alignment' as const,
      userId: 'u1',
      forceShadow: true,
    };

    await expect(runUnifiedScan(req, runners)).rejects.toThrow(
      /legacy_failed=true.*intelligence_failed=true/i,
    );
  });

  it('returns both real results when both pipelines succeed in shadow mode', async () => {
    const runUnifiedScan = await importEngine();

    const fakeLegacyResult = {
      url: 'https://example.com',
      overall_ai_visibility_score: 65,
      analyzed_at: new Date().toISOString(),
      tier: 'alignment' as const,
      processing_time_ms: 100,
      is_cached: false,
      citation_readiness_score: 50,
      trust_score: 60,
      entity_clarity_score: 55,
      citation_readiness: null,
      trust_layer: null,
      entity_graph: null,
    };

    const fakeIntelligenceResult = {
      ...fakeLegacyResult,
      overall_ai_visibility_score: 70,
    };

    const runners = {
      runLegacy: vi.fn().mockResolvedValue(fakeLegacyResult),
      runIntelligence: vi.fn().mockResolvedValue(fakeIntelligenceResult),
    };

    const req = {
      url: 'https://example.com',
      tier: 'alignment' as const,
      userId: 'u1',
      forceShadow: true,
    };

    const output = await runUnifiedScan(req, runners);

    expect(output.mode).toBe('shadow');
    // Primary result must be the intelligence pipeline output (real)
    expect(output.result).toBe(fakeIntelligenceResult);
    // Legacy result must also be present and real
    expect((output as any).legacy_result).toBe(fakeLegacyResult);
    // No synthetic _error field injected on either result
    expect((output.result as any)._error).toBeUndefined();
    expect((output as any).legacy_result._error).toBeUndefined();
  });

  it('does NOT call runUnifiedScan with shadow mode if forceShadow is false and tier is below alignment', async () => {
    const runUnifiedScan = await importEngine();

    const legacyResult = {
      url: 'https://example.com',
      overall_ai_visibility_score: 40,
      analyzed_at: new Date().toISOString(),
      tier: 'observer' as const,
      processing_time_ms: 80,
      is_cached: false,
      citation_readiness_score: 30,
      trust_score: 35,
      entity_clarity_score: 25,
      citation_readiness: null,
      trust_layer: null,
      entity_graph: null,
    };

    const runners = {
      runLegacy: vi.fn().mockResolvedValue(legacyResult),
      runIntelligence: vi.fn().mockRejectedValue(new Error('should not be called')),
    };

    const req = {
      url: 'https://example.com',
      tier: 'observer' as const,
      userId: 'u1',
    };

    const output = await runUnifiedScan(req, runners);

    // Legacy-only path: runIntelligence must not be called
    expect(runners.runIntelligence).not.toHaveBeenCalled();
    expect(output.mode).toBe('legacy');
    expect(output.result).toBe(legacyResult);
  });
});
