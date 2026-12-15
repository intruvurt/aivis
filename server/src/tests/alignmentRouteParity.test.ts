import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPoolQuery = vi.fn();
const mockProjection = vi.fn();

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = {
            id: 'user_1',
            tier: String(req.headers['x-test-tier'] || 'observer'),
        };
        next();
    },
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => mockPoolQuery(...args),
    }),
}));

vi.mock('../services/citeLedgerService.js', () => ({
    getCiteLedgerForRun: vi.fn(),
    getCiteLedgerRunEntryCount: vi.fn(),
    getEvidenceLedgerProjectionForAudit: (...args: unknown[]) => mockProjection(...args),
    getPublicLedgerViewForAudit: vi.fn(),
    getEntityCiteLedgerSummary: vi.fn(),
    runCiteLedgerPipeline: vi.fn(),
}));

vi.mock('../controllers/mentions.controllers.js', () => ({
    runMentionScan: (_req: any, res: any) => res.json({ ok: true }),
    enqueueRssIngestionHandler: (_req: any, res: any) => res.json({ ok: true }),
    ingestUrlReplayHandler: (_req: any, res: any) => res.json({ ok: true }),
    getMentionHistoryHandler: (_req: any, res: any) => res.json({ ok: true }),
    getMentionTimelineHandler: (_req: any, res: any) => res.json({ ok: true }),
    getMentionKPIHandler: (_req: any, res: any) => res.json({ ok: true }),
    getMentionKPIHistoryHandler: (_req: any, res: any) => res.json({ ok: true }),
    computeMentionJuiceHandler: (_req: any, res: any) => res.json({ ok: true }),
    getMentionJuiceSnapshotHandler: (_req: any, res: any) => res.json({ ok: true }),
    getMentionJuiceHistoryHandler: (_req: any, res: any) => res.json({ ok: true }),
    getInfluenceSummaryHandler: (_req: any, res: any) => res.json({ ok: true }),
    getInfluenceEntityHandler: (_req: any, res: any) => res.json({ ok: true }),
}));

import mentionRoutes from '../routes/mentions.js';
import brandIntegrityRoutes from '../routes/brandIntegrityRoutes.js';
import aloeRoutes from '../routes/aloeRoutes.js';
import citeLedgerRoutes from '../routes/citeLedgerRoutes.js';

function makeApp(path: string, router: express.Router) {
    const app = express();
    app.use(express.json());
    app.use(path, router);
    return app;
}

describe('alignment route parity', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockProjection.mockResolvedValue({ claims: [] });
        mockPoolQuery.mockImplementation((sql: unknown) => {
            const text = String(sql || '');

            if (text.includes('FROM audits a')) {
                return Promise.resolve({ rows: [{ ok: 1 }] });
            }

            if (text.includes('FROM brand_integrity_configs')) {
                return Promise.resolve({ rows: [] });
            }

            if (text.includes('SELECT aloe_settings FROM user_settings')) {
                return Promise.resolve({ rows: [] });
            }

            return Promise.resolve({ rows: [] });
        });
    });

    it('denies mentions routes below alignment and allows alignment', async () => {
        const app = makeApp('/api/mentions', mentionRoutes);

        const denied = await request(app)
            .get('/api/mentions/timeline?brand=Acme')
            .set('x-test-tier', 'starter');
        const allowed = await request(app)
            .get('/api/mentions/timeline?brand=Acme')
            .set('x-test-tier', 'alignment');

        expect(denied.status).toBe(403);
        expect(denied.body.requiredTier).toBe('alignment');
        expect(allowed.status).toBe(200);
    });

    it('allows alignment access to brand integrity config', async () => {
        const app = makeApp('/api/brand-integrity', brandIntegrityRoutes);

        const denied = await request(app)
            .get('/api/brand-integrity/config')
            .set('x-test-tier', 'starter');
        const allowed = await request(app)
            .get('/api/brand-integrity/config')
            .set('x-test-tier', 'alignment');

        expect(denied.status).toBe(403);
        expect(allowed.status).toBe(200);
        expect(allowed.body.config?.monitoringEnabled).toBe(false);
    });

    it('keeps the ALOE home read surface open but denies gap/settings below alignment', async () => {
        const app = makeApp('/api/aloe', aloeRoutes);

        const dashboard = await request(app)
            .get('/api/aloe/dashboard')
            .set('x-test-tier', 'starter');
        const gaps = await request(app)
            .get('/api/aloe/gaps')
            .set('x-test-tier', 'starter');
        const pages = await request(app)
            .get('/api/aloe/pages')
            .set('x-test-tier', 'starter');
        const settings = await request(app)
            .get('/api/aloe/settings')
            .set('x-test-tier', 'starter');

        // /app/home renders the ALOE dashboard for every plan (PR #323).
        expect(dashboard.status).not.toBe(403);
        expect(pages.status).not.toBe(403);
        expect(gaps.status).toBe(403);
        expect(settings.status).toBe(403);
    });

    it('denies cite-ledger projection below alignment and allows alignment', async () => {
        const app = makeApp('/api/cite-ledger', citeLedgerRoutes);
        const auditId = '123e4567-e89b-12d3-a456-426614174000';

        const denied = await request(app)
            .get(`/api/cite-ledger/audit/${auditId}/projection`)
            .set('x-test-tier', 'starter');
        const allowed = await request(app)
            .get(`/api/cite-ledger/audit/${auditId}/projection`)
            .set('x-test-tier', 'alignment');

        expect(denied.status).toBe(403);
        expect(denied.body.requiredTier).toBe('alignment');
        expect(allowed.status).toBe(200);
        expect(mockProjection).toHaveBeenCalledWith(auditId);
    });
});