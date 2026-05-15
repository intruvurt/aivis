import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetEventCounts = vi.fn();
const mockValidateEventPayload = vi.fn();

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../services/analyticsGateway.js', () => ({
  queryAnalytics: vi.fn(),
  getEventCounts: (...args: unknown[]) => mockGetEventCounts(...args),
  validateEventPayload: (...args: unknown[]) => mockValidateEventPayload(...args),
}));

import analyticsGatewayRoutes from '../routes/analyticsGatewayRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', analyticsGatewayRoutes);
  return app;
}

describe('analytics gateway route contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValidateEventPayload.mockReturnValue({ ok: true });
    mockGetEventCounts.mockResolvedValue({ ok: true, data: { count: 1 } });
  });

  it('accepts canonical timeRangeMs query parameter', async () => {
    const res = await request(makeApp()).get('/api/analytics/events?event=scan_started&timeRangeMs=60000');

    expect(res.status).toBe(200);
    expect(mockGetEventCounts).toHaveBeenCalledWith('scan_started', 60000);
  });

  it('keeps compatibility with legacy timeRangMs query parameter', async () => {
    const res = await request(makeApp()).get('/api/analytics/events?event=scan_started&timeRangMs=120000');

    expect(res.status).toBe(200);
    expect(mockGetEventCounts).toHaveBeenCalledWith('scan_started', 120000);
  });
});
