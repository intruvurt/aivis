import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const testState = vi.hoisted(() => ({
    userId: 'tenant-b-user',
    tier: 'alignment' as string,
    ownerId: 'tenant-a-user',
}));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = {
            id: testState.userId,
            tier: testState.tier,
            email: `${testState.userId}@example.com`,
        };
        next();
    },
}));

vi.mock('../middleware/auth.js', () => ({
    protect: (req: any, _res: any, next: any) => {
        req.user = {
            id: testState.userId,
            tier: testState.tier,
            email: `${testState.userId}@example.com`,
        };
        next();
    },
}));

vi.mock('../middleware/usageGate.js', () => ({
    usageGate: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/incrementUsage.js', () => ({
    incrementUsage: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/usageEnforcement.js', () => ({
    default: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../lib/urlSafety.js', () => ({
    normalizePublicHttpUrl: vi.fn().mockReturnValue({ ok: true, normalized: 'https://tenant-a.example' }),
}));

vi.mock('../utils/forensicPipeline.js', () => ({
    runForensicPipeline: vi.fn(),
}));

vi.mock('../utils/evidence.js', () => ({
    normalizeEvidenceArray: vi.fn((value: unknown) => value),
}));

vi.mock('../models/Audit.js', () => ({
    // The controller checks access via loadAccessibleAudit first, then loads the
    // record by id alone; the record always belongs to tenant A.
    findOne: vi.fn((query: { _id: string }) => ({
        populate: async () => (
            query._id === 'audit-a'
                ? {
                    _id: query._id,
                    userId: testState.ownerId,
                    websiteId: { url: 'https://tenant-a.example', domain: 'tenant-a.example' },
                    status: 'completed',
                }
                : null
        ),
    })),
}));

vi.mock('../models/Website.js', () => ({
    findOne: vi.fn(),
    create: vi.fn(),
}));

vi.mock('../models/User.js', () => ({
    findById: vi.fn(),
    updateUserById: vi.fn(),
}));

vi.mock('../services/citeLedgerService.js', () => ({
    getCiteLedgerForRun: vi.fn(),
    getCiteLedgerRunEntryCount: vi.fn(),
    getEvidenceLedgerProjectionForAudit: vi.fn().mockResolvedValue({ auditId: 'audit-a', score: 72 }),
    getPublicLedgerViewForAudit: vi.fn(),
    getEntityCiteLedgerSummary: vi.fn(),
    runCiteLedgerPipeline: vi.fn(),
}));

vi.mock('../services/entityService.js', () => ({
    userOwnsEntity: vi.fn(),
    getUserEntities: vi.fn(),
    getDriftHistory: vi.fn(),
    getLatestDriftScore: vi.fn(),
}));

vi.mock('../config/redis.js', () => ({
    default: {
        xrange: vi.fn().mockResolvedValue([]),
    },
}));

vi.mock('../services/postgresql.js', () => ({
    dbConfigured: true,
    getPool: () => ({
        query: vi.fn(async (sql: string, params: unknown[] = []) => {
            const [firstParam, secondParam] = params as [string | undefined, string | undefined];

            if (sql.includes('SELECT * FROM audits WHERE id = $1 AND user_id = $2 LIMIT 1')) {
                return {
                    rows: firstParam === 'audit-a' && secondParam === testState.ownerId
                        ? [{ id: 'audit-a', user_id: testState.ownerId, url: 'https://tenant-a.example' }]
                        : [],
                };
            }

            if (sql.includes('SELECT id FROM audits WHERE id = $1 AND user_id = $2 LIMIT 1')) {
                return {
                    rows: firstParam === 'audit-a' && secondParam === testState.ownerId
                        ? [{ id: 'audit-a' }]
                        : [],
                };
            }

            if (sql.includes('SELECT 1 FROM audits WHERE id = $1 AND user_id = $2 LIMIT 1')) {
                return {
                    rows: firstParam === 'audit-a' && secondParam === testState.ownerId
                        ? [{ id: 'audit-a' }]
                        : [],
                };
            }

            if (sql.includes('FROM audits a') && sql.includes('workspace_members')) {
                return {
                    rows: firstParam === 'audit-a' && (secondParam === testState.ownerId || secondParam === 'workspace-member-user')
                        ? [{ id: 'audit-a' }]
                        : [],
                };
            }

            if (sql.includes('FROM scan_events se')) {
                return { rows: [] };
            }

            return { rows: [] };
        }),
    }),
}));

import auditRoutes from '../routes/auditRoutes.js';
import graphRoutes from '../routes/graphRoutes.js';
import citeLedgerRoutes from '../routes/citeLedgerRoutes.js';
import exportRoutes from '../routes/exportRoutes.js';
import auditTraceRoutes from '../routes/auditTraceRoutes.js';

function createAuditApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/audits', auditRoutes);
    return app;
}

function createExportApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/export', exportRoutes);
    return app;
}

function createCiteLedgerApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/cite-ledger', citeLedgerRoutes);
    return app;
}

function createTraceApp() {
    const app = express();
    app.use(express.json());
    app.use('/api', auditTraceRoutes);
    return app;
}

function createGraphApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/graph', graphRoutes);
    return app;
}

describe('tenant boundary enforcement', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        testState.userId = testState.ownerId;
        testState.tier = 'alignment';
    });

    it('allows the owning tenant to fetch its audit', async () => {
        const res = await request(createAuditApp()).get('/api/audits/audit-a');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data).toMatchObject({ _id: 'audit-a', userId: testState.ownerId });
    });

    it('allows a workspace member to fetch an audit in the shared workspace', async () => {
        testState.userId = 'workspace-member-user';

        const res = await request(createAuditApp()).get('/api/audits/audit-a');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data).toMatchObject({ _id: 'audit-a', userId: testState.ownerId });
    });

    it('returns a non-leaking 404 for a missing audit', async () => {
        const res = await request(createAuditApp()).get('/api/audits/missing-audit');

        expect(res.status).toBe(404);
        expect(res.body.error).toBe('Audit not found');
        expect(res.body.data).toBeUndefined();
    });

    it('blocks another tenant from fetching the audit record', async () => {
        testState.userId = 'tenant-b-user';

        const res = await request(createAuditApp()).get('/api/audits/audit-a');

        expect([403, 404]).toContain(res.status);
        expect(String(res.body?.error ?? '')).toMatch(/not found|not authorized/i);
        expect(res.body?.data).toBeUndefined();
    });

    it('allows the owning tenant to export the audit HTML', async () => {
        const res = await request(createExportApp()).get('/api/export/html/audit-a');

        expect(res.status).toBe(200);
        expect(res.text).toContain('AI Visibility Report');
    });

    it('blocks another tenant from exporting the audit HTML', async () => {
        testState.userId = 'tenant-b-user';

        const res = await request(createExportApp()).get('/api/export/html/audit-a');

        expect(res.status).toBe(404);
        expect(res.text).toContain('Audit not found');
        expect(res.text).not.toContain('tenant-a.example');
    });

    it('allows the owning tenant to fetch cite-ledger projection', async () => {
        const res = await request(createCiteLedgerApp()).get('/api/cite-ledger/audit/audit-a/projection');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.projection).toMatchObject({ auditId: 'audit-a', score: 72 });
    });

    it('blocks another tenant from cite-ledger projection access', async () => {
        testState.userId = 'tenant-b-user';

        const res = await request(createCiteLedgerApp()).get('/api/cite-ledger/audit/audit-a/projection');

        expect(res.status).toBe(404);
        expect(res.body.error).toBe('Audit not found');
        expect(res.body.projection).toBeUndefined();
    });

    it('allows the owning tenant to read the audit trace', async () => {
        const res = await request(createTraceApp()).get('/api/audits/audit-a/trace');

        expect(res.status).toBe(200);
        expect(res.body.auditId).toBe('audit-a');
        expect(res.body.events).toEqual([]);
    });

    it('allows a workspace member to access audit provenance', async () => {
        testState.userId = 'workspace-member-user';

        const res = await request(createGraphApp()).get('/api/graph/audit/audit-a');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.auditId).toBe('audit-a');
    });

    it('blocks another tenant from reading the audit trace', async () => {
        testState.userId = 'tenant-b-user';

        const res = await request(createTraceApp()).get('/api/audits/audit-a/trace');

        expect(res.status).toBe(403);
        expect(res.body.error).toContain('Not authorized');
        expect(res.body.events).toBeUndefined();
    });
});