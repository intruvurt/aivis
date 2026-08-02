import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const executePipelineMock = vi.hoisted(() => vi.fn(async () => ({
    run: { id: 'run_1' },
    scoring: {},
    classification: {},
    fixpacks: [],
})));
const scrapeWebsiteMock = vi.hoisted(() => vi.fn(async () => ({ html: '<html></html>' })));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: 'user_1', tier: 'alignment' };
        next();
    },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
    workspaceRequired: (req: any, _res: any, next: any) => {
        req.workspace = { id: '44444444-4444-4444-8444-444444444444', role: 'owner' };
        next();
    },
}));

vi.mock('../middleware/featureGate.js', () => ({
    enforceFeatureGate: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../lib/urlSafety.js', () => ({
    normalizePublicHttpUrl: (url: string) => ({ ok: true, url }),
}));

vi.mock('../services/scraper.js', () => ({
    scrapeWebsite: scrapeWebsiteMock,
}));

vi.mock('../services/pipelineOrchestrator.js', () => ({
    executePipeline: executePipelineMock,
    getPipelineRun: vi.fn(),
    listPipelineRuns: vi.fn(async () => ({ runs: [], total: 0 })),
}));

vi.mock('../services/rescanVerificationService.js', () => ({
    verifyRescan: vi.fn(),
}));

describe('pipeline route workspace isolation', async () => {
    const { default: pipelineRoutes } = await import('../routes/pipelineRoutes.js');

    function createApp() {
        const app = express();
        app.use(express.json());
        app.use('/api/pipeline', pipelineRoutes);
        return app;
    }

    it('ignores forged body workspace_id and uses resolved workspace context', async () => {
        executePipelineMock.mockClear();
        const app = createApp();

        const res = await request(app)
            .post('/api/pipeline/run')
            .send({
                url: 'https://example.com',
                mode: 'advisory',
                workspace_id: 'ws_forged',
            });

        expect(res.status).toBe(200);
        expect(scrapeWebsiteMock).toHaveBeenCalledWith('https://example.com');
        expect(executePipelineMock).toHaveBeenCalledWith(
            expect.objectContaining({
                workspaceId: '44444444-4444-4444-8444-444444444444',
                userId: 'user_1',
            }),
        );
    });
});
