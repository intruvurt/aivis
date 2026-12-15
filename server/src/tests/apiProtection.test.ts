import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import * as securityEventLogger from '../lib/securityEventLogger.js';
import { enforceApiProtection } from '../middleware/apiProtection.js';

function appWithProtection() {
    const app = express();
    app.use('/api', enforceApiProtection);
    app.get('/api/health', (_req, res) => res.status(200).json({ ok: true }));
    app.get('/api/private-surface', (_req, res) => res.status(200).json({ ok: true }));
    app.post('/api/private-surface', (_req, res) => res.status(200).json({ ok: true }));
    app.post('/api/tools/:tool', (_req, res) => res.status(200).json({ ok: true }));
    return app;
}

describe('apiProtection middleware', () => {
    it('allows allowlisted public route without auth', async () => {
        const app = appWithProtection();
        const res = await request(app).get('/api/health');
        expect(res.status).toBe(200);
    });

    it('allows non-allowlisted GET without auth (read-only)', async () => {
        const logAbuseSpy = vi.spyOn(securityEventLogger, 'logAbusePattern');
        const app = appWithProtection();
        const res = await request(app).get('/api/private-surface');
        expect(res.status).toBe(200);
        expect(logAbuseSpy).not.toHaveBeenCalled();
    });

    it('blocks non-allowlisted mutating route without auth', async () => {
        const app = appWithProtection();
        const res = await request(app).post('/api/private-surface').send({});
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('API_AUTH_REQUIRED');
    });

    it('allows non-allowlisted mutating route with auth signal', async () => {
        const app = appWithProtection();
        const res = await request(app)
            .post('/api/private-surface')
            .set('Authorization', 'Bearer test-token')
            .send({});
        expect(res.status).toBe(200);
    });

    it('allows anonymous POST to the free single-URL diagnostic tools', async () => {
        const app = appWithProtection();
        for (const tool of ['robots-checker', 'schema-validator', 'content-extractability', 'language-checker']) {
            const res = await request(app).post(`/api/tools/${tool}`).send({ url: 'https://example.com' });
            expect(res.status, tool).toBe(200);
        }
    });

    it('still blocks anonymous POST to other /api/tools routes', async () => {
        const app = appWithProtection();
        const res = await request(app).post('/api/tools/ai-files-generator').send({});
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('API_AUTH_REQUIRED');
    });
});
