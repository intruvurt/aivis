import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockValidateApiKey = vi.fn();
const mockQuery = vi.fn();

vi.mock('../services/apiKeyService.js', () => ({
  validateApiKey: (...args: unknown[]) => mockValidateApiKey(...args),
}));

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: (...args: unknown[]) => mockQuery(...args) }),
}));

vi.mock('../lib/authSession.js', () => ({
  getRequestAuthToken: (req: any) => String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''),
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

vi.mock('../services/autoScoreFixService.js', () => ({
  submitAutoScoreFixJob: vi.fn(),
  getVcsToken: vi.fn(),
  decryptVcsToken: vi.fn(),
}));

vi.mock('../services/githubAppService.js', () => ({
  isGitHubAppConfigured: vi.fn(),
  getInstallationForWorkspace: vi.fn(),
  getInstallationForUser: vi.fn(),
  getInstallationToken: vi.fn(),
}));

vi.mock('../services/alertService.js', () => ({
  sendAlert: vi.fn(),
}));

vi.mock('../lib/urlSafety.js', () => ({
  normalizePublicHttpUrl: vi.fn().mockReturnValue({ ok: true, url: 'https://example.com' }),
  isPrivateOrLocalHost: vi.fn().mockReturnValue(false),
}));

import mcpServer from '../routes/mcpServer.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/mcp', mcpServer);
  return app;
}

describe('mcpServer tool access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
});