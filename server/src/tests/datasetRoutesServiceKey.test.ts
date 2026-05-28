import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRecordVisibilityObservationEndpoint = vi.fn(async (_req: any, res: any) => {
  res.status(200).json({ success: true });
});

vi.mock('../controllers/dataset.controllers.js', () => ({
  getVerticals: vi.fn(),
  getSummary: vi.fn(),
  listEntries: vi.fn(),
  ingest: vi.fn(),
  annotate: vi.fn(),
  synthesize: vi.fn(),
  audit: vi.fn(),
  auditBatch: vi.fn(),
  review: vi.fn(),
  getProof: vi.fn(),
  removeEntry: vi.fn(),
  getHeatIndex: vi.fn(),
  streamHeatIndex: vi.fn(),
  recordVisibilityObservationEndpoint: (...args: unknown[]) => mockRecordVisibilityObservationEndpoint(...args),
}));

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (_req: any, _res: any, next: any) => next(),
}));

import datasetRoutes from '../routes/datasetRoutes.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/dataset', datasetRoutes);
  return app;
}

describe('dataset visibility record service key guard', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalServiceKey = process.env.AIVIS_SERVICE_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    process.env.AIVIS_SERVICE_KEY = originalServiceKey;
  });

  it('fails closed in production when service key is missing', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.AIVIS_SERVICE_KEY;

    const res = await request(makeApp())
      .post('/api/dataset/visibility/record')
      .send({ entryId: 'e1', userId: 'u1' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('SERVICE_KEY_NOT_CONFIGURED');
  });

  it('fails closed in local/dev when service key is missing', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.AIVIS_SERVICE_KEY;

    const res = await request(makeApp())
      .post('/api/dataset/visibility/record')
      .send({ entryId: 'e1', userId: 'u1' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('SERVICE_KEY_NOT_CONFIGURED');
  });

  it('requires matching X-Service-Key when configured', async () => {
    process.env.NODE_ENV = 'production';
    process.env.AIVIS_SERVICE_KEY = 'top-secret';

    const bad = await request(makeApp())
      .post('/api/dataset/visibility/record')
      .set('X-Service-Key', 'wrong')
      .send({ entryId: 'e1', userId: 'u1' });

    const good = await request(makeApp())
      .post('/api/dataset/visibility/record')
      .set('X-Service-Key', 'top-secret')
      .send({ entryId: 'e1', userId: 'u1' });

    expect(bad.status).toBe(401);
    expect(good.status).toBe(200);
  });
});
