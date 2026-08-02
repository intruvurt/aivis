import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const runStageCommandMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('../services/pageCompiler/compilerService.js', () => ({
    runStageCommand: runStageCommandMock,
}));

describe('internal compiler routes authorization', async () => {
    const { default: router } = await import('../routes/internalCompilerRoutes.js');

    function buildApp() {
        const app = express();
        app.use(express.json());
        app.use('/internal', router);
        return app;
    }

    beforeEach(() => {
        runStageCommandMock.mockClear();
        delete process.env.INTERNAL_PIPELINE_KEY;
    });

    it('fails closed when INTERNAL_PIPELINE_KEY is not configured', async () => {
        const app = buildApp();

        const res = await request(app)
            .post('/internal/scan')
            .send({ jobId: 'job_1' });

        expect(res.status).toBe(401);
        expect(runStageCommandMock).not.toHaveBeenCalled();
    });

    it('rejects missing or invalid x-internal-key when configured', async () => {
        process.env.INTERNAL_PIPELINE_KEY = 'internal-key-1';
        const app = buildApp();

        const missingRes = await request(app)
            .post('/internal/scan')
            .send({ jobId: 'job_2' });

        expect(missingRes.status).toBe(401);

        const invalidRes = await request(app)
            .post('/internal/scan')
            .set('x-internal-key', 'wrong-key')
            .send({ jobId: 'job_3' });

        expect(invalidRes.status).toBe(401);
        expect(runStageCommandMock).not.toHaveBeenCalled();
    });

    it('allows requests with a valid x-internal-key', async () => {
        process.env.INTERNAL_PIPELINE_KEY = 'internal-key-2';
        const app = buildApp();

        const res = await request(app)
            .post('/internal/scan')
            .set('x-internal-key', 'internal-key-2')
            .send({ jobId: 'job_ok' });

        expect(res.status).toBe(200);
        expect(runStageCommandMock).toHaveBeenCalledWith('job_ok', 'scan');
    });
});
