import type { Request, Response } from 'express';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlerMock = vi.hoisted(() => vi.fn());

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock('../middleware/tieredRateLimiter.js', () => ({
    tieredRateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock('../middleware/x402Gate.js', () => ({
    x402Gate: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock('../middleware/agentMeteringGate.js', () => ({
    agentMeteringGate: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: vi.fn(),
}));

vi.mock('../controllers/intelligenceAnalyzeController.js', () => ({
    intelligenceAnalyzeHandler: handlerMock,
}));

import { queryScanRoutes } from '../routes/queryScanRoutes.js';

function makeApp() {
    const app = express();
    app.use(express.json());
    app.use('/api', queryScanRoutes);
    return app;
}

describe('POST /api/query-scan context normalization', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        handlerMock.mockImplementation(async (req: Request, res: Response) => {
            res.json({
                queryContext: req.queryContext,
                body: req.body,
            });
        });
    });

    it('normalizes query metadata before invoking the intelligence handler', async () => {
        const res = await request(makeApp())
            .post('/api/query-scan')
            .send({
                url: 'https://example.com/query-context',
                query_slug: '  ai citation audit  ',
                query_intent: '  verify citation readiness  ',
                priority: 'high',
            });

        expect(res.status).toBe(200);
        expect(handlerMock).toHaveBeenCalledOnce();
        expect(handlerMock.mock.calls[0]?.[0].queryContext).toEqual({
            query_slug: 'ai citation audit',
            query_intent: 'verify citation readiness',
            query_priority: 'high',
        });
        expect(handlerMock.mock.calls[0]?.[0].body).toEqual({
            url: 'https://example.com/query-context',
        });
    });

    it('defaults missing intent and priority to the normalized slug and normal priority', async () => {
        const res = await request(makeApp())
            .post('/api/query-scan')
            .send({
                url: 'https://example.com/query-context',
                query_slug: '  citation evidence audit  ',
            });

        expect(res.status).toBe(200);
        expect(handlerMock).toHaveBeenCalledOnce();
        expect(handlerMock.mock.calls[0]?.[0].queryContext).toEqual({
            query_slug: 'citation evidence audit',
            query_intent: 'citation evidence audit',
            query_priority: 'normal',
        });
    });
});
