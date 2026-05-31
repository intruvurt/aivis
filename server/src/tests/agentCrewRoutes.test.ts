import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../../../shared/types.js', () => ({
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
  CrewOwnershipError: class CrewOwnershipError extends Error {},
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

    expect(res.status).toBe(503);
    expect(res.body.feature).toBe('agent_crew');
    expect(res.body.status).toBe('coming_soon');
  });

  it('blocks operational routes while closed beta is active', async () => {
    const res = await request(makeApp()).get('/api/agent-crew/workflows');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('coming_soon');
  });
});
