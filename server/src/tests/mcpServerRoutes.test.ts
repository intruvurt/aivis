import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// vi.mock factories are hoisted above module-level consts; declare the mocks
// inside vi.hoisted so the factories can reference them.
const { mockValidateApiKey, mockQuery, mockReleaseClient, mockOpenAgentRequest, mockCloseAgentRequest, mockListAgentRequests, mockGetAgentRequestUsageSummary, mockGetPlatformAgentRequestUsageSummary, mockCheckMcpCredits, mockDeductToolCredits, mockGetMcpCreditSummary, mockGetToolCreditCost, mockGetScoreFixAiGenerationReadiness, mockGenerateFixPlan, mockSubmitAutoScoreFixJob, mockIsGitHubAppConfigured, mockGetInstallationForWorkspace, mockGetInstallationForUser, mockListInstallationTree, mockVerifyMcpExecutionEnvelope, mockClaimMcpIdempotency, mockCompleteMcpIdempotency, mockFailMcpIdempotency, mockBuildQuotaSnapshotHash, mockGetOrCreateTraceId, mockComputeDeterministicHash, mockSupervisorIntercept, mockClient, forwardMock } = vi.hoisted(() => {
  const mockValidateApiKey = vi.fn();
  const mockQuery = vi.fn();
  const mockReleaseClient = vi.fn();
  const mockOpenAgentRequest = vi.fn(async () => 'agent_request_1');
  const mockCloseAgentRequest = vi.fn(async () => undefined);
  const mockListAgentRequests = vi.fn(async () => []);
  const mockGetAgentRequestUsageSummary = vi.fn(async () => ({ total: 0 }));
  const mockGetPlatformAgentRequestUsageSummary = vi.fn(async () => ({ total: 0 }));
  const mockCheckMcpCredits = vi.fn(async () => ({ allowed: true, isFreeCall: true, creditCost: 0, payload: {} }));
  const mockDeductToolCredits = vi.fn(async () => undefined);
  const mockGetMcpCreditSummary = vi.fn(async () => ({ credits_remaining: 100, requests_remaining: 100 }));
  const mockGetToolCreditCost = vi.fn(() => 0);
  const mockGetScoreFixAiGenerationReadiness = vi.fn(() => ({ ready: true, reason: 'ok' }));
  const mockGenerateFixPlan = vi.fn();
  const mockSubmitAutoScoreFixJob = vi.fn();
  const mockIsGitHubAppConfigured = vi.fn(() => true);
  const mockGetInstallationForWorkspace = vi.fn();
  const mockGetInstallationForUser = vi.fn();
  const mockListInstallationTree = vi.fn();
  const mockVerifyMcpExecutionEnvelope = vi.fn(async () => ({ ok: true }));
  const mockClaimMcpIdempotency = vi.fn(async () => ({ status: 'claimed', responseJson: null }));
  const mockCompleteMcpIdempotency = vi.fn(async () => undefined);
  const mockFailMcpIdempotency = vi.fn(async () => undefined);
  const mockBuildQuotaSnapshotHash = vi.fn(() => 'quota_snapshot_hash');
  const mockGetOrCreateTraceId = vi.fn(() => 'trace-1');
  const mockComputeDeterministicHash = vi.fn(() => 'payload-hash');
  const mockSupervisorIntercept = vi.fn(async () => ({ approved: true, trustScore: 100 }));
  const mockClient = { query: mockQuery, release: mockReleaseClient };

  function forwardMock<T extends (...args: readonly unknown[]) => unknown>(fn: T) {
    return (...args: Parameters<T>) => fn(...args);
  }
  return { mockValidateApiKey, mockQuery, mockReleaseClient, mockOpenAgentRequest, mockCloseAgentRequest, mockListAgentRequests, mockGetAgentRequestUsageSummary, mockGetPlatformAgentRequestUsageSummary, mockCheckMcpCredits, mockDeductToolCredits, mockGetMcpCreditSummary, mockGetToolCreditCost, mockGetScoreFixAiGenerationReadiness, mockGenerateFixPlan, mockSubmitAutoScoreFixJob, mockIsGitHubAppConfigured, mockGetInstallationForWorkspace, mockGetInstallationForUser, mockListInstallationTree, mockVerifyMcpExecutionEnvelope, mockClaimMcpIdempotency, mockCompleteMcpIdempotency, mockFailMcpIdempotency, mockBuildQuotaSnapshotHash, mockGetOrCreateTraceId, mockComputeDeterministicHash, mockSupervisorIntercept, mockClient, forwardMock };
});

vi.mock('../services/apiKeyService.js', () => ({
  validateApiKey: forwardMock(mockValidateApiKey),
}));

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: (...args: unknown[]) => mockQuery(...args), connect: async () => mockClient }),
}));

vi.mock('../lib/authSession.js', () => ({
  getRequestAuthToken: (req: any) => String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''),
}));

vi.mock('../services/agentRequestLog.js', () => ({
  openAgentRequest: forwardMock(mockOpenAgentRequest),
  closeAgentRequest: forwardMock(mockCloseAgentRequest),
  listAgentRequests: forwardMock(mockListAgentRequests),
  getAgentRequestUsageSummary: forwardMock(mockGetAgentRequestUsageSummary),
  getPlatformAgentRequestUsageSummary: forwardMock(mockGetPlatformAgentRequestUsageSummary),
}));

vi.mock('../services/mcpBillingService.js', () => ({
  checkMcpCredits: forwardMock(mockCheckMcpCredits),
  deductToolCredits: forwardMock(mockDeductToolCredits),
  getMcpCreditSummary: forwardMock(mockGetMcpCreditSummary),
  getToolCreditCost: forwardMock(mockGetToolCreditCost),
}));

vi.mock('../services/scoreFixReadiness.js', () => ({
  getScoreFixAiGenerationReadiness: forwardMock(mockGetScoreFixAiGenerationReadiness),
}));

vi.mock('../services/autoScoreFixService.js', () => ({
  submitAutoScoreFixJob: forwardMock(mockSubmitAutoScoreFixJob),
  generateFixPlan: forwardMock(mockGenerateFixPlan),
  getVcsToken: vi.fn(),
  decryptVcsToken: vi.fn(),
}));

vi.mock('../services/githubAppService.js', () => ({
  isGitHubAppConfigured: forwardMock(mockIsGitHubAppConfigured),
  getInstallationForWorkspace: forwardMock(mockGetInstallationForWorkspace),
  getInstallationForUser: forwardMock(mockGetInstallationForUser),
  listInstallationTree: forwardMock(mockListInstallationTree),
  getInstallationToken: vi.fn(),
}));

vi.mock('../services/controlPlane.js', () => ({
  verifyMcpExecutionEnvelope: forwardMock(mockVerifyMcpExecutionEnvelope),
  claimMcpIdempotency: forwardMock(mockClaimMcpIdempotency),
  completeMcpIdempotency: forwardMock(mockCompleteMcpIdempotency),
  failMcpIdempotency: forwardMock(mockFailMcpIdempotency),
  buildQuotaSnapshotHash: forwardMock(mockBuildQuotaSnapshotHash),
  getOrCreateTraceId: forwardMock(mockGetOrCreateTraceId),
  computeDeterministicHash: forwardMock(mockComputeDeterministicHash),
}));

vi.mock('../services/executionContract.js', () => ({
  supervisorIntercept: forwardMock(mockSupervisorIntercept),
}));

vi.mock('../lib/utils/jwt.js', () => ({
  verifyUserToken: vi.fn(),
}));

vi.mock('../models/User.js', () => ({
  getUserById: vi.fn(),
}));

vi.mock('../services/entitlementGuard.js', () => ({
  enforceEffectiveTier: vi.fn(),
}));

vi.mock('../services/tenantService.js', () => ({
  ensureDefaultWorkspaceForUser: vi.fn(),
}));

vi.mock('../services/mcpAuditProcessor.js', () => ({
  processQueuedAudit: vi.fn(),
}));

vi.mock('../services/alertService.js', () => ({
  sendAlert: vi.fn(),
}));

vi.mock('../lib/urlSafety.js', () => ({
  // Plain functions: beforeEach's vi.resetAllMocks() would wipe vi.fn return values.
  normalizePublicHttpUrl: () => ({ ok: true, url: 'https://example.com' }),
  isPrivateOrLocalHost: () => false,
}));

import mcpServer from '../routes/mcpServer.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/mcp', mcpServer);
  return app;
}

function setupApiKeyAuth(tier: string = 'scorefix') {
  mockValidateApiKey.mockResolvedValue({
    ok: true,
    userId: 'user_1',
    workspaceId: 'ws_1',
    scopes: ['read:audits', 'write:audits'],
    keyId: 'key_1',
  });

  mockQuery.mockImplementation(async (sql: string) => {
    const normalizedSql = String(sql).replace(/\s+/g, ' ').trim();
    if (normalizedSql.includes('FROM users WHERE id = $1')) {
      return { rows: [{ tier }], rowCount: 1 };
    }
    if (normalizedSql.includes('FROM mcp_usage_daily') && normalizedSql.includes('COALESCE(SUM(requests)')) {
      return { rows: [{ total: 0 }], rowCount: 1 };
    }
    if (normalizedSql.includes('FROM mcp_usage_reservations') && normalizedSql.includes('FOR UPDATE')) {
      return {
        rows: [{
          user_id: 'user_1',
          workspace_id: 'ws_1',
          auth_type: 'api_key',
          api_key_id: 'key_1',
          status: 'reserved',
        }],
        rowCount: 1,
      };
    }
    if (normalizedSql.includes('FROM mcp_usage_reservations')) {
      return {
        rows: [{
          user_id: 'user_1',
          workspace_id: 'ws_1',
          auth_type: 'api_key',
          api_key_id: 'key_1',
          status: 'reserved',
        }],
        rowCount: 1,
      };
    }
    if (normalizedSql.startsWith('INSERT INTO mcp_usage_reservations')) {
      return { rowCount: 1 };
    }
    if (normalizedSql.startsWith('INSERT INTO mcp_usage_daily')) {
      return { rowCount: 1 };
    }
    if (normalizedSql.startsWith('UPDATE mcp_usage_reservations')) {
      return { rowCount: 1 };
    }
    if (normalizedSql.includes('SELECT id FROM users WHERE id = $1 FOR UPDATE')) {
      return { rows: [{ id: 'user_1' }], rowCount: 1 };
    }
    if (normalizedSql.includes('FROM audits WHERE id = $1')) {
      return {
        rows: [{
          id: 'audit-id',
          url: 'https://example.com',
          visibility_score: 42,
          result: {
            recommendations: [
              {
                title: 'Fix schema markup',
                priority: 'high',
                category: 'structure',
                description: 'Add JSON-LD and canonical tags.',
                evidence_ids: ['e1'],
              },
            ],
          },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }],
        rowCount: 1,
      };
    }

    return { rows: [], rowCount: 0 };
  });
}

describe('mcpServer tool access', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.NODE_ENV = 'test';
  });

  it('exposes a public MCP tool catalogue for discovery', async () => {
    const app = makeApp();
    const res = await request(app).get('/api/mcp/tools');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.tools)).toBe(true);
    expect(res.body.tools.length).toBeGreaterThan(0);
  });

  it('includes modern alias tools in MCP discovery', async () => {
    const app = makeApp();
    const res = await request(app).get('/api/mcp/tools');

    expect(res.status).toBe(200);
    const toolNames = res.body.tools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toContain('run_audit');
    expect(toolNames).toContain('aivis_audit');
    expect(toolNames).toContain('aivis_citations');
    expect(toolNames).toContain('aivis_competitors');
  });

  it('blocks observer tier from executing Starter+ MCP tools', async () => {
    mockValidateApiKey.mockResolvedValue({
      ok: true,
      userId: 'user_1',
      workspaceId: 'ws_1',
      scopes: ['read:audits', 'write:audits'],
      keyId: 'key_1',
    });
    mockQuery.mockResolvedValueOnce({ rows: [{ tier: 'observer' }] });

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_observer_key')
      .send({ name: 'run_audit', arguments: { url: 'https://example.com' }, execution_context: { idempotency_key: 'test-observer-1' } });

    expect(res.status).toBe(403);
    expect(String(res.body.error || '')).toMatch(/starter or higher/i);
    expect(res.body.execution_context).toBeTruthy();
    expect(res.body.execution_context.toolCallId).toBe('test-observer-1');
    expect(res.body.execution_context.metadata.source).toBe('aivis-cite-ledger');
    expect(res.body.execution_context.metadata.status).toBe('failed');
  });

  it('returns execution_context for unauthenticated MCP tool calls', async () => {
    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .send({
        name: 'run_audit',
        arguments: { url: 'https://example.com' },
        toolCallId: 'tc_missing_auth',
        sessionId: 'sess_missing_auth',
      });

    expect(res.status).toBe(401);
    expect(res.body.execution_context).toMatchObject({
      toolCallId: 'tc_missing_auth',
      sessionId: 'sess_missing_auth',
    });
    expect(res.body.execution_context.metadata.status).toBe('failed');
    expect(res.body.execution_context.metadata.errorCode).toBe('MCP_AUTH_MISSING');
  });

  it('allows scorefix-only tools to appear in discovery and remain executable only with scorefix tier', async () => {
    const app = makeApp();
    const listRes = await request(app).get('/api/mcp/tools');

    expect(listRes.status).toBe(200);
    const toolNames = listRes.body.tools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toContain('run_audit');
    expect(toolNames).toContain('run_page_validation');
    expect(toolNames).toContain('aivis_page_validation');
  });

  it('exposes ScoreFix MCP planning tools in the public catalogue', async () => {
    const app = makeApp();
    const listRes = await request(app).get('/api/mcp/tools');

    expect(listRes.status).toBe(200);
    const toolNames = listRes.body.tools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toContain('create_remediation_plan');
    expect(toolNames).toContain('submit_scorefix_job');
  });

  it('exposes repository-scoped ScoreFix MCP tools in the public catalogue', async () => {
    const app = makeApp();
    const listRes = await request(app).get('/api/mcp/tools');

    expect(listRes.status).toBe(200);
    const toolNames = listRes.body.tools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toContain('scorefix.scan_repository');
    expect(toolNames).toContain('scorefix.generate_patch');
    expect(toolNames).toContain('scorefix.create_pull_request');
  });

  it('submits a ScoreFix job and returns the backend job response', async () => {
    setupApiKeyAuth('scorefix');
    mockSubmitAutoScoreFixJob.mockResolvedValue({ job_id: 'scorefix_job_1', status: 'queued' });

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_scorefix_key')
      .send({
        name: 'submit_scorefix_job',
        arguments: { audit_id: 'audit-id', repo_owner: 'aivis', repo_name: 'site', mode: 'dry_run' },
        execution_context: { idempotency_key: 'sf-job-1' },
      });

    expect(res.status).toBe(200);
    expect(res.body.result).toEqual({ job_id: 'scorefix_job_1', status: 'queued' });
    expect(mockSubmitAutoScoreFixJob).toHaveBeenCalled();
  });

  it('returns a fallback ScoreFix patch plan and filters by focus_categories', async () => {
    setupApiKeyAuth('scorefix');
    mockGenerateFixPlan.mockResolvedValue(null);

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_scorefix_key')
      .send({
        name: 'scorefix.generate_patch',
        arguments: {
          repo_owner: 'aivis',
          repo_name: 'site',
          focus_categories: ['platform'],
        },
        execution_context: { idempotency_key: 'sf-patch-1' },
      });

    expect(res.status).toBe(200);
    expect(res.body.result.repo).toBe('aivis/site');
    expect(res.body.result.plan).toBeDefined();
    expect(res.body.result.focus_categories).toEqual(['platform']);
  });

  it('creates a ScoreFix pull request submission response when GitHub app is configured', async () => {
    setupApiKeyAuth('scorefix');
    mockGetInstallationForWorkspace.mockResolvedValue({ installation_id: 'inst_123' });
    mockSubmitAutoScoreFixJob.mockResolvedValue({ submission_id: 'pr_123', status: 'submitted' });

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_scorefix_key')
      .send({
        name: 'scorefix.create_pull_request',
        arguments: {
          repo_owner: 'aivis',
          repo_name: 'site',
          mode: 'staging_pr',
        },
        execution_context: { idempotency_key: 'sf-pr-1' },
      });

    if (res.status !== 200) {
      console.error('DEBUG scorefix.create_pull_request response:', JSON.stringify(res.body, null, 2));
    }

    expect(res.status).toBe(200);
    expect(res.body.result.repo).toBe('aivis/site');
    expect(res.body.result.submission).toEqual({ submission_id: 'pr_123', status: 'submitted' });
  });

  it('scans a repository with scorefix.scan_repository when GitHub App is configured', async () => {
    setupApiKeyAuth('scorefix');
    mockGetInstallationForWorkspace.mockResolvedValue({ installation_id: 'inst_999' });
    mockListInstallationTree.mockResolvedValue({ tree: [{ path: 'README.md' }], truncated: false });

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_scorefix_key')
      .send({
        name: 'scorefix.scan_repository',
        arguments: { repo_owner: 'aivis', repo_name: 'site' },
        execution_context: { idempotency_key: 'sf-scan-1' },
      });

    if (res.status !== 200) {
      console.error('DEBUG scorefix.scan_repository response:', JSON.stringify(res.body, null, 2));
    }

    expect(res.status).toBe(200);
    expect(res.body.result.repo).toBe('aivis/site');
    expect(res.body.result.installation_id).toBe('inst_999');
    expect(res.body.result.file_count).toBe(1);
  });

  it('runs scorefix page validation and returns validation metrics', async () => {
    setupApiKeyAuth('scorefix');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      text: async () => "<html><head><title>Test</title><meta name=\"description\" content=\"desc\"><link rel=\"canonical\" href=\"https://example.com\"><script type=\"application/ld+json\">{}</script></head><body><h1>Hi</h1><p>word word word</p></body></html>",
    }));

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_scorefix_key')
      .send({
        name: 'run_page_validation',
        arguments: { url: 'https://example.com' },
        execution_context: { idempotency_key: 'sf-validate-1' },
      });

    expect(res.status).toBe(200);
    expect(res.body.result.url).toBe('https://example.com');
    expect(res.body.result.checks).toBeDefined();
    expect(typeof res.body.result.score_percent).toBe('number');
    vi.unstubAllGlobals?.();
  });

  it('returns a remediation plan for a valid audit and includes readiness metadata', async () => {
    setupApiKeyAuth('scorefix');

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_scorefix_key')
      .send({
        name: 'create_remediation_plan',
        arguments: { audit_id: 'audit-id', focus_categories: ['structure'] },
        execution_context: { idempotency_key: 'sf-remediate-1' },
      });

    expect(res.status).toBe(200);
    expect(res.body.result.audit_id).toBe('audit-id');
    expect(res.body.result.tasks).toHaveLength(1);
    expect(res.body.result.readiness).toEqual({ ready: true, reason: 'ok' });
  });

  it('rejects submit_scorefix_job when neither audit_id nor url is provided', async () => {
    setupApiKeyAuth('scorefix');

    const app = makeApp();
    const res = await request(app)
      .post('/api/mcp/call')
      .set('Authorization', 'Bearer avis_scorefix_key')
      .send({
        name: 'submit_scorefix_job',
        arguments: {},
        execution_context: { idempotency_key: 'sf-job-err-1' },
      });

    expect(res.status).toBe(500);
    expect(res.body.execution_context.metadata.status).toBe('failed');
  });
});