import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
    userId: 'user_owner',
    orgId: 'org_1',
}));

const getAuditJobMock = vi.hoisted(() => vi.fn());

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: authState.userId, org_id: authState.orgId };
        next();
    },
}));

vi.mock('../middleware/tieredRateLimiter.js', () => ({
    tieredRateLimit: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../infra/queues/auditQueue.js', () => ({
    enqueueAuditJob: vi.fn(async () => 'job_new'),
    getAuditJob: (...args: unknown[]) => getAuditJobMock(...args),
}));

vi.mock('../infra/queues/fixQueue.js', () => ({
    enqueueFixJob: vi.fn(async () => 'fix_job'),
}));

vi.mock('../infra/queues/prQueue.js', () => ({
    enqueuePRJob: vi.fn(async () => 'pr_job'),
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: vi.fn(async (sql: string) => {
            if (/FROM v1_projects/i.test(sql)) {
                return { rows: [{ domain: 'https://example.com' }] };
            }
            return { rows: [] };
        }),
    }),
}));

vi.mock('../lib/urlSafety.js', () => ({
    normalizePublicHttpUrl: (url: string) => ({ ok: true, url }),
    isPrivateOrLocalHost: () => false,
}));

vi.mock('../config/runtime.js', () => ({
    IS_PRODUCTION: false,
}));

describe('v1 queue artifact ownership enforcement', async () => {
    const { default: router } = await import('../routes/v1Routes.js');

    function buildApp() {
        const app = express();
        app.use(express.json());
        app.use('/v1', router);
        return app;
    }

    beforeEach(() => {
        getAuditJobMock.mockReset();
        authState.userId = 'user_owner';
        authState.orgId = 'org_1';
    });

    it('rejects /v1/audit/:id when queue job belongs to another user', async () => {
        getAuditJobMock.mockResolvedValueOnce({
            id: 'job_1',
            state: 'running',
            stage: 'analyzing',
            progress: 55,
            payload: { userId: 'user_other' },
        });

        const app = buildApp();
        const res = await request(app).get('/v1/audit/job_1');

        expect(res.status).toBe(403);
        expect(String(res.body.error || '')).toMatch(/forbidden/i);
    });

    it('rejects /v1/audit/progress/:id when queue job belongs to another user', async () => {
        getAuditJobMock.mockResolvedValueOnce({
            id: 'job_2',
            state: 'running',
            stage: 'queued',
            progress: 5,
            payload: { userId: 'user_other' },
        });

        const app = buildApp();
        const res = await request(app).get('/v1/audit/progress/job_2');

        expect(res.status).toBe(403);
        expect(String(res.body.error || '')).toMatch(/forbidden/i);
    });
});
