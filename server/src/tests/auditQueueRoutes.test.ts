import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
  userId: 'user_scan_1',
  tier: 'observer' as string,
  workspaceId: 'ws_scan_1',
}));

const mockEnqueueAuditJob = vi.fn();
const mockEnforceAuditQuotaOrThrow = vi.fn();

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

vi.mock('../middleware/tieredRateLimiter.js', () => ({
  tieredRateLimit: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../infra/queues/auditQueue.js', () => ({
  enqueueAuditJob: (...args: unknown[]) => mockEnqueueAuditJob(...args),
  getAuditJob: vi.fn(),
}));

vi.mock('../services/controlPlane.js', () => ({
  getOrCreateTraceId: () => 'trace_test_123',
}));

vi.mock('../services/quotaEnforcement.js', () => ({
  enforceAuditQuotaOrThrow: (...args: unknown[]) => mockEnforceAuditQuotaOrThrow(...args),
  QuotaEnforcementError: class extends Error {},
}));

import auditQueueRoutes from '../routes/auditQueueRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', auditQueueRoutes);
  return app;
}

describe('auditQueueRoutes pagesPerScan contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.userId = 'user_scan_1';
    authState.workspaceId = 'ws_scan_1';
    authState.tier = 'observer';
    mockEnforceAuditQuotaOrThrow.mockResolvedValue({ remaining: 2, limit: 3, viaPackCredits: false });
  });

  it('uses the observer scan cap when enqueueing audit jobs', async () => {
    mockEnqueueAuditJob.mockResolvedValue('job_obs_1');

    const app = makeApp();
    const res = await request(app)
      .post('/api/audit')
      .send({ url: 'https://example.com' });

    expect(res.status).toBe(200);
    expect(res.body.jobId).toBe('job_obs_1');
    expect(mockEnforceAuditQuotaOrThrow).toHaveBeenCalled();
    expect(mockEnqueueAuditJob).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user_scan_1',
        workspaceId: 'ws_scan_1',
        tier: 'observer',
        pagesPerScan: 2,
      }),
    );
  });

  it('uses the signal scan cap when enqueueing audit jobs', async () => {
    authState.tier = 'signal';
    mockEnqueueAuditJob.mockResolvedValue('job_signal_1');

    const app = makeApp();
    const res = await request(app)
      .post('/api/audit')
      .send({ url: 'https://example.com', priority: 'high' });

    expect(res.status).toBe(200);
    expect(res.body.jobId).toBe('job_signal_1');
    expect(mockEnqueueAuditJob).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: 'signal',
        pagesPerScan: 100,
        priority: 'high',
      }),
    );
  });
});