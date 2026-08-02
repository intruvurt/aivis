import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../infra/queues/frontierQueue.js', () => ({
    FrontierQueue: class {
        async enqueueBatch() {
            return { added: 0, skipped: 0 };
        }
    },
}));

function makeMockResponse(body: string, status = 200, headers: Record<string, string> = {}) {
    return {
        ok: status >= 200 && status < 300,
        status,
        text: async () => body,
        headers: {
            forEach: (cb: (value: string, key: string) => void) => {
                for (const [key, value] of Object.entries(headers)) cb(value, key);
            },
        },
    } as any;
}

describe('free tools ai-files job access token binding', async () => {
    const { default: router } = await import('../routes/freeToolsRoutes.js');

    function buildApp() {
        const app = express();
        app.use(express.json());
        app.use('/api/tools', router);
        return app;
    }

    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: unknown) => {
                const url = String(input);
                if (url.endsWith('/sitemap.xml')) {
                    return makeMockResponse('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>', 200, {
                        'content-type': 'application/xml',
                    });
                }
                if (url.startsWith('https://r.jina.ai/')) {
                    return makeMockResponse('Title: Example');
                }
                return makeMockResponse('<html><title>Example</title><meta name="description" content="desc"></html>', 200, {
                    'content-type': 'text/html',
                });
            }),
        );
    });

    it('rejects status retrieval without valid job access token', async () => {
        const app = buildApp();

        const createRes = await request(app)
            .post('/api/tools/ai-files-generator')
            .send({ url: 'https://example.com' });

        expect(createRes.status).toBe(200);
        expect(createRes.body.success).toBe(true);
        const jobId = String(createRes.body.jobId || '');
        const token = String(createRes.body.accessToken || '');
        expect(jobId.length).toBeGreaterThan(0);
        expect(token.length).toBeGreaterThan(0);

        const missingTokenRes = await request(app)
            .get('/api/tools/ai-files-generator')
            .query({ jobId });

        expect(missingTokenRes.status).toBe(403);
        expect(String(missingTokenRes.body.error || '')).toMatch(/access token required/i);

        const invalidTokenRes = await request(app)
            .get('/api/tools/ai-files-generator')
            .query({ jobId, accessToken: 'forged-token' });

        expect(invalidTokenRes.status).toBe(403);
        expect(String(invalidTokenRes.body.error || '')).toMatch(/invalid access token/i);

        const okRes = await request(app)
            .get('/api/tools/ai-files-generator')
            .set('x-job-access-token', token)
            .query({ jobId });

        expect(okRes.status).toBe(200);
        expect(okRes.body.success).toBe(true);
        expect(okRes.body.job).toBeTruthy();
    });
});
