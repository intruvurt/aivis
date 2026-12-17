import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/* ── Hoisted shared state ─────────────────────────────────────────────────── */

const authState = vi.hoisted(() => ({
  userId: 'user_cite_1',
  tier: 'signal' as string,
}));

const mockQuery = vi.fn();
const mockGenerateQueries = vi.fn();
const mockPrioritizeQueries = vi.fn();
const mockTestMultipleQueries = vi.fn();
const mockCalculateCitationSummary = vi.fn();
const mockComputeCitationRankScore = vi.fn();

/* ── Mocks ────────────────────────────────────────────────────────────────── */

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: authState.userId, tier: authState.tier };
    next();
  },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (req: any, _res: any, next: any) => {
    req.workspace = { id: 'ws_test_1', owner_user_id: authState.userId };
    next();
  },
}));

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: mockQuery }),
  dbConfigured: () => true,
}));

vi.mock('../services/queryGenerator.js', () => ({
  generateQueries: (...args: unknown[]) => mockGenerateQueries(...args),
  prioritizeQueries: (...args: unknown[]) => mockPrioritizeQueries(...args),
}));

vi.mock('../services/citationTester.js', () => ({
  testMultipleQueries: (...args: unknown[]) => mockTestMultipleQueries(...args),
  calculateCitationSummary: (...args: unknown[]) => mockCalculateCitationSummary(...args),
  buildCitationPrompt: vi.fn().mockReturnValue('test prompt'),
}));

vi.mock('../services/toolCreditGate.js', () => ({
  gateToolAction: vi.fn().mockResolvedValue({
    allowed: true,
    creditCost: 0,
    creditsRemaining: 10,
    freeUsesRemaining: 5,
    reason: '',
  }),
}));

vi.mock('../services/milestoneService.js', () => ({
  checkCitationMilestones: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/citationRankingEngine.js', () => ({
  runNicheRanking: vi.fn(),
  getNicheRankingById: vi.fn(),
  getLatestNicheRanking: vi.fn(),
  listNicheRankings: vi.fn(),
}));

vi.mock('../services/citationScheduler.js', () => ({
  createScheduledJob: vi.fn(),
  listScheduledJobs: vi.fn(),
  getScheduledJob: vi.fn(),
  toggleScheduledJob: vi.fn(),
  deleteScheduledJob: vi.fn(),
  updateScheduledJobInterval: vi.fn(),
}));

vi.mock('../services/citationIntelligenceService.js', () => ({
  getMentionTrendHistory: vi.fn(),
  aggregateCompetitorShare: vi.fn(),
  buildConsistencyMatrix: vi.fn(),
  detectAndStoreDropAlert: vi.fn(),
  checkAndStoreCoOccurrences: vi.fn(),
  getStoredCoOccurrences: vi.fn(),
  recordMentionTrendSnapshot: vi.fn(),
  computeMentionQuality: vi.fn(),
}));

vi.mock('../services/citationRankScoreService.js', () => ({
  computeCitationRankScore: (...args: unknown[]) => mockComputeCitationRankScore(...args),
  saveCitationRankSnapshot: vi.fn().mockResolvedValue(undefined),
  getLatestCitationRankSnapshot: vi.fn(),
  getCitationRankHistory: vi.fn(),
}));

vi.mock('../services/webSearch.js', () => ({
  scrapeBingRaw: vi.fn().mockResolvedValue([]),
}));

vi.mock('../services/platformDirectSearch.js', () => ({
  hasDirectApi: vi.fn().mockReturnValue(false),
  searchPlatformDirect: vi.fn().mockResolvedValue([]),
}));

vi.mock('../services/entityFingerprint.js', () => ({
  getFingerprint: vi.fn().mockResolvedValue(null),
  getBlocklist: vi.fn().mockResolvedValue([]),
  isEntityRelevant: vi.fn().mockReturnValue(true),
  recordAuditRun: vi.fn().mockResolvedValue(undefined),
  computeAnchorScore: vi.fn().mockReturnValue(0),
  matchesBlocklist: vi.fn().mockReturnValue({ blocked: false }),
}));

vi.mock('../services/googleKnowledgeGraph.js', () => ({
  resolveEntityFromKG: vi.fn().mockResolvedValue(null),
}));

/* ── Import routes AFTER mocks ────────────────────────────────────────────── */

import citationRoutes from '../routes/citations.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/citations', citationRoutes);
  return app;
}

/* ── Tests ─────────────────────────────────────────────────────────────────── */

describe('Citation Routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Stub fetch so background runCitationTestAsync (fetchPageBrandSignals) completes immediately
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, text: async () => '' }));
    authState.userId = 'user_cite_1';
    authState.tier = 'signal';
    // Default: mock environment with API key
    process.env.OPENROUTER_API_KEY = 'test-key-for-citations';
    // Default: all pool.query calls return empty rows
    mockQuery.mockResolvedValue({ rows: [] });
    // Default: background runCitationTestAsync should complete quickly without crashing
    mockTestMultipleQueries.mockResolvedValue([]);
    mockCalculateCitationSummary.mockReturnValue({ mention_rate: 100, total_queries: 0, mentioned_count: 0, avg_position: 0, platforms: {} });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('tier gating', () => {
    it('blocks observer from generate-queries with 403', async () => {
      authState.tier = 'observer';
      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/generate-queries')
        .send({ url: 'https://example.com' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('TIER_INSUFFICIENT');
    });

    it('allows alignment tier to generate-queries', async () => {
      authState.tier = 'alignment';
      mockGenerateQueries.mockResolvedValueOnce({
        queries: ['best CRM software 2025', 'how to choose a CRM'],
        industry: 'software',
        topics: ['CRM', 'software'],
      });
      mockPrioritizeQueries.mockReturnValueOnce([
        'best CRM software 2025',
        'how to choose a CRM',
      ]);

      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/generate-queries')
        .send({ url: 'https://example.com' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('allows signal tier to generate-queries', async () => {
      mockGenerateQueries.mockResolvedValueOnce({
        queries: ['best CRM software 2025', 'how to choose a CRM'],
        industry: 'software',
        topics: ['CRM', 'software'],
      });
      mockPrioritizeQueries.mockReturnValueOnce([
        'best CRM software 2025',
        'how to choose a CRM',
      ]);

      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/generate-queries')
        .send({ url: 'https://example.com' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.queries)).toBe(true);
    });

    it('blocks starter from generate-queries (citation testing starts at Alignment)', async () => {
      authState.tier = 'starter';
      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/generate-queries')
        .send({ url: 'https://example.com' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('TIER_INSUFFICIENT');
      expect(mockGenerateQueries).not.toHaveBeenCalled();
    });

    it('blocks starter from starting a citation test', async () => {
      authState.tier = 'starter';
      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/test')
        .send({ url: 'https://example.com', queries: ['best CRM software'] });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('TIER_INSUFFICIENT');
      const inserts = mockQuery.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO citation_tests'));
      expect(inserts).toHaveLength(0);
    });

    it('blocks starter from listing citation tests', async () => {
      authState.tier = 'starter';
      const app = makeApp();
      const res = await request(app).get('/api/citations/tests');

      expect(res.status).toBe(403);
    });

    it('blocks observer from citation tests', async () => {
      authState.tier = 'observer';
      const app = makeApp();
      const res = await request(app)
        .get('/api/citations/tests');

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('TIER_INSUFFICIENT');
    });
  });

  describe('POST /api/citations/generate-queries', () => {
    it('requires URL in body', async () => {
      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/generate-queries')
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('URL');
    });

    it('returns 503 when API key is missing', async () => {
      delete process.env.OPENROUTER_API_KEY;
      delete process.env.OPENROUTER_API_KEY;

      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/generate-queries')
        .send({ url: 'https://example.com' });

      expect(res.status).toBe(503);
      expect(res.body.code).toBe('AI_PROVIDER_UNAVAILABLE');
    });

    it('handles AI generation failure gracefully', async () => {
      mockGenerateQueries.mockRejectedValueOnce(new Error('OpenRouter rate limited'));

      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/generate-queries')
        .send({ url: 'https://example.com' });

      expect(res.status).toBe(502);
      expect(res.body.code).toBe('AI_PROVIDER_FAILURE');
    });
  });

  describe('POST /api/citations/test (startCitationTest)', () => {
    it('requires URL and queries', async () => {
      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/test')
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('URL and queries');
    });

    it('creates citation test successfully', async () => {
      // Use mockImplementation to route queries deterministically so the background
      // runCitationTestAsync calls don't consume once-values from subsequent tests.
      let usageCheckDone = false;
      let insertDone = false;
      mockQuery.mockImplementation((sql: string) => {
        if (!usageCheckDone && typeof sql === 'string' && sql.includes('COUNT(*)')) {
          usageCheckDone = true;
          return Promise.resolve({ rows: [{ count: '0' }] });
        }
        if (!insertDone && typeof sql === 'string' && sql.includes('INSERT INTO citation_tests')) {
          insertDone = true;
          return Promise.resolve({ rows: [{ id: 'ct_123' }] });
        }
        // Background: UPDATE running/completed, SELECT audits, SELECT competitors, etc.
        return Promise.resolve({ rows: [] });
      });

      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/test')
        .send({
          url: 'https://example.com',
          queries: ['best CRM software', 'how to choose CRM'],
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.test_id).toBe('ct_123');
      expect(res.body.status).toBe('pending');
    });

    function mockTrialUser(usedTotal: number, usedThisWeek: number) {
      const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      mockQuery.mockImplementation((sql: string) => {
        const q = String(sql);
        if (q.includes('FROM users WHERE id')) {
          return Promise.resolve({ rows: [{ role: 'user', trial_ends_at: trialEndsAt, trial_started_at: null, trial_converted: false }] });
        }
        if (q.includes('FILTER (WHERE created_at >=')) {
          return Promise.resolve({ rows: [{ total: String(usedTotal), week: String(usedThisWeek) }] });
        }
        if (q.includes('COUNT(*)')) return Promise.resolve({ rows: [{ count: '0' }] });
        if (q.includes('INSERT INTO citation_tests')) return Promise.resolve({ rows: [{ id: 'ct_trial' }] });
        return Promise.resolve({ rows: [] });
      });
    }

    it('lets an Alignment trial user run a test while under 2 per week and 4 total', async () => {
      authState.tier = 'alignment';
      mockTrialUser(1, 1);
      const res = await request(makeApp())
        .post('/api/citations/test')
        .send({ url: 'https://example.com', queries: ['best CRM software'] });

      expect(res.status).toBe(200);
      expect(res.body.test_id).toBe('ct_trial');
    });

    it('blocks the third citation test in a week during the Alignment trial', async () => {
      authState.tier = 'alignment';
      mockTrialUser(2, 2);
      const res = await request(makeApp())
        .post('/api/citations/test')
        .send({ url: 'https://example.com', queries: ['best CRM software'] });

      expect(res.status).toBe(402);
      expect(res.body.code).toBe('TRIAL_WEEKLY_CITATION_LIMIT');
      expect(res.body.weekly_limit).toBe(2);
      const inserts = mockQuery.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO citation_tests'));
      expect(inserts).toHaveLength(0);
    });

    it('blocks a fifth citation test during the Alignment trial', async () => {
      authState.tier = 'alignment';
      mockTrialUser(4, 0);
      const res = await request(makeApp())
        .post('/api/citations/test')
        .send({ url: 'https://example.com', queries: ['best CRM software'] });

      expect(res.status).toBe(402);
      expect(res.body.code).toBe('TRIAL_CITATION_LIMIT');
      expect(res.body.limit).toBe(4);
    });

    it('rejects invalid URL', async () => {
      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/test')
        .send({
          url: 'ftp://invalid-protocol.com',
          queries: ['test query'],
        });

      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/citations/tests (listCitationTests)', () => {
    it('returns test list with pagination', async () => {
      const fakeTests = [
        { id: 'ct_1', url: 'https://example.com', status: 'completed', summary: {}, created_at: '2025-01-01', completed_at: '2025-01-01' },
      ];
      mockQuery
        .mockResolvedValueOnce({ rows: fakeTests }) // list query
        .mockResolvedValueOnce({ rows: [{ total: '1' }] }); // count query

      const app = makeApp();
      const res = await request(app).get('/api/citations/tests');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.tests).toHaveLength(1);
      expect(res.body.total).toBe(1);
    });

    it('handles empty results', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ total: '0' }] });

      const app = makeApp();
      const res = await request(app).get('/api/citations/tests');

      expect(res.status).toBe(200);
      expect(res.body.tests).toHaveLength(0);
      expect(res.body.total).toBe(0);
    });
  });

  describe('GET /api/citations/test/:id', () => {
    it('returns test result', async () => {
      // Use mockImplementation to handle both background and foreground queries deterministically.
      // Background queries (UPDATE/SELECT from prior test's runCitationTestAsync) all get empty rows.
      // The foreground SELECT * FROM citation_tests query gets the test row.
      const testRow = {
        id: 'ct_1',
        url: 'https://example.com',
        status: 'completed',
        results: [],
        summary: { total_queries: 5, mention_rate: 0.4 },
        created_at: '2025-01-01',
        completed_at: '2025-01-01',
      };
      mockQuery.mockImplementation((sql: string) => {
        if (typeof sql === 'string' && sql.includes('FROM citation_tests')) {
          return Promise.resolve({ rows: [testRow] });
        }
        return Promise.resolve({ rows: [] });
      });

      const app = makeApp();
      const res = await request(app).get('/api/citations/test/ct_1');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('returns 404 for non-existent test', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const app = makeApp();
      const res = await request(app).get('/api/citations/test/nonexistent');

      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/citations/rank-score', () => {
    it('auto-generates top20 queries when queries are omitted', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{
          url: 'https://example.com',
          result: {
            brand_entities: ['Example Brand'],
            topical_keywords: ['citation engine'],
            primary_topics: ['AI visibility'],
            recommendations: [],
            faq_count: 3,
            domain_intelligence: { page_title: 'Example Brand - AI Visibility' },
          },
          created_at: '2026-01-01T00:00:00.000Z',
        }],
      });

      mockGenerateQueries.mockResolvedValueOnce({
        queries: ['example brand ai visibility', 'example brand citation engine'],
        industry: 'ai_visibility',
        topics: ['citations'],
        fallback: false,
      });
      mockPrioritizeQueries.mockReturnValueOnce([
        'example brand ai visibility',
        'example brand citation engine',
      ]);
      mockComputeCitationRankScore.mockResolvedValueOnce({
        score: 61,
        confidence: 0.82,
        tier: 'signal',
      });

      const app = makeApp();
      const res = await request(app)
        .post('/api/citations/rank-score')
        .send({ url: 'https://example.com' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.auto_generated_queries).toBe(true);
      expect(Array.isArray(res.body.top20_queries)).toBe(true);
      expect(res.body.top20_queries.length).toBeGreaterThan(0);
      expect(mockComputeCitationRankScore).toHaveBeenCalledTimes(1);
    });

    it('rejects more than 20 explicitly provided queries', async () => {
      const app = makeApp();
      const tooManyQueries = Array.from({ length: 21 }, (_, i) => `query ${i + 1}`);

      const res = await request(app)
        .post('/api/citations/rank-score')
        .send({
          brand: 'Example Brand',
          url: 'https://example.com',
          queries: tooManyQueries,
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Maximum 20 queries');
    });
  });
});
