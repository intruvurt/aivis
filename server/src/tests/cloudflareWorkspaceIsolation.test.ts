import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const ingestCloudflareMetricsMock = vi.hoisted(() => vi.fn(async () => ({ id: 'metric_1' })));
const getLatestCloudflareSignalMock = vi.hoisted(() => vi.fn(async () => ({ id: 'signal_1' })));
const listCloudflareSignalHistoryMock = vi.hoisted(() => vi.fn(async () => []));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: 'user_1', tier: 'alignment' };
        next();
    },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
    workspaceRequired: (req: any, _res: any, next: any) => {
        req.workspace = { id: '22222222-2222-4222-8222-222222222222' };
        req.workspaceId = '22222222-2222-4222-8222-222222222222';
        next();
    },
}));

vi.mock('../services/cloudflareMetricsService.js', () => ({
    ingestCloudflareMetrics: ingestCloudflareMetricsMock,
    getLatestCloudflareSignal: getLatestCloudflareSignalMock,
    listCloudflareSignalHistory: listCloudflareSignalHistoryMock,
    deriveAiTrustScore: vi.fn(() => ({ score: 0.8 })),
}));

vi.mock('../services/cloudflareBrandProtectionService.js', () => ({
    submitBrandProtectionUrls: vi.fn(async () => ({ submitted: 1 })),
}));

describe('cloudflare route workspace isolation', async () => {
    const { default: cloudflareRoutes } = await import('../routes/cloudflareRoutes.js');

    function createApp() {
        const app = express();
        app.use(express.json());
        app.use('/api/cloudflare', cloudflareRoutes);
        return app;
    }

    it('ignores forged workspace_id in body and uses resolved workspace context for ingest', async () => {
        ingestCloudflareMetricsMock.mockClear();
        const app = createApp();

        const res = await request(app)
            .post('/api/cloudflare/ingest')
            .send({ url: 'https://example.com', workspace_id: 'ws_forged' });

        expect(res.status).toBe(200);
        expect(ingestCloudflareMetricsMock).toHaveBeenCalledWith(
            expect.objectContaining({
                workspaceId: '22222222-2222-4222-8222-222222222222',
                userId: 'user_1',
            }),
        );
    });

    it('ignores forged workspace_id in query and uses resolved workspace context for reads', async () => {
        getLatestCloudflareSignalMock.mockClear();
        listCloudflareSignalHistoryMock.mockClear();
        const app = createApp();

        const signalRes = await request(app)
            .get('/api/cloudflare/signals')
            .query({ url: 'https://example.com', workspace_id: 'ws_forged' });

        const historyRes = await request(app)
            .get('/api/cloudflare/history')
            .query({ url: 'https://example.com', workspace_id: 'ws_forged', limit: '5' });

        expect(signalRes.status).toBe(200);
        expect(historyRes.status).toBe(200);
        expect(getLatestCloudflareSignalMock).toHaveBeenCalledWith(
            'https://example.com',
            '22222222-2222-4222-8222-222222222222',
        );
        expect(listCloudflareSignalHistoryMock).toHaveBeenCalledWith(
            'https://example.com',
            '22222222-2222-4222-8222-222222222222',
            5,
        );
    });
});
