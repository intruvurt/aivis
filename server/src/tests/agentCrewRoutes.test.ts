import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let currentUser: any = { id: 'u-1', email: 'owner@example.com', tier: 'signal' };
vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = currentUser;
    next();
  },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('@aivis/shared-types', () => ({
  meetsMinimumTier: vi.fn(() => true),
}));

vi.mock('../services/agentCrewService.js', () => ({
  createWorkflow: vi.fn(),
  listWorkflows: vi.fn(),
  runDiscovery: vi.fn(),
  generateDraft: vi.fn(),
  approveDraft: vi.fn(),
  rejectDraft: vi.fn(),
  publishDraft: vi.fn(),
  listDrafts: vi.fn(),
  getDraft: vi.fn(),
  runCitationCheck: vi.fn(),
  getWorkflowEvents: vi.fn(),
  listDiscoveryThreads: vi.fn(),
  CREW_CITATION_MODELS: ['perplexity/sonar'],
  CrewOwnershipError: class CrewOwnershipError extends Error { },
  CrewStateError: class CrewStateError extends Error { },
  CrewInputError: class CrewInputError extends Error { },
  CrewComplianceError: class CrewComplianceError extends Error {
    reason = 'compliance';
  },
}));

vi.mock('../services/publishingCredentialService.js', () => ({
  storeCredential: vi.fn(),
  revokeCredential: vi.fn(),
  listCredentials: vi.fn(),
}));

import agentCrewRoutes from '../routes/agentCrewRoutes.js';
import * as crew from '../services/agentCrewService.js';
import { RedditSearchError } from '../services/redditSearchClient.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/agent-crew', agentCrewRoutes);
  return app;
}

describe('agent crew closed beta UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AGENT_CREW_CLOSED_BETA = 'true';
    delete process.env.AGENT_CREW_BETA_USERS;
    currentUser = { id: 'u-1', email: 'owner@example.com', tier: 'signal' };
  });

  it('keeps capabilities route discoverable during closed beta with canonical tiering', async () => {
    const res = await request(makeApp()).get('/api/agent-crew/capabilities');

    expect(res.status).toBe(200);
    expect(res.body.feature_status).toBe('closed_beta');
    expect(res.body.tier.name).toBe('signal');
    expect(res.body.tier.name).not.toBe('growth');
  });

  it('returns explicit closed beta status endpoint', async () => {
    const res = await request(makeApp()).get('/api/agent-crew/status');

    expect(res.status).toBe(403);
    expect(res.body.feature).toBe('agent_crew');
    expect(res.body.status).toBe('coming_soon');
  });

  it('blocks operational routes while closed beta is active', async () => {
    const res = await request(makeApp()).get('/api/agent-crew/workflows');

    expect(res.status).toBe(403);
    expect(res.body.status).toBe('coming_soon');
  });
});

describe('agent crew beta testers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AGENT_CREW_CLOSED_BETA = 'true';
    process.env.AGENT_CREW_BETA_USERS = 'Owner@Example.com, some-other-id';
    process.env.REDDIT_CLIENT_ID = 'test-id';
    process.env.REDDIT_CLIENT_SECRET = 'test-secret';
    currentUser = { id: 'u-1', email: 'owner@example.com', tier: 'signal' };
  });

  it('lets a listed beta tester use operational routes while the beta is closed', async () => {
    vi.mocked(crew.listWorkflows).mockResolvedValue([] as any);
    const res = await request(makeApp()).get('/api/agent-crew/workflows');
    expect(res.status).toBe(200);
    expect(res.body.workflows).toEqual([]);
  });

  it('still blocks users who are not on the list', async () => {
    currentUser = { id: 'u-2', email: 'someone@example.com', tier: 'signal' };
    const res = await request(makeApp()).get('/api/agent-crew/workflows');
    expect(res.status).toBe(403);
  });

  it('reports access for the UI gate', async () => {
    const res = await request(makeApp()).get('/api/agent-crew/access');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ feature_status: 'closed_beta', has_access: true, tier_ok: true });
    expect(res.body.discovery_providers).toEqual({ reddit: true, x: false });
  });

  it('reports Reddit search as unavailable when neither Reddit credentials nor a web search key are set', async () => {
    const keys = ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET', 'REDDIT_API_KEY', 'YDC_API_KEY', 'SEARCH_API_KEY'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) { saved[k] = process.env[k]; delete process.env[k]; }
    try {
      const res = await request(makeApp()).get('/api/agent-crew/access');
      expect(res.body.discovery_providers).toEqual({ reddit: false, x: false });
    } finally {
      for (const k of keys) { if (saved[k] !== undefined) process.env[k] = saved[k]; }
    }
  });

  it('reports Reddit search as available through the web search key when no Reddit credentials are set', async () => {
    const keys = ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET', 'REDDIT_API_KEY', 'YDC_API_KEY', 'SEARCH_API_KEY'] as const;
    const saved: Record<string, string | undefined> = {};
    for (const k of keys) { saved[k] = process.env[k]; delete process.env[k]; }
    process.env.YDC_API_KEY = 'test-ydc-key';
    try {
      const res = await request(makeApp()).get('/api/agent-crew/access');
      expect(res.body.discovery_providers).toEqual({ reddit: true, x: false });
    } finally {
      for (const k of keys) { if (saved[k] !== undefined) process.env[k] = saved[k]; else delete process.env[k]; }
    }
  });

  it('maps an invalid draft transition to 409, not 500', async () => {
    vi.mocked(crew.approveDraft).mockRejectedValue(new (crew as any).CrewStateError('Only drafts waiting for review can be approved'));
    const res = await request(makeApp())
      .post('/api/agent-crew/drafts/7b0c8a52-8d9e-4c64-9d0a-1a2b3c4d5e6f/approve')
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/waiting for review/);
  });

  it('reports a failed Reddit search as an error, not as zero matches', async () => {
    vi.mocked(crew.runDiscovery).mockRejectedValue(new RedditSearchError('not_configured', 'public search returned 403'));
    const res = await request(makeApp())
      .post('/api/agent-crew/discovery/run')
      .send({ workflowId: '7b0c8a52-8d9e-4c64-9d0a-1a2b3c4d5e6f', providers: ['reddit'], keywords: ['llm citations'], minComments: 0, minAgeHours: 0 });
    // 503, not 502: a 502 looks like a broken gateway in the browser console.
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('reddit_not_configured');
    expect(res.body.threads_discovered).toBe(0);
    expect(res.body.error).toMatch(/Reddit search is not available/);
    expect(res.body.error).not.toMatch(/403|REDDIT_/);
  });

  it('never answers a failed Reddit search with 502', async () => {
    for (const kind of ['not_configured', 'auth_failed', 'blocked', 'unavailable'] as const) {
      vi.mocked(crew.runDiscovery).mockRejectedValue(new RedditSearchError(kind, 'detail'));
      const res = await request(makeApp())
        .post('/api/agent-crew/discovery/run')
        .send({ workflowId: '7b0c8a52-8d9e-4c64-9d0a-1a2b3c4d5e6f', providers: ['reddit'], keywords: ['llm citations'] });
      expect(res.status).toBe(503);
      expect(res.body.code).toBe(`reddit_${kind}`);
    }
    vi.mocked(crew.runDiscovery).mockRejectedValue(new RedditSearchError('rate_limited', 'detail'));
    const limited = await request(makeApp())
      .post('/api/agent-crew/discovery/run')
      .send({ workflowId: '7b0c8a52-8d9e-4c64-9d0a-1a2b3c4d5e6f', providers: ['reddit'], keywords: ['llm citations'] });
    expect(limited.status).toBe(429);
  });

  it('returns the threads a successful run stored', async () => {
    const thread = { id: 't-1', platform: 'reddit', thread_url: 'https://www.reddit.com/r/seo/comments/abc/x/', thread_title: 'x' };
    vi.mocked(crew.runDiscovery).mockResolvedValue([thread] as any);
    const res = await request(makeApp())
      .post('/api/agent-crew/discovery/run')
      .send({ workflowId: '7b0c8a52-8d9e-4c64-9d0a-1a2b3c4d5e6f', providers: ['reddit'], keywords: ['llm citations'] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, threads_discovered: 1 });
    expect(res.body.threads[0].thread_url).toBe(thread.thread_url);
  });

  it('rejects a non-UUID draft id before touching the database', async () => {
    const res = await request(makeApp()).get('/api/agent-crew/drafts/not-a-uuid');
    expect(res.status).toBe(400);
    expect(crew.getDraft).not.toHaveBeenCalled();
  });
});
