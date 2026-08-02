import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const buildTrackingQueryPlanMock = vi.hoisted(() => vi.fn(() => ({ queries: ['q1'] })));
const setConfigQueryMock = vi.hoisted(() => vi.fn(async () => ({ rows: [] })));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: 'user_1', tier: 'alignment' };
        next();
    },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
    workspaceRequired: (req: any, _res: any, next: any) => {
        req.workspace = { id: '11111111-1111-4111-8111-111111111111' };
        req.workspaceId = '11111111-1111-4111-8111-111111111111';
        next();
    },
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: setConfigQueryMock,
    }),
}));

vi.mock('../services/trackingService.js', () => ({
    TRACKING_MAX_QUERIES: 50,
    createTrackingProjectForUser: vi.fn(),
    buildTrackingQueryPlan: buildTrackingQueryPlanMock,
    assertProjectTenantAccess: vi.fn(),
    createRunForProject: vi.fn(),
    getRunForUser: vi.fn(),
    computeRunInsightsForUser: vi.fn(),
    getEntityClarityWithSERP: vi.fn(),
    getRunCompetitorsForUser: vi.fn(),
    getNERForRun: vi.fn(),
}));

vi.mock('../infra/queues/trackingQueue.js', () => ({
    enqueueTrackingRun: vi.fn(),
}));

vi.mock('../services/llmVisibilitySupervisor.js', () => ({
    recordWorkflowInvocation: vi.fn(),
}));

describe('tracking route workspace isolation', async () => {
    const { default: trackingRoutes } = await import('../routes/trackingRoutes.js');

    function createApp() {
        const app = express();
        app.use(express.json());
        app.use('/api/tracking', trackingRoutes);
        return app;
    }

    it('ignores forged x-workspace-id when injecting tenant context', async () => {
        setConfigQueryMock.mockClear();
        const app = createApp();

        const res = await request(app)
            .post('/api/tracking/query-plan')
            .set('x-workspace-id', 'ws_forged')
            .send({ domain: 'example.com', seedQueries: [] });

        expect(res.status).toBe(200);
        expect(buildTrackingQueryPlanMock).toHaveBeenCalled();
        expect(setConfigQueryMock).toHaveBeenCalledWith(
            "SELECT set_config('app.current_tenant', $1, true)",
            ['11111111-1111-4111-8111-111111111111'],
        );
    });
});
