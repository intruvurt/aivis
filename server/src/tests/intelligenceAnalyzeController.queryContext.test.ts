import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    persistAuditRecord: vi.fn(),
    scrapeWebsite: vi.fn(),
    runAnalysisEngines: vi.fn(),
    getPool: vi.fn(),
    getConnection: vi.fn(),
    resetPool: vi.fn(),
    isDatabaseAvailable: vi.fn(),
    createAuditEvidenceEntry: vi.fn(),
    extractEvidenceFromScrape: vi.fn(),
    attachGroundedAuditToResult: vi.fn(),
    normalizePublicHttpUrl: vi.fn((url: string) => ({ ok: true as const, url })),
    lookupDomainAgeYears: vi.fn(),
    arbitrate: vi.fn(),
    runCitationEvolutionEngine: vi.fn(),
    enforceCitationIntegrity: vi.fn(),
    computeGoogleAiOptimizationChecklist: vi.fn(),
    uiTierFromCanonical: vi.fn((tier: string) => tier),
    getTierLimits: vi.fn(),
    meetsMinimumTier: vi.fn(),
}));

vi.mock('../middleware/apiProtection.js', () => ({
    enforceApiProtection: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock('../services/scraper.js', () => ({
    scrapeWebsite: mocks.scrapeWebsite,
}));

vi.mock('../services/engines/engineComposer.js', () => ({
    runAnalysisEngines: mocks.runAnalysisEngines,
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: mocks.getPool,
    getConnection: mocks.getConnection,
    resetPool: mocks.resetPool,
    isDatabaseAvailable: mocks.isDatabaseAvailable,
}));

vi.mock('../services/auditPersistenceService.js', () => ({
    persistAuditRecord: mocks.persistAuditRecord,
}));

vi.mock('../services/citeLedgerService.js', () => ({
    createAuditEvidenceEntry: mocks.createAuditEvidenceEntry,
}));

vi.mock('../services/evidenceExtractor.js', () => ({
    extractEvidenceFromScrape: mocks.extractEvidenceFromScrape,
}));

vi.mock('../services/audit/grounding/index.js', () => ({
    attachGroundedAuditToResult: mocks.attachGroundedAuditToResult,
}));

vi.mock('../lib/urlSafety.js', () => ({
    normalizePublicHttpUrl: mocks.normalizePublicHttpUrl,
}));

vi.mock('../lib/utils/domainAge.js', () => ({
    lookupDomainAgeYears: mocks.lookupDomainAgeYears,
}));

vi.mock('../services/truthArbiterService.js', () => ({
    arbitrate: mocks.arbitrate,
}));

vi.mock('../services/citationEvolutionEngine.js', () => ({
    runCitationEvolutionEngine: mocks.runCitationEvolutionEngine,
    enforceCitationIntegrity: mocks.enforceCitationIntegrity,
}));

vi.mock('../services/googleAiOptimizationChecklist.js', () => ({
    computeGoogleAiOptimizationChecklist: mocks.computeGoogleAiOptimizationChecklist,
}));

vi.mock('@aivis/shared-types', () => ({
    uiTierFromCanonical: mocks.uiTierFromCanonical,
    getTierLimits: () => ({ scansPerMonth: 3 }),
    meetsMinimumTier: mocks.meetsMinimumTier,
}));

import { intelligenceAnalyzeHandler } from '../controllers/intelligenceAnalyzeController.js';

describe('intelligence analysis query context persistence', () => {
    beforeEach(() => {
        vi.clearAllMocks();

        mocks.isDatabaseAvailable.mockReturnValue(true);
        mocks.getPool.mockReturnValue({
            query: vi.fn().mockResolvedValue({ rows: [{ total_requests: 0 }], rowCount: 1 }),
        });
        mocks.scrapeWebsite.mockResolvedValue({
            url: 'https://example.com',
            data: {
                title: 'Query context test page',
                body: 'Evidence-backed audit content.',
                html: '<html><body><h1>Query context test page</h1></body></html>',
                canonical: 'https://example.com/query-context',
                wordCount: 4,
                images: 0,
                headings: { h1: ['Query context test page'], h2: [] },
                meta: { description: 'Query context test page' },
                structuredData: { jsonLdCount: 0 },
                javascriptDetection: {},
            },
        });
        mocks.lookupDomainAgeYears.mockResolvedValue(0);
        mocks.runAnalysisEngines.mockResolvedValue({
            overall_ai_visibility_score: 72,
        });
        mocks.extractEvidenceFromScrape.mockReturnValue([]);
        mocks.attachGroundedAuditToResult.mockReturnValue(undefined);
        mocks.getConnection.mockResolvedValue({ release: vi.fn() });
        mocks.createAuditEvidenceEntry.mockResolvedValue(undefined);
        mocks.arbitrate.mockReturnValue({
            validity: 'UNCITED',
            confidence_score: 50,
            is_ledger_approved: true,
        });
        mocks.meetsMinimumTier.mockReturnValue(false);
        mocks.computeGoogleAiOptimizationChecklist.mockReturnValue({ version: 'test' });
        mocks.persistAuditRecord.mockResolvedValue('audit-query-context-123');
    });

    it('passes normalized query context into durable audit persistence', async () => {
        const analysis = { overall_ai_visibility_score: 72 };
        mocks.runAnalysisEngines.mockResolvedValue(analysis);

        const req = {
            body: {
                url: ' https://example.com/query-context ',
            },
            user: {
                id: 'user-query-context',
                tier: 'observer',
            },
            queryContext: {
                query_slug: 'ai citation audit',
                query_intent: 'verify citation readiness',
                query_priority: 'high',
            },
        } as unknown as Request;

        const json = vi.fn();
        const res = {
            json,
        } as unknown as Response;

        await intelligenceAnalyzeHandler(req, res);

        expect(json).toHaveBeenCalledWith(expect.objectContaining({
            audit_id: 'audit-query-context-123',
        }));
        expect(mocks.persistAuditRecord).toHaveBeenCalledWith({
            userId: 'user-query-context',
            workspaceId: null,
            url: 'https://example.com/query-context',
            visibilityScore: 72,
            result: analysis,
            queryContext: {
                query_slug: 'ai citation audit',
                query_intent: 'verify citation readiness',
                query_priority: 'high',
            },
            tierAtAnalysis: 'observer',
        });
    });
});
