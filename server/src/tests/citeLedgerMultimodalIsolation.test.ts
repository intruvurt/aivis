import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadAccessibleAuditMock = vi.hoisted(() => vi.fn());
const reserveEvidenceCreditsMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: 'user_1', tier: 'alignment' };
        next();
    },
}));

vi.mock('../services/auditAccess.js', () => ({
    loadAccessibleAudit: loadAccessibleAuditMock,
    userCanAccessAudit: vi.fn(async () => true),
}));

vi.mock('../services/citeLedgerService.js', () => ({
    getCiteLedgerForRun: vi.fn(async () => []),
    getCiteLedgerRunEntryCount: vi.fn(async () => 0),
    getEvidenceLedgerProjectionForAudit: vi.fn(async () => null),
    getPublicLedgerViewForAudit: vi.fn(async () => null),
    getEntityCiteLedgerSummary: vi.fn(async () => null),
    runCiteLedgerPipeline: vi.fn(async () => undefined),
}));

vi.mock('../services/entityService.js', () => ({
    userOwnsEntity: vi.fn(async () => true),
    getUserEntities: vi.fn(async () => []),
    getDriftHistory: vi.fn(async () => []),
    getLatestDriftScore: vi.fn(async () => null),
}));

vi.mock('../services/multimodalIngestionService.js', () => ({
    estimateEvidenceCreditsForUpload: vi.fn(async () => ({
        meter: 'image_ocr',
        units: 1,
        multiplier: 1,
        total: 1,
    })),
    ingestMultimodalEvidence: vi.fn(async () => ({
        evidenceSourceType: 'uploaded_file',
        queueJobId: 'job_1',
        evidenceEntryId: 'evidence_1',
        extractedTextLength: 120,
        mention: { checked: false },
        evidenceCredits: {
            meter: 'image_ocr',
            units: 1,
            multiplier: 1,
            total: 1,
        },
    })),
}));

vi.mock('../services/entitlements.js', () => ({
    reserveEvidenceCredits: reserveEvidenceCreditsMock,
    commitEvidenceCreditReservation: vi.fn(async () => ({
        commitEntry: { id: 'ledger_1' },
        entitlements: {
            usedAudits: 1,
            auditLimit: 100,
            remainingAudits: 99,
            usedEvidenceCredits: 2,
            evidenceCreditLimit: 100,
            remainingEvidenceCredits: 98,
            evidenceUsageBreakdown: {},
        },
    })),
    releaseEvidenceCreditReservation: vi.fn(async () => undefined),
    getDefaultWorkspaceIdForUser: vi.fn(async () => 'ws_default'),
}));

describe('cite-ledger multimodal workspace isolation', async () => {
    const { citeLedgerRoutes } = await import('../routes/citeLedgerRoutes.js');

    function createApp() {
        const app = express();
        app.use('/api/cite-ledger', citeLedgerRoutes);
        return app;
    }

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('uses workspace from access-verified audit record instead of header scope', async () => {
        loadAccessibleAuditMock.mockResolvedValueOnce({ id: 'audit_1', workspace_id: 'ws_owned' });

        const app = createApp();
        const res = await request(app)
            .post('/api/cite-ledger/multimodal/ingest')
            .set('x-workspace-id', 'ws_forged')
            .field('auditId', 'audit_1')
            .field('url', 'https://example.com')
            .field('kind', 'image')
            .attach('file', Buffer.from('fake-image-bytes'), { filename: 'proof.png', contentType: 'image/png' });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(reserveEvidenceCreditsMock).toHaveBeenCalledWith(
            expect.objectContaining({
                workspaceId: 'ws_owned',
                auditId: 'audit_1',
                userId: 'user_1',
            }),
        );
    });

    it('rejects multimodal ingestion when user cannot access target audit', async () => {
        loadAccessibleAuditMock.mockResolvedValueOnce(null);

        const app = createApp();
        const res = await request(app)
            .post('/api/cite-ledger/multimodal/ingest')
            .field('auditId', 'audit_forbidden')
            .field('url', 'https://example.com')
            .field('kind', 'image')
            .attach('file', Buffer.from('fake-image-bytes'), { filename: 'proof.png', contentType: 'image/png' });

        expect(res.status).toBe(403);
        expect(res.body.error).toMatch(/do not have access/i);
        expect(reserveEvidenceCreditsMock).not.toHaveBeenCalled();
    });
});
