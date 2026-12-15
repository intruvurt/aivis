import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const getPaidJobMock = vi.hoisted(() => vi.fn());
const recordPaymentMock = vi.hoisted(() => vi.fn(async () => 'payment_1'));
const createPaidJobMock = vi.hoisted(() => vi.fn(async () => '11111111-1111-4111-8111-111111111111'));
const isDailyLimitExceededMock = vi.hoisted(() => vi.fn(async () => false));

vi.mock('../middleware/x402Middleware.js', () => ({
    buildX402Middleware: () => (req: any, _res: any, next: any) => {
        req.x402 = {
            payment: {
                network: 'base-sepolia',
                asset: 'USDC',
                amount: 0.08,
                from: 'wallet_1',
                to: 'wallet_2',
                transactionHash: '0xabc123',
            },
        };
        next();
    },
}));

// x402 paid tools require a linked account; the API key resolves the payer.
vi.mock('../services/apiKeyService.js', () => ({
    validateApiKey: vi.fn(async (key: string) =>
        key === 'avis_test_key'
            ? { ok: true, userId: 'user_1', workspaceId: 'ws_1' }
            : { ok: false, reason: 'invalid' },
    ),
}));

vi.mock('../mcp/paymentConfig.js', () => ({
    X402_NETWORK: 'base-sepolia',
    AIVIS_WALLET: 'wallet_2',
}));

vi.mock('../services/paidJobsService.js', () => ({
    recordPayment: recordPaymentMock,
    createPaidJob: createPaidJobMock,
    getPaidJob: getPaidJobMock,
    isDailyLimitExceeded: isDailyLimitExceededMock,
}));

describe('mcp tools access token enforcement', async () => {
    const { default: mcpToolsRoutes } = await import('../routes/mcpTools.routes.js');

    function createApp() {
        const app = express();
        app.use(express.json());
        app.use('/api', mcpToolsRoutes);
        return app;
    }

    it('requires a valid access token to read paid job results', async () => {
        getPaidJobMock.mockReset();
        recordPaymentMock.mockClear();
        createPaidJobMock.mockClear();

        getPaidJobMock.mockResolvedValue({
            id: '11111111-1111-4111-8111-111111111111',
            status: 'complete',
            toolName: 'run_ai_visibility_audit',
            targetUrl: 'https://example.com',
            createdAt: new Date().toISOString(),
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            resultHash: 'hash_1',
            resultPayload: { ok: true },
            transactionHash: '0xabc123',
        });

        const app = createApp();

        const noAccountRes = await request(app)
            .post('/api/mcp/tools/run_audit')
            .send({ url: 'https://example.com' });
        expect(noAccountRes.status).toBe(401);
        expect(noAccountRes.body.error).toBe('account_required');
        expect(recordPaymentMock).not.toHaveBeenCalled();

        const createRes = await request(app)
            .post('/api/mcp/tools/run_audit')
            .set('Authorization', 'Bearer avis_test_key')
            .send({ url: 'https://example.com' });

        expect(createRes.status).toBe(202);
        expect(recordPaymentMock).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1' }));
        expect(createPaidJobMock).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'user_1', workspaceId: 'ws_1' }),
        );
        expect(createRes.body.job_id).toBe('11111111-1111-4111-8111-111111111111');
        expect(typeof createRes.body.access_token).toBe('string');
        expect(createRes.body.access_token.length).toBeGreaterThan(20);

        const missingTokenRes = await request(app)
            .get('/api/mcp/tools/get_audit_result/11111111-1111-4111-8111-111111111111');
        expect(missingTokenRes.status).toBe(403);
        expect(missingTokenRes.body.error).toBe('access_token_required');

        const badTokenRes = await request(app)
            .get('/api/mcp/tools/get_audit_result/11111111-1111-4111-8111-111111111111')
            .set('x-job-access-token', 'bad_token');
        expect(badTokenRes.status).toBe(403);
        expect(badTokenRes.body.error).toBe('access_token_invalid');

        const okRes = await request(app)
            .get('/api/mcp/tools/get_audit_result/11111111-1111-4111-8111-111111111111')
            .set('x-job-access-token', createRes.body.access_token);
        expect(okRes.status).toBe(200);
        expect(okRes.body.status).toBe('complete');
        expect(okRes.body.result).toEqual({ ok: true });
    });
});
