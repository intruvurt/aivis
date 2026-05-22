import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetCiteLedgerForRun = vi.fn();
const mockGetCiteLedgerRunEntryCount = vi.fn();
const mockPoolQuery = vi.fn();

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: 'user_1', tier: 'alignment' };
        next();
    },
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => mockPoolQuery(...args),
    }),
}));

vi.mock('../services/citeLedgerService.js', () => ({
    getCiteLedgerForRun: (...args: unknown[]) => mockGetCiteLedgerForRun(...args),
    getCiteLedgerRunEntryCount: (...args: unknown[]) => mockGetCiteLedgerRunEntryCount(...args),
    getEvidenceLedgerProjectionForAudit: vi.fn(),
    getPublicLedgerViewForAudit: vi.fn(),
    getEntityCiteLedgerSummary: vi.fn(),
    runCiteLedgerPipeline: vi.fn(),
}));

import citeLedgerRoutes from '../routes/citeLedgerRoutes.js';

function makeApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/cite-ledger', citeLedgerRoutes);
    return app;
}

describe('citeLedgerRoutes pagination contract', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPoolQuery.mockResolvedValue({ rows: [{ ok: 1 }] });
        mockGetCiteLedgerForRun.mockResolvedValue([{ id: 'entry_1' }]);
        mockGetCiteLedgerRunEntryCount.mockResolvedValue(3);
    });

    it('returns bounded pagination metadata for audit run ledger route', async () => {
        const auditId = '123e4567-e89b-12d3-a456-426614174000';
        const res = await request(makeApp()).get(`/api/cite-ledger/audit/${auditId}?limit=999&offset=-9`);

        expect(res.status).toBe(200);
        expect(mockGetCiteLedgerForRun).toHaveBeenCalledWith(auditId, {
            limit: 200,
            offset: 0,
        });
        expect(mockGetCiteLedgerRunEntryCount).toHaveBeenCalledWith(auditId);
        expect(res.body.limit).toBe(200);
        expect(res.body.offset).toBe(0);
        expect(res.body.total).toBe(3);
        expect(res.body.count).toBe(1);
        expect(res.body.hasMore).toBe(true);
    });

    it('returns hasMore false on final page', async () => {
        const auditId = '123e4567-e89b-12d3-a456-426614174000';
        mockGetCiteLedgerForRun.mockResolvedValue([{ id: 'entry_2' }]);
        mockGetCiteLedgerRunEntryCount.mockResolvedValue(3);

        const res = await request(makeApp()).get(`/api/cite-ledger/audit/${auditId}?limit=1&offset=2`);

        expect(res.status).toBe(200);
        expect(res.body.limit).toBe(1);
        expect(res.body.offset).toBe(2);
        expect(res.body.hasMore).toBe(false);
    });
});
