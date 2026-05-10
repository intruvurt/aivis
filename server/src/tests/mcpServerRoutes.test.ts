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

  it('blocks observer tier from the MCP tool list', async () => {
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
      .get('/api/mcp/tools')
      .set('Authorization', 'Bearer avis_observer_key');

    expect(res.status).toBe(403);
    expect(String(res.body.error || '')).toMatch(/starter or higher/i);
  });

  it('lists starter tools without exposing alignment-only or scorefix-only tools', async () => {
    mockValidateApiKey.mockResolvedValue({
      ok: true,
      userId: 'user_1',
      workspaceId: 'ws_1',
      scopes: ['read:audits', 'write:audits'],
      keyId: 'key_1',
    });
    mockQuery.mockResolvedValueOnce({ rows: [{ tier: 'starter' }] });

    const app = makeApp();
    const res = await request(app)
      .get('/api/mcp/tools')
      .set('Authorization', 'Bearer avis_starter_key');

    expect(res.status).toBe(200);
    const toolNames = res.body.tools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toContain('run_audit');
    expect(toolNames).not.toContain('list_audits');
    expect(toolNames).not.toContain('run_citation_test');
    expect(toolNames).not.toContain('run_page_validation');
  });

  it('lists signal tools and still hides scorefix-only tools', async () => {
    mockValidateApiKey.mockResolvedValue({
      ok: true,
      userId: 'user_2',
      workspaceId: 'ws_2',
      scopes: ['read:audits', 'write:audits', 'read:analytics'],
      keyId: 'key_2',
    });
    mockQuery.mockResolvedValueOnce({ rows: [{ tier: 'signal' }] });

    const app = makeApp();
    const res = await request(app)
      .get('/api/mcp/tools')
      .set('Authorization', 'Bearer avis_signal_key');

    expect(res.status).toBe(200);
    const toolNames = res.body.tools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toContain('list_audits');
    expect(toolNames).toContain('run_citation_test');
    expect(toolNames).not.toContain('run_page_validation');
  });

  it('lists scorefix-only tools only for scorefix tier', async () => {
    mockValidateApiKey.mockResolvedValue({
      ok: true,
      userId: 'user_3',
      workspaceId: 'ws_3',
      scopes: ['read:audits'],
      keyId: 'key_3',
    });
    mockQuery.mockResolvedValueOnce({ rows: [{ tier: 'scorefix' }] });

    const app = makeApp();
    const res = await request(app)
      .get('/api/mcp/tools')
      .set('Authorization', 'Bearer avis_scorefix_key');

    expect(res.status).toBe(200);
    const toolNames = res.body.tools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toContain('run_page_validation');
  });
});