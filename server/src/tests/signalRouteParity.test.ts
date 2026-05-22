import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = {
            id: 'user_1',
            tier: String(req.headers['x-test-tier'] || 'observer'),
        };
        next();
    },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
    workspaceRequired: (req: any, _res: any, next: any) => {
        req.workspace = { id: 'workspace_1' };
        next();
    },
}));

vi.mock('../controllers/citations.controllers.js', () => ({
    authorityGranularCheck: (_req: any, res: any) => res.json({ ok: true }),
    getCitationIdentity: (_req: any, res: any) => res.json({ ok: true }),
    generateTestQueries: (_req: any, res: any) => res.json({ ok: true }),
    startCitationTest: (_req: any, res: any) => res.json({ ok: true }),
    getCitationTest: (_req: any, res: any) => res.json({ ok: true }),
    listCitationTests: (_req: any, res: any) => res.json({ ok: true }),
    exportCitationTestCsv: (_req: any, res: any) => res.json({ ok: true }),
    createQueryPack: (_req: any, res: any) => res.json({ ok: true }),
    listQueryPacks: (_req: any, res: any) => res.json({ ok: true }),
    getQueryPack: (_req: any, res: any) => res.json({ ok: true }),
    updateQueryPack: (_req: any, res: any) => res.json({ ok: true }),
    deleteQueryPack: (_req: any, res: any) => res.json({ ok: true }),
    executeQueryPack: (_req: any, res: any) => res.json({ ok: true }),
    getCitationEvidence: (_req: any, res: any) => res.json({ ok: true }),
    curateEvidence: (_req: any, res: any) => res.json({ ok: true }),
    getRevCiteSuggestions: (_req: any, res: any) => res.json({ ok: true }),
    listCitationPromptLedger: (_req: any, res: any) => res.json({ prompts: [] }),
    runNicheRankingHandler: (_req: any, res: any) => res.json({ ok: true }),
    getNicheRankingHandler: (_req: any, res: any) => res.json({ ok: true }),
    getLatestNicheRankingHandler: (_req: any, res: any) => res.json({ ok: true }),
    listNicheRankingsHandler: (_req: any, res: any) => res.json({ ok: true }),
    createScheduledJobHandler: (_req: any, res: any) => res.json({ ok: true }),
    listScheduledJobsHandler: (_req: any, res: any) => res.json({ ok: true }),
    getScheduledJobHandler: (_req: any, res: any) => res.json({ ok: true }),
    toggleScheduledJobHandler: (_req: any, res: any) => res.json({ ok: true }),
    deleteScheduledJobHandler: (_req: any, res: any) => res.json({ ok: true }),
    updateScheduledJobIntervalHandler: (_req: any, res: any) => res.json({ ok: true }),
    getMentionTrendHandler: (_req: any, res: any) => res.json({ ok: true }),
    getCitationIntelligenceOverviewHandler: (_req: any, res: any) => res.json({ ok: true }),
    getCompetitorShareHandler: (_req: any, res: any) => res.json({ ok: true }),
    getConsistencyMatrixHandler: (_req: any, res: any) => res.json({ ok: true }),
    exportConsistencyMatrixCsvHandler: (_req: any, res: any) => res.json({ ok: true }),
    getDropAlertsHandler: (_req: any, res: any) => res.json({ ok: true }),
    dismissDropAlertHandler: (_req: any, res: any) => res.json({ ok: true }),
    getCoOccurrencesHandler: (_req: any, res: any) => res.json({ ok: true }),
    runCoOccurrenceCheckHandler: (_req: any, res: any) => res.json({ ok: true }),
    runCitationRankScoreHandler: (_req: any, res: any) => res.json({ ok: true }),
    getCitationRankSnapshotHandler: (_req: any, res: any) => res.json({ ok: true }),
    getCitationRankHistoryHandler: (_req: any, res: any) => res.json({ ok: true }),
    runExistenceMap: (_req: any, res: any) => res.json({ ok: true }),
}));

vi.mock('../controllers/dataset.controllers.js', () => ({
    getVerticals: (_req: any, res: any) => res.json({ success: true, verticals: [] }),
    getSummary: (_req: any, res: any) => res.json({ success: true, summaries: [] }),
    listEntries: (_req: any, res: any) => res.json({ success: true, entries: [] }),
    ingest: (_req: any, res: any) => res.json({ success: true }),
    annotate: (_req: any, res: any) => res.json({ success: true }),
    synthesize: (_req: any, res: any) => res.json({ success: true, entries: [] }),
    audit: (_req: any, res: any) => res.json({ success: true }),
    auditBatch: (_req: any, res: any) => res.json({ success: true, results: [] }),
    review: (_req: any, res: any) => res.json({ success: true }),
    getProof: (_req: any, res: any) => res.json({ success: true, proof: {} }),
    removeEntry: (_req: any, res: any) => res.json({ success: true }),
    getHeatIndex: (_req: any, res: any) => res.json({ success: true, entries: [] }),
    streamHeatIndex: (_req: any, res: any) => res.status(200).end(),
    recordVisibilityObservationEndpoint: (_req: any, res: any) => res.json({ success: true }),
}));

import citationsRoutes from '../routes/citations.js';
import datasetRoutes from '../routes/datasetRoutes.js';

function makeApp(path: string, router: express.Router) {
    const app = express();
    app.use(express.json());
    app.use(path, router);
    return app;
}

describe('signal route parity', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('denies signal-only prompt ledger below signal and allows signal', async () => {
        const app = makeApp('/api/citations', citationsRoutes);

        const denied = await request(app)
            .get('/api/citations/prompt-ledger?url=https://example.com')
            .set('x-test-tier', 'alignment');
        const allowed = await request(app)
            .get('/api/citations/prompt-ledger?url=https://example.com')
            .set('x-test-tier', 'signal');

        expect(denied.status).toBe(403);
        expect(denied.body.requiredTier).toBe('signal');
        expect(allowed.status).toBe(200);
    });

    it('keeps query packs and scheduling locked to signal', async () => {
        const app = makeApp('/api/citations', citationsRoutes);

        const queryPackDenied = await request(app)
            .post('/api/citations/query-packs')
            .set('x-test-tier', 'alignment');
        const queryPackAllowed = await request(app)
            .post('/api/citations/query-packs')
            .set('x-test-tier', 'signal');
        const scheduleDenied = await request(app)
            .get('/api/citations/schedule')
            .set('x-test-tier', 'alignment');
        const scheduleAllowed = await request(app)
            .get('/api/citations/schedule')
            .set('x-test-tier', 'signal');

        expect(queryPackDenied.status).toBe(403);
        expect(queryPackAllowed.status).toBe(200);
        expect(scheduleDenied.status).toBe(403);
        expect(scheduleAllowed.status).toBe(200);
    });

    it('keeps signal-only citation intelligence add-ons locked to signal', async () => {
        const app = makeApp('/api/citations', citationsRoutes);

        const coOccurrencesDenied = await request(app)
            .get('/api/citations/co-occurrences?url=https://example.com')
            .set('x-test-tier', 'alignment');
        const coOccurrencesAllowed = await request(app)
            .get('/api/citations/co-occurrences?url=https://example.com')
            .set('x-test-tier', 'signal');
        const rankScoreDenied = await request(app)
            .get('/api/citations/rank-score/snapshot?url=https://example.com')
            .set('x-test-tier', 'alignment');
        const rankScoreAllowed = await request(app)
            .get('/api/citations/rank-score/snapshot?url=https://example.com')
            .set('x-test-tier', 'signal');

        expect(coOccurrencesDenied.status).toBe(403);
        expect(coOccurrencesAllowed.status).toBe(200);
        expect(rankScoreDenied.status).toBe(403);
        expect(rankScoreAllowed.status).toBe(200);
    });

    it('denies dataset pipeline routes below signal and allows signal', async () => {
        const app = makeApp('/api/dataset', datasetRoutes);

        const summaryDenied = await request(app)
            .get('/api/dataset/summary')
            .set('x-test-tier', 'alignment');
        const summaryAllowed = await request(app)
            .get('/api/dataset/summary')
            .set('x-test-tier', 'signal');
        const visibilityDenied = await request(app)
            .get('/api/dataset/visibility/heat')
            .set('x-test-tier', 'alignment');
        const visibilityAllowed = await request(app)
            .get('/api/dataset/visibility/heat')
            .set('x-test-tier', 'signal');

        expect(summaryDenied.status).toBe(403);
        expect(summaryDenied.body.requiredTier).toBe('signal');
        expect(summaryAllowed.status).toBe(200);
        expect(visibilityDenied.status).toBe(403);
        expect(visibilityAllowed.status).toBe(200);
    });

    it('keeps dataset metadata preview auth-only instead of signal-locked', async () => {
        const app = makeApp('/api/dataset', datasetRoutes);

        const alignment = await request(app)
            .get('/api/dataset/verticals')
            .set('x-test-tier', 'alignment');
        const signal = await request(app)
            .get('/api/dataset/verticals')
            .set('x-test-tier', 'signal');

        expect(alignment.status).toBe(200);
        expect(signal.status).toBe(200);
    });
});