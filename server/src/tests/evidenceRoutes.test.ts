import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
    entitlements: {
        workspaceId: 'ws-1',
        planKey: 'starter',
        status: 'active',
        billingInterval: 'monthly',
        auditLimit: 30,
        periodStart: '2026-08-01T00:00:00.000Z',
        periodEnd: '2026-09-01T00:00:00.000Z',
        usedAudits: 0,
        remainingAudits: 30,
        evidenceCreditLimit: 30,
        usedEvidenceCredits: 10,
        remainingEvidenceCredits: 20,
        purchasedEvidenceCreditsRemaining: 50,
        evidenceUsageBreakdown: { html_extraction: 0, image_ocr: 12, pdf_page: 30, video_minute: 4 },
        resetAt: '2026-09-01T00:00:00.000Z',
        features: {} as Record<string, boolean>,
        subscription: null,
    },
    usageRows: [
        { source_type: 'IMAGE_OCR', units: 12, credits: 12 },
        { source_type: 'PDF_PAGE', units: 30, credits: 60 },
        { source_type: 'VIDEO_MINUTE', units: 4, credits: 20 },
    ],
}));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: 'user-1', tier: 'starter' };
        next();
    },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
    workspaceRequired: (req: any, _res: any, next: any) => {
        req.workspace = { id: 'ws-1', role: 'owner' };
        next();
    },
}));

vi.mock('../services/entitlements.js', () => ({
    getWorkspaceEntitlements: vi.fn(async () => mockState.entitlements),
}));

vi.mock('../services/scanPackCredits.js', () => ({
    getAvailablePurchasedEvidenceCredits: vi.fn(async () => mockState.entitlements.purchasedEvidenceCreditsRemaining),
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: vi.fn(async (_sql: string, _params: unknown[]) => ({ rows: mockState.usageRows })),
    }),
}));

import evidenceRoutes from '../routes/evidenceRoutes.js';

function createApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/evidence', evidenceRoutes);
    return app;
}

describe('evidence routes', () => {
    beforeEach(() => {
        mockState.entitlements.planKey = 'starter';
        mockState.entitlements.remainingEvidenceCredits = 20;
        mockState.entitlements.purchasedEvidenceCreditsRemaining = 50;
    });

    it('estimates PDF extraction cost and available credits', async () => {
        const app = createApp();
        const res = await request(app).post('/api/evidence/estimate').send({ type: 'pdf', pages: 80 });

        expect(res.status).toBe(200);
        expect(res.body.estimatedCredits).toBe(160);
        expect(res.body.availableCredits).toBe(70);
        expect(res.body.canProcess).toBe(false);
    });

    it('estimates video extraction cost', async () => {
        const app = createApp();
        const res = await request(app).post('/api/evidence/estimate').send({ type: 'video', durationSeconds: 900 });

        expect(res.status).toBe(200);
        expect(res.body.estimatedCredits).toBe(75);
        expect(res.body.meter).toBe('video_minute');
    });

    it('blocks PDFs above tier cap in estimator output', async () => {
        const app = createApp();
        const res = await request(app).post('/api/evidence/estimate').send({ type: 'pdf', pages: 101 });

        expect(res.status).toBe(200);
        expect(res.body.canProcess).toBe(false);
        expect(String(res.body.blockedReason || '')).toMatch(/page cap/i);
    });

    it('returns customer-facing usage analytics', async () => {
        const app = createApp();
        const res = await request(app).get('/api/evidence/usage');

        expect(res.status).toBe(200);
        expect(res.body.thisMonth.imagesAnalyzed).toBe(12);
        expect(res.body.thisMonth.pdfPages).toBe(30);
        expect(res.body.thisMonth.videoMinutes).toBe(4);
        expect(res.body.thisMonth.creditsConsumed).toBe(92);
        expect(res.body.balances.included.remaining).toBe(20);
        expect(res.body.balances.purchased.remaining).toBe(50);
    });

    it('ignores forged workspace header and keeps resolved workspace scope', async () => {
        const app = createApp();
        const res = await request(app)
            .get('/api/evidence/usage')
            .set('x-workspace-id', 'ws-foreign');

        expect(res.status).toBe(200);
        expect(res.body.thisMonth.creditsConsumed).toBe(92);
    });
});
