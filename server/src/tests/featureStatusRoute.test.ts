import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetScheduledRescans = vi.fn();
const mockListScheduledRescanSummaries = vi.fn();
const mockCountScheduledRescans = vi.fn();
const mockListDeployVerificationJobs = vi.fn();
const mockListApiKeys = vi.fn();
const mockListWebhooks = vi.fn();
const mockListReportDeliveries = vi.fn();
const mockUsageQuery = vi.fn();
const mockGetUnreadNotificationCount = vi.fn();
const mockGetUserMilestones = vi.fn();
const mockGetNextMilestones = vi.fn();
const mockGetToolUsageSummary = vi.fn();

const mockUserTier = vi.hoisted(() => ({ value: 'signal' as string }));
const mockUserId = vi.hoisted(() => ({ value: 'user_123' }));

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: mockUserId.value, tier: mockUserTier.value };
    next();
  },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (req: any, _res: any, next: any) => {
    req.workspace = { id: String(req.headers['x-workspace-id'] || 'ws_123') };
    next();
  },
}));

vi.mock('../services/scheduledRescanService.js', () => ({
  createScheduledRescan: vi.fn(),
  getScheduledRescans: (...args: unknown[]) => mockGetScheduledRescans(...args),
  listScheduledRescanSummaries: (...args: unknown[]) => mockListScheduledRescanSummaries(...args),
  countScheduledRescans: (...args: unknown[]) => mockCountScheduledRescans(...args),
  updateScheduledRescan: vi.fn(),
  deleteScheduledRescan: vi.fn(),
}));

vi.mock('../services/deployVerificationService.js', () => ({
  createDeployVerificationJob: vi.fn(),
  listDeployVerificationJobs: (...args: unknown[]) => mockListDeployVerificationJobs(...args),
  updateDeployVerificationJob: vi.fn(),
}));

vi.mock('../services/deployHookService.js', () => ({
  createDeployHookEndpoint: vi.fn(),
  deleteDeployHookEndpoint: vi.fn(),
  listDeployHookEndpoints: vi.fn(),
  updateDeployHookEndpoint: vi.fn(),
}));

vi.mock('../services/apiKeyService.js', () => ({
  createApiKey: vi.fn(),
  listApiKeys: (...args: unknown[]) => mockListApiKeys(...args),
  revokeApiKey: vi.fn(),
  toggleApiKey: vi.fn(),
}));

vi.mock('../services/webhookService.js', () => ({
  createWebhook: vi.fn(),
  listWebhooks: (...args: unknown[]) => mockListWebhooks(...args),
  deleteWebhook: vi.fn(),
  toggleWebhook: vi.fn(),
  testWebhook: vi.fn(),
  updateWebhook: vi.fn(),
  getWebhookIntegrationCatalog: vi.fn(),
}));

vi.mock('../services/brandingService.js', () => ({
  getBranding: vi.fn(),
  upsertBranding: vi.fn(),
  deleteBranding: vi.fn(),
}));

vi.mock('../services/reportDeliveryService.js', () => ({
  createReportDelivery: vi.fn(),
  deleteReportDelivery: vi.fn(),
  listReportDeliveries: (...args: unknown[]) => mockListReportDeliveries(...args),
  updateReportDelivery: vi.fn(),
}));

vi.mock('../services/reportPdfService.js', () => ({
  renderPdfFromHtml: vi.fn(),
}));

vi.mock('../services/notificationService.js', () => ({
  getUnreadNotificationCount: (...args: unknown[]) => mockGetUnreadNotificationCount(...args),
  listNotificationsForUser: vi.fn(),
  markAllNotificationsReadForUser: vi.fn(),
  markNotificationReadForUser: vi.fn(),
}));

vi.mock('../services/scheduledPlatformNotifications.js', () => ({
  cancelScheduledPlatformNotification: vi.fn(),
  listScheduledPlatformNotifications: vi.fn(),
  publishPlatformNotificationImmediate: vi.fn(),
  publishScheduledPlatformNotificationNow: vi.fn(),
  schedulePlatformNotification: vi.fn(),
}));

vi.mock('../services/nicheDiscoveryService.js', () => ({
  runDiscovery: vi.fn(),
  addDiscoveredToSchedule: vi.fn(),
  getJob: vi.fn(),
  listJobs: vi.fn(),
}));

vi.mock('../services/scanPackCredits.js', () => ({
  consumePackCredits: vi.fn(),
  getAvailablePackCredits: vi.fn(),
}));

vi.mock('../services/sseHub.js', () => ({
  addClient: vi.fn(),
}));

vi.mock('../services/googleMeasurement.js', () => ({
  isGoogleMeasurementConfigured: vi.fn().mockReturnValue(false),
  isValidMeasurementEventName: vi.fn().mockReturnValue(true),
  sendMeasurementEvent: vi.fn(),
}));

vi.mock('../services/privateExposureScanService.js', () => ({
  runPrivateExposureScan: vi.fn(),
}));

vi.mock('../services/auditTruthService.js', () => ({
  listAuditTruthHistory: vi.fn(),
}));

vi.mock('../services/milestoneService.js', () => ({
  getUserMilestones: (...args: unknown[]) => mockGetUserMilestones(...args),
  getNextMilestones: (...args: unknown[]) => mockGetNextMilestones(...args),
}));

vi.mock('../services/toolCreditGate.js', () => ({
  getToolUsageSummary: (...args: unknown[]) => mockGetToolUsageSummary(...args),
}));

vi.mock('../lib/urlSafety.js', () => ({
  normalizePublicHttpUrl: vi.fn().mockReturnValue({ ok: true, normalized: 'https://example.com' }),
}));

vi.mock('../lib/utils/jwt.js', () => ({
  verifyUserToken: vi.fn(),
}));

vi.mock('../models/User.js', () => ({
  getUserById: vi.fn(),
}));

vi.mock('../middleware/usageEnforcement.js', () => ({
  enforceFeature: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../services/postgresql.js', () => ({
  dbConfigured: true,
  getPool: () => ({
    query: (...args: unknown[]) => mockUsageQuery(...args),
  }),
}));

import featureRoutes from '../routes/featureRoutes.js';

describe('GET /api/features/status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserTier.value = 'signal';
    mockUserId.value = 'user_123';
    mockGetUnreadNotificationCount.mockResolvedValue(0);
    mockGetUserMilestones.mockResolvedValue([]);
    mockGetNextMilestones.mockResolvedValue([]);
    mockGetToolUsageSummary.mockResolvedValue(null);
  });

  it('returns live feature availability, counts, and generatedAt for signal tier', async () => {
    mockGetScheduledRescans.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]);
    mockCountScheduledRescans.mockResolvedValue(2);
    mockListDeployVerificationJobs.mockResolvedValue([{ id: 'd1' }]);
    mockListApiKeys.mockResolvedValue([{ id: 'k1' }]);
    mockListWebhooks.mockResolvedValue([{ id: 'w1' }, { id: 'w2' }]);
    mockListReportDeliveries.mockResolvedValue([]);
    mockUsageQuery
      .mockResolvedValueOnce({ rows: [{ total_requests: 12 }] })
      .mockResolvedValueOnce({ rows: [{ total_audits: 5, total_pages: 50 }] })
      .mockResolvedValueOnce({ rows: [{ credits_remaining: 9 }] })
      .mockResolvedValueOnce({ rows: [{ total_earned: 25 }] })
      .mockResolvedValueOnce({ rows: [{ trial_ends_at: null, trial_used: false }] });

    const app = express();
    app.use(express.json());
    app.use('/api/features', featureRoutes);

    const res = await request(app).get('/api/features/status');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.generatedAt).toBe('string');
    expect(res.body.data.tier).toBe('signal');
    expect(res.body.data.capabilities).toEqual(
      expect.objectContaining({
        pagesPerScan: 100,
        competitors: 10,
        hasExports: true,
        hasReportHistory: true,
        hasApiAccess: true,
        hasScheduledRescans: true,
        hasShareableLink: true,
      }),
    );
    expect(res.body.data.usage).toEqual(
      expect.objectContaining({
        monthlyLimit: 400,
        usedThisMonth: 12,
        remainingThisMonth: 388,
      }),
    );
    expect(res.body.data.credits).toEqual({
      packCreditsRemaining: 9,
      referralCreditsEarnedTotal: 25,
      totalAuditCreditsAvailable: 397,
    });
    expect(res.body.data.features.scheduledRescans).toEqual(
      expect.objectContaining({ available: true, count: 2 }),
    );
    expect(res.body.data.features.apiAccess).toEqual(
      expect.objectContaining({ available: true, keyCount: 1 }),
    );
    expect(res.body.data.features.webhooks).toEqual(
      expect.objectContaining({ available: true, count: 2 }),
    );

    expect(mockCountScheduledRescans).toHaveBeenCalledWith('user_123', 'ws_123');
    expect(mockListApiKeys).toHaveBeenCalledWith('user_123', 'ws_123');
    expect(mockListWebhooks).toHaveBeenCalledWith('user_123', 'ws_123');
  });

  it('returns unavailable state for observer tier without calling feature services', async () => {
    mockUserTier.value = 'observer';
    mockUserId.value = 'user_obs_456';
    mockUsageQuery
      .mockResolvedValueOnce({ rows: [{ total_requests: 3 }] })
      .mockResolvedValueOnce({ rows: [{ total_audits: 3, total_pages: 6 }] })
      .mockResolvedValueOnce({ rows: [{ credits_remaining: 0 }] })
      .mockResolvedValueOnce({ rows: [{ total_earned: 0 }] })
      .mockResolvedValueOnce({ rows: [{ trial_ends_at: null, trial_used: false }] });

    const app = express();
    app.use(express.json());
    app.use('/api/features', featureRoutes);

    const res = await request(app).get('/api/features/status');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tier).toBe('observer');
    expect(res.body.data.capabilities).toEqual(
      expect.objectContaining({
        pagesPerScan: 2,
        competitors: 0,
        hasExports: false,
        hasReportHistory: false,
        hasApiAccess: false,
        hasScheduledRescans: false,
      }),
    );
    expect(res.body.data.usage).toEqual(
      expect.objectContaining({
        monthlyLimit: 3,
        usedThisMonth: 3,
        remainingThisMonth: 0,
      }),
    );
    expect(res.body.data.credits).toEqual({
      packCreditsRemaining: 0,
      referralCreditsEarnedTotal: 0,
      totalAuditCreditsAvailable: 0,
    });
    expect(res.body.data.features.scheduledRescans).toEqual(
      expect.objectContaining({ available: false, count: 0 }),
    );
    expect(res.body.data.features.apiAccess).toEqual(
      expect.objectContaining({ available: false, keyCount: 0 }),
    );
    expect(res.body.data.features.webhooks).toEqual(
      expect.objectContaining({ available: false, count: 0 }),
    );

    expect(mockGetScheduledRescans).not.toHaveBeenCalled();
    expect(mockListApiKeys).not.toHaveBeenCalled();
    expect(mockListWebhooks).not.toHaveBeenCalled();
  });

  it('does not reuse status cache across different workspaces for the same user', async () => {
    const apiKeysState = { value: [{ id: 'k_ws_1' }] as any[] };

    mockListApiKeys.mockImplementation(async () => apiKeysState.value);
    mockListWebhooks.mockResolvedValue([]);
    mockListDeployVerificationJobs.mockResolvedValue([]);
    mockCountScheduledRescans.mockResolvedValue(0);
    mockListReportDeliveries.mockResolvedValue([]);
    mockUsageQuery
      .mockResolvedValue({ rows: [{ total_requests: 1 }] })
      .mockResolvedValue({ rows: [{ total_audits: 1, total_pages: 1 }] })
      .mockResolvedValue({ rows: [{ credits_remaining: 0 }] })
      .mockResolvedValue({ rows: [{ total_earned: 0 }] })
      .mockResolvedValue({ rows: [{ trial_ends_at: null, trial_used: false }] });

    const app = express();
    app.use(express.json());
    app.use('/api/features', featureRoutes);

    apiKeysState.value = [{ id: 'k_ws_1' }];
    const first = await request(app).get('/api/features/status').set('x-workspace-id', 'ws_1');
    expect(first.status).toBe(200);
    expect(first.body.data.features.apiAccess.keyCount).toBe(1);

    apiKeysState.value = [{ id: 'k_ws_2' }, { id: 'k_ws_2_b' }];
    const second = await request(app).get('/api/features/status').set('x-workspace-id', 'ws_2');
    expect(second.status).toBe(200);
    expect(second.body.data.features.apiAccess.keyCount).toBe(2);
  });
});

describe('GET /api/features/notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserId.value = 'user_123';
  });

  it('returns 401 (not 500) when the request is unauthenticated (no req.user)', async () => {
    // Simulate an unauthenticated request by clearing req.user in the auth mock.
    const originalAuth = (await import('../middleware/authRequired.js')) as any;
    const originalAuthRequired = originalAuth.authRequired;
    originalAuth.authRequired = (_req: any, res: any) => {
      return res.status(401).json({ error: 'Not authenticated. Please log in.', code: 'NO_TOKEN' });
    };

    try {
      const app = express();
      app.use(express.json());
      app.use('/api/features', featureRoutes);

      const res = await request(app).get('/api/features/notifications?limit=25');
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('NO_TOKEN');
    } finally {
      originalAuth.authRequired = originalAuthRequired;
    }
  });

  it('returns 200 with notifications and unread count for an authenticated user', async () => {
    const mockListNotifications = vi.fn().mockResolvedValue([{ id: 'n1', title: 'Hello' }]);
    const mockGetUnread = vi.fn().mockResolvedValue(3);
    const notifService = (await import('../services/notificationService.js')) as any;
    notifService.listNotificationsForUser = mockListNotifications;
    notifService.getUnreadNotificationCount = mockGetUnread;

    const app = express();
    app.use(express.json());
    app.use('/api/features', featureRoutes);

    const res = await request(app).get('/api/features/notifications?limit=25');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.notifications).toEqual([{ id: 'n1', title: 'Hello' }]);
    expect(res.body.data.unreadCount).toBe(3);
    expect(mockListNotifications).toHaveBeenCalledWith('user_123', 25);
  });

  it('returns 503 degraded (not 500) on transient DB disconnect', async () => {
    const notifService = (await import('../services/notificationService.js')) as any;
    notifService.listNotificationsForUser = vi
      .fn()
      .mockRejectedValue(new Error('Connection terminated unexpectedly'));
    notifService.getUnreadNotificationCount = vi.fn();

    const app = express();
    app.use(express.json());
    app.use('/api/features', featureRoutes);

    const res = await request(app).get('/api/features/notifications?limit=25');
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('NOTIFICATIONS_TEMPORARILYRILY_UNAVAILABLE');
  });
});
