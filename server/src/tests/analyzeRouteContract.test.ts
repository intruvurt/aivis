import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const providerScenario = vi.hoisted(() => ({
    mode: 'all-provider-fail' as 'all-provider-fail' | 'timeout',
}));

const callAiProviderMock = vi.hoisted(() => vi.fn(async () => {
    if (providerScenario.mode === 'timeout') {
        throw new Error('provider timed out after 30000ms');
    }
    throw new Error('rate limit exceeded');
}));

const scrapeWebsiteMock = vi.hoisted(() =>
    vi.fn(async (url: string) => ({
        url,
        data: {
            title: 'Example visibility page',
            body: 'This page explains AI visibility posture with structured evidence and citation readiness guidance. It includes implementation details, benchmarks, and operational trust signals for answer engines.',
            html: '<html><head><title>Example visibility page</title><meta name="description" content="Visibility benchmark and trust signals" /><script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Example Visibility"}</script></head><body><h1>AI Visibility Benchmark</h1><h2>Evidence and citations</h2><p>This benchmark shows measurable citation readiness outcomes.</p></body></html>',
            meta: {
                description: 'Visibility benchmark and trust signals',
                keywords: 'ai visibility,citations,trust',
                ogTitle: 'AI Visibility Benchmark',
                ogDescription: 'Evidence-backed visibility benchmark',
            },
            headings: {
                h1: ['AI Visibility Benchmark'],
                h2: ['Evidence and citations'],
                h3: [],
            },
            canonical: 'https://example.com/visibility',
            links: {
                internal: 3,
                external: 1,
            },
            images: 2,
            wordCount: 225,
        },
        bragInfo: {
            source: 'mock',
        },
    })),
);

const dbQueryMock = vi.hoisted(() => vi.fn(async () => ({ rows: [], rowCount: 0 })));

vi.mock('../middleware/apiProtection.js', () => ({
    enforceApiProtection: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = {
            id: 'test_user_contract',
            tier: 'observer',
        };
        next();
    },
    requireScoreFixTier: (_req: any, _res: any, next: any) => next(),
    requireRole: () => (_req: any, _res: any, next: any) => next(),
    credentialBruteForceGuard: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/usageGate.js', () => ({
    usageGate: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/incrementUsage.js', () => ({
    incrementUsage: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
    workspaceRequired: (req: any, _res: any, next: any) => {
        req.workspace = { id: 'ws_contract_1' };
        req.workspaceId = 'ws_contract_1';
        next();
    },
}));

vi.mock('../middleware/workspacePermission.js', () => ({
    requireWorkspacePermission: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../services/scraper.js', () => ({
    scrapeWebsite: scrapeWebsiteMock,
}));

vi.mock('../services/postgresql.js', () => ({
    closePool: vi.fn(),
    runMigrations: vi.fn(async () => undefined),
    getPool: () => ({
        query: dbQueryMock,
    }),
    healthCheck: vi.fn(async () => true),
    getDatabaseStatus: vi.fn(async () => ({
        connected: true,
        healthy: true,
        latencyMs: 1,
    })),
    executeTransaction: vi.fn(async (handler: any) =>
        handler({
            query: dbQueryMock,
        })),
    resetPool: vi.fn(),
    startDatabaseSelfHealLoop: vi.fn(),
    dbConfigured: true,
    databaseAvailable: true,
    validateDatabaseConnection: vi.fn(async () => true),
}));

vi.mock('../services/auditPersistenceService.js', () => ({
    persistAuditRecord: vi.fn(async () => null),
}));

vi.mock('../services/analysisPipelineLedger.js', () => ({
    createAnalysisLedgerContext: vi.fn((traceId: string) => ({
        traceId,
        started: vi.fn((payload: any) => ({ type: 'audit.started', payload })),
        crawlComplete: vi.fn((payload: any) => ({ type: 'crawl.complete', payload })),
        scoreComputed: vi.fn((payload: any) => ({ type: 'score.computed', payload })),
        completed: vi.fn((payload: any) => ({ type: 'audit.completed', payload })),
        snapshot: vi.fn(async () => undefined),
    })),
    fireLedgerEvent: vi.fn(() => undefined),
}));

vi.mock('../services/deterministicContractService.js', () => ({
    runProductionHardChecks: vi.fn(async () => ({
        ok: true,
        checks: {
            schema_integrity: { pass: true },
            migration_sanity: { pass: true },
            rls_guard: { pass: true },
            ingestion_liveness: { pass: true },
            cache_health: { pass: true },
        },
    })),
}));

vi.mock('../services/aiProviders.js', () => {
    const providers = [
        { provider: 'mock', model: 'mock-model-1', endpoint: 'https://mock.provider/v1' },
        { provider: 'mock', model: 'mock-model-2', endpoint: 'https://mock.provider/v1' },
    ];

    return {
        PROVIDERS: providers,
        FREE_PROVIDERS: providers,
        getObserverNonOpenRouterFallbacks: () => [],
        isOpenRouterPolicyBlockedError: () => false,
        SIGNAL_AI1: providers[0],
        SIGNAL_AI2: providers[0],
        SIGNAL_AI3: providers[1],
        SCOREFIX_AI1: providers[0],
        SCOREFIX_AI2: providers[0],
        SCOREFIX_AI3: providers[1],
        ALIGNMENT_PRIMARY: providers[0],
        callAIProvider: callAiProviderMock,
        isProviderInBackoff: () => false,
        clearProviderBackoff: vi.fn(),
        normalizeAiProvider: (p: unknown) => p,
        auditModelChain: providers,
    };
});

function assertAnalyzeContractShape(body: Record<string, unknown>): void {
    expect(typeof body.visibility_score).toBe('number');
    expect(Array.isArray(body.recommendations)).toBe(true);
    expect(typeof body.summary).toBe('string');
    expect(typeof body.analysis_integrity).toBe('object');
    expect(typeof body.pipeline_state).toBe('object');
    expect((body.pipeline_state as Record<string, unknown>).completed).toBe(true);

    const platformScores = body.ai_platform_scores as Record<string, unknown>;
    expect(typeof platformScores.chatgpt).toBe('number');
    expect(typeof platformScores.perplexity).toBe('number');
    expect(typeof platformScores.google_ai).toBe('number');
    expect(typeof platformScores.claude).toBe('number');
}

function pickDeterministicContractSubset(body: Record<string, unknown>) {
    return {
        visibility_score: body.visibility_score,
        summary: body.summary,
        key_takeaways: body.key_takeaways,
        recommendation_titles: Array.isArray(body.recommendations)
            ? body.recommendations.map((entry: any) => entry?.title)
            : [],
        pipeline_mode: body.pipeline_mode,
        analysis_integrity_mode: (body.analysis_integrity as Record<string, unknown>)?.mode,
    };
}

function formatConsoleCalls(calls: unknown[][]): string {
    return JSON.stringify(
        calls.map((call) =>
            call.map((entry) => {
                if (entry instanceof Error) {
                    return {
                        message: entry.message,
                        stack: entry.stack?.split('\n').slice(0, 3).join(' | '),
                    };
                }
                return entry;
            }),
        ),
    );
}

// This test imports the full server.ts, which binds a port and registers SIGTERM
// handlers that conflict with vitest worker teardown. Skip in unit/CI runs.
const RUN_FULL_SERVER_TESTS = process.env.RUN_FULL_SERVER_TESTS === 'true';

describe.skipIf(!RUN_FULL_SERVER_TESTS)('POST /api/analyze route-level fallback contract', () => {
    let app: any;

    beforeAll(async () => {
        process.env.NODE_ENV = 'test';
        process.env.OPENROUTER_API_KEY = 'test-open-router-key';
        process.env.ALLOW_DETERMINISTIC_AUDIT_FALLBACK = 'true';
        process.env.RUN_BACKGROUND_LOOPS = 'false';
        process.env.RUN_WORKERS = 'false';

        ({ default: app } = await import('../server.ts'));
    }, 120000);

    beforeEach(() => {
        callAiProviderMock.mockClear();
        scrapeWebsiteMock.mockClear();
        dbQueryMock.mockClear();
    });

    it('returns deterministic schema-valid output when all providers fail', async () => {
        providerScenario.mode = 'all-provider-fail';
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });

        const first = await request(app)
            .post('/api/analyze')
            .send({ url: 'https://example.com/provider-fail-contract-case?run=1' });

        const second = await request(app)
            .post('/api/analyze')
            .send({ url: 'https://example.com/provider-fail-contract-case?run=2' });

        if (first.status !== 200 || second.status !== 200) {
            const recentErrors = errorSpy.mock.calls.slice(-3);
            errorSpy.mockRestore();
            throw new Error(
                `unexpected status all-provider-fail first=${first.status} body=${JSON.stringify(first.body)} second=${second.status} body=${JSON.stringify(second.body)} errors=${formatConsoleCalls(recentErrors)}`,
            );
        }

        errorSpy.mockRestore();
        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        expect(callAiProviderMock).toHaveBeenCalled();

        assertAnalyzeContractShape(first.body);
        assertAnalyzeContractShape(second.body);

        expect(first.body).not.toHaveProperty('provider_failures');
        expect(second.body).not.toHaveProperty('provider_failures');

        expect(pickDeterministicContractSubset(first.body)).toEqual(
            pickDeterministicContractSubset(second.body),
        );
    }, 30000);

    it('returns deterministic schema-valid output when providers time out', async () => {
        providerScenario.mode = 'timeout';
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { });

        const first = await request(app)
            .post('/api/analyze')
            .send({ url: 'https://example.com/provider-timeout-contract-case?run=1' });

        const second = await request(app)
            .post('/api/analyze')
            .send({ url: 'https://example.com/provider-timeout-contract-case?run=2' });

        if (first.status !== 200 || second.status !== 200) {
            const recentErrors = errorSpy.mock.calls.slice(-3);
            errorSpy.mockRestore();
            throw new Error(
                `unexpected status timeout first=${first.status} body=${JSON.stringify(first.body)} second=${second.status} body=${JSON.stringify(second.body)} errors=${formatConsoleCalls(recentErrors)}`,
            );
        }

        errorSpy.mockRestore();
        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        expect(callAiProviderMock).toHaveBeenCalled();

        assertAnalyzeContractShape(first.body);
        assertAnalyzeContractShape(second.body);

        expect(first.body).not.toHaveProperty('provider_failures');
        expect(second.body).not.toHaveProperty('provider_failures');

        expect(pickDeterministicContractSubset(first.body)).toEqual(
            pickDeterministicContractSubset(second.body),
        );
    }, 30000);
});
