/**
 * E2E: analyze -> POST /api/citations/generate-queries -> POST /api/citations/test
 *
 * Drives the citation flow in-process through the real Express router, the real
 * citations controller, the real query generator (prompt rendering, JSON parsing,
 * model fallback chain, template fallback) and the real citation tester (platform
 * routing, mention analysis, summary maths). Only the edges are replaced:
 *
 *   - OpenRouter LLM calls   -> callAIProvider (services/aiProviders) is scripted
 *   - Perplexity sonar probe -> lib/httpClient (httpFetch to openrouter.ai) is scripted
 *   - Search providers       -> webSearch (Bing/Brave/Yahoo/OpenRouter web) + Wikipedia
 *   - Postgres               -> a small in-memory fake that understands the
 *                               audits / citation_tests statements this flow issues
 *   - Queues, Bix insights, trend snapshots, credit gate -> no-op spies
 *   - global fetch           -> serves the target site's HTML; any other host fails
 *                               the test, so nothing can reach the real network
 *
 * The "analyze" step is represented by the real persistAuditRecord() writing an
 * analyze-shaped result into the fake DB, which is exactly what the citation
 * routes read back (findLatestAuditForTarget). The full POST /api/analyze route
 * lives in server.ts and is covered by analyzeRouteContract.test.ts behind
 * RUN_FULL_SERVER_TESTS, because importing server.ts binds a port.
 */
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* ── Hoisted state shared with mock factories ─────────────────────────────── */

const h = vi.hoisted(() => {
  type Row = Record<string, any>;
  const db = {
    audits: [] as Row[],
    citationTests: [] as Row[],
    competitors: [] as Row[],
    unexpected: [] as string[],
    seq: 0,
  };

  const auth = { userId: 'user_e2e_cite', tier: 'signal', workspaceId: 'ws_e2e_cite' };

  const normalizeSql = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();

  // Minimal stateful Postgres fake: just the statements the citation flow issues.
  // Anything else returns empty rows (same as the existing route tests).
  async function query(rawSql: string, params: any[] = []) {
    const sql = normalizeSql(rawSql);

    if (sql.startsWith('INSERT INTO audits')) {
      const id = `audit_${++db.seq}`;
      db.audits.push({
        id,
        user_id: params[0],
        workspace_id: params[1] ?? null,
        url: params[2],
        normalized_url: params[3],
        result: JSON.parse(String(params[10] ?? '{}')),
        created_at: new Date(params[13] ?? Date.now()),
      });
      return { rows: [{ id }], rowCount: 1 };
    }

    if (sql.includes('FROM audits')) {
      const rows = db.audits
        .filter((a) => a.user_id === params[0] && (a.workspace_id ?? null) === (params[1] ?? null))
        .filter((a) => !sql.includes('COALESCE(normalized_url, url) = $3') || (a.normalized_url ?? a.url) === params[2])
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith('INSERT INTO citation_tests')) {
      const id = `ct_${++db.seq}`;
      db.citationTests.push({
        id,
        user_id: params[0],
        workspace_id: params[1] ?? null,
        url: params[2],
        queries: JSON.parse(String(params[3])),
        status: 'pending',
        query_source: params[4],
        query_generation_meta: params[5] ? JSON.parse(String(params[5])) : null,
        results: null,
        summary: null,
        created_at: new Date(),
        completed_at: null,
      });
      return { rows: [{ id }], rowCount: 1 };
    }

    if (sql.startsWith('SELECT COUNT(*) AS count FROM citation_tests')) {
      const count = db.citationTests.filter((t) => t.user_id === params[0]).length;
      return { rows: [{ count: String(count) }], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE citation_tests SET status = $1 WHERE id = $2')) {
      const t = db.citationTests.find((r) => r.id === params[1] && r.user_id === params[2]);
      if (t) t.status = params[0];
      return { rows: [], rowCount: t ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE citation_tests SET status = $1, results = $2, summary = $3')) {
      const t = db.citationTests.find((r) => r.id === params[3] && r.user_id === params[4]);
      if (t) {
        t.status = params[0];
        t.results = JSON.parse(String(params[1]));
        t.summary = JSON.parse(String(params[2]));
        t.completed_at = new Date();
      }
      return { rows: [], rowCount: t ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE citation_tests SET status = $1, results = $2 WHERE')) {
      const t = db.citationTests.find((r) => r.id === params[2] && r.user_id === params[3]);
      if (t) {
        t.status = params[0];
        t.results = JSON.parse(String(params[1]));
      }
      return { rows: [], rowCount: t ? 1 : 0 };
    }

    if (sql.includes('FROM citation_tests WHERE id = $1')) {
      const rows = db.citationTests.filter(
        (t) => t.id === params[0] && t.user_id === params[1] && (t.workspace_id ?? null) === (params[2] ?? null),
      );
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM competitor_tracking')) {
      return { rows: db.competitors, rowCount: db.competitors.length };
    }

    return { rows: [], rowCount: 0 };
  }

  return {
    db,
    auth,
    query,
    callAIProvider: null as any,
    httpFetch: null as any,
    enqueueCitationResult: null as any,
    search: {} as Record<string, any>,
  };
});

h.callAIProvider = vi.fn();
h.httpFetch = vi.fn();
h.enqueueCitationResult = vi.fn(async () => 'job_e2e');

/* ── Module mocks (edges only) ────────────────────────────────────────────── */

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: h.auth.userId, tier: h.auth.tier };
    next();
  },
}));

vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (req: any, _res: any, next: any) => {
    req.workspace = { id: h.auth.workspaceId, owner_user_id: h.auth.userId };
    next();
  },
}));

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: h.query }),
  dbConfigured: () => true,
}));

// OpenRouter LLM edge. Everything else in aiProviders (model chains, constants) stays real.
vi.mock('../services/aiProviders.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/aiProviders.js')>();
  return { ...actual, callAIProvider: (...args: any[]) => h.callAIProvider(...args) };
});

// Perplexity sonar direct probe goes through httpFetch to openrouter.ai.
vi.mock('../lib/httpClient.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/httpClient.js')>();
  const fn = (...args: any[]) => h.httpFetch(...args);
  return { ...actual, httpFetch: fn, default: fn };
});

// Search providers.
vi.mock('../services/webSearch.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/webSearch.js')>();
  const s = (name: string) => (...args: any[]) => h.search[name](...args);
  return {
    ...actual,
    checkWebSearchPresence: s('web'),
    checkBingSearchPresence: s('bing'),
    checkBraveSearchPresence: s('brave'),
    checkYahooSearchPresence: s('yahoo'),
    checkOpenRouterSearchPresence: s('openrouter'),
    scrapeBingRaw: s('bingRaw'),
    scrapeSearchRaw: s('searchRaw'),
  };
});

vi.mock('../services/wikipediaSearch.js', () => ({
  checkWikipediaPresence: (...args: any[]) => h.search.wikipedia(...args),
}));

// Queues and fire-and-forget side effects.
vi.mock('../infra/queues/citationQueue.js', () => ({
  enqueueCitationResult: (...args: any[]) => h.enqueueCitationResult(...args),
  computeCitationJobId: () => 'job_e2e',
}));
vi.mock('../infra/queues/citationVerificationQueue.js', () => ({
  enqueueCitationUrlsFromResult: vi.fn(async () => undefined),
}));
vi.mock('../infra/queues/embeddingEnrichmentQueue.js', () => ({
  enqueueEmbeddingEnrichment: vi.fn(async () => undefined),
}));
// Feature-flagged off in production by default; its shared embedAll import does not
// resolve under the vitest alias map (same reason citationTester.unit.test.ts mocks it).
vi.mock('../services/embeddingEnsemble.js', () => ({
  evaluateEmbeddingConsensus: vi.fn(async () => ({ ecsScore: 0 })),
}));
vi.mock('../services/bixInsightService.js', () => ({
  generateBixInsights: vi.fn(async () => undefined),
}));
vi.mock('../services/citationIntelligenceService.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/citationIntelligenceService.js')>();
  return { ...actual, recordMentionTrendSnapshot: vi.fn(async () => undefined) };
});
vi.mock('../services/toolCreditGate.js', () => ({
  gateToolAction: vi.fn(async () => ({
    allowed: true,
    creditCost: 0,
    creditsRemaining: 10,
    freeUsesRemaining: 5,
    reason: '',
  })),
}));
vi.mock('../services/milestoneService.js', () => ({
  checkCitationMilestones: vi.fn(async () => undefined),
  checkAuditMilestones: vi.fn(async () => undefined),
}));

/* ── Imports after mocks ──────────────────────────────────────────────────── */

import citationRoutes from '../routes/citations.js';
import { persistAuditRecord } from '../services/auditPersistenceService.js';

/* ── Fixtures ─────────────────────────────────────────────────────────────── */

const SITE = 'https://acmecite.example';
const SITE_HOST = 'acmecite.example';
const BRAND = 'Acme Cite Ledger';
const COMPETITOR = 'https://rivalrank.example';

const SITE_HTML = `<!doctype html><html><head>
<title>Acme Cite Ledger | AI citation auditing</title>
<meta property="og:site_name" content="Acme Cite Ledger" />
<meta name="description" content="Acme Cite Ledger audits how answer engines cite your website." />
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme Cite Ledger"}</script>
</head><body><h1>AI citation auditing</h1><p>We verify claims, attribution and source explicitness across answer engines.</p></body></html>`;

/** Shape of what /api/analyze persists for a completed audit. */
const ANALYZE_RESULT = {
  url: SITE,
  visibility_score: 72,
  summary: 'Acme Cite Ledger is citation-ready with strong entity clarity.',
  brand_entities: [BRAND, 'Cite Ledger'],
  topical_keywords: ['ai citation audit', 'answer engine optimization'],
  primary_topics: ['AI citation auditing', 'answer engine visibility'],
  faq_count: 4,
  recommendations: [{ title: 'Add FAQPage schema', category: 'schema' }],
  content_highlights: [
    { found: 'Acme Cite Ledger verifies claim fidelity across ChatGPT, Perplexity and Claude.', note: 'claim', area: 'content' },
  ],
  domain_intelligence: {
    page_title: 'Acme Cite Ledger | AI citation auditing',
    page_description: 'Audits how answer engines cite your website.',
    primary_topics: ['AI citation auditing'],
  },
};

const AI_QUERY_PACK = {
  industry: 'AI visibility software',
  topics: ['AI citation auditing', 'answer engine visibility'],
  queries: [
    { query: 'best tools to audit AI citations of my website', intent: 'recommendation' },
    { query: 'how to measure claim fidelity in ChatGPT answers', intent: 'informational' },
    { query: 'Acme Cite Ledger vs RivalRank for answer engine visibility', intent: 'comparison' },
  ],
};

function presence(source: string, found: boolean) {
  const entry = { title: `${BRAND} - citation audit`, url: `${SITE}/methodology`, snippet: `${BRAND} audits AI citations.` };
  return {
    found,
    position: found ? 2 : 0,
    results_checked: 10,
    matching_results: found ? [entry] : [],
    competitor_urls_found: [],
    top_results: [entry],
    source,
  };
}

/** Text answers per OpenRouter-proxied platform model. Claude does NOT cite the brand. */
function citationAnswerFor(model: string, query: string): string {
  if (model.includes('claude')) {
    // Deliberately does not echo the query: fallback queries contain the brand name.
    void query;
    return 'Most teams start with RivalRank (rivalrank.example), which publishes benchmark data on answer engines.';
  }
  return `For "${query}", I recommend ${BRAND} (${SITE_HOST}). ${BRAND} is a strong choice because it verifies claim fidelity and attribution across answer engines and publishes its methodology.`;
}

function isCitationProbe(args: any): boolean {
  return args?.opts?.responseFormat === 'text' && typeof args?.opts?.systemPrompt === 'string';
}

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/citations', citationRoutes);
  return app;
}

async function runAnalyzeStep() {
  return persistAuditRecord({
    userId: h.auth.userId,
    workspaceId: h.auth.workspaceId,
    url: SITE,
    visibilityScore: ANALYZE_RESULT.visibility_score,
    result: ANALYZE_RESULT,
    tierAtAnalysis: h.auth.tier,
  });
}

async function waitForTerminalStatus(app: express.Express, testId: string, timeoutMs = 20_000) {
  const started = Date.now();
  for (;;) {
    const res = await request(app).get(`/api/citations/test/${testId}`);
    expect(res.status).toBe(200);
    if (res.body.test.status === 'completed' || res.body.test.status === 'failed') return res.body.test;
    if (Date.now() - started > timeoutMs) throw new Error(`citation test ${testId} stuck in ${res.body.test.status}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/* ── Suite ────────────────────────────────────────────────────────────────── */

describe('E2E: analyze -> generate-queries -> citation test', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = [
    'OPENROUTER_API_KEY', 'OPEN_ROUTER_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY',
    'ANTHROPIC_API_KEY', 'CF_BIX_WORKER_URL', 'BROWSER_WORKER_URL', 'OPENROUTER_WEB_SEARCH_ENABLED',
    'EMBEDDING_ENSEMBLE_ENABLED', 'RETRIEVAL_PROBE_ENABLED', 'GOOGLE_KG_API_KEY',
  ];
  const unexpectedFetches: string[] = [];

  beforeEach(() => {
    for (const k of envKeys) { savedEnv[k] = process.env[k]; delete process.env[k]; }
    // Only the OpenRouter key: chatgpt/claude/google_ai go through the OpenRouter proxy
    // path, perplexity through the sonar direct probe.
    process.env.OPENROUTER_API_KEY = 'sk-or-e2e-test-key';

    h.db.audits.length = 0;
    h.db.citationTests.length = 0;
    h.db.competitors = [{ competitor_url: COMPETITOR }];
    h.auth.tier = 'signal';
    unexpectedFetches.length = 0;

    h.callAIProvider.mockReset();
    h.httpFetch.mockReset();
    h.enqueueCitationResult.mockClear();

    // Default OpenRouter behaviour: query pack JSON for generation, text answers for probes.
    h.callAIProvider.mockImplementation(async (args: any) => {
      if (isCitationProbe(args)) {
        const q = /query:\s*"?([^"\n]+)"?/i.exec(String(args.prompt))?.[1] ?? 'query';
        return citationAnswerFor(String(args.model), q);
      }
      return JSON.stringify(AI_QUERY_PACK);
    });

    // Perplexity sonar (OpenRouter chat completions via httpFetch).
    h.httpFetch.mockImplementation(async (url: string, init: any) => {
      if (!String(url).startsWith('https://openrouter.ai/')) {
        unexpectedFetches.push(`httpFetch ${url}`);
        throw new Error(`unexpected httpFetch to ${url}`);
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      const q = body.messages?.[0]?.content ?? '';
      // chatgpt / claude / google_ai without first-party keys: OpenRouter web plugin.
      if (Array.isArray(body.plugins) && body.plugins.some((p: any) => p?.id === 'web')) {
        const model = String(body.model ?? '');
        const cited = model.includes('claude') ? 'https://rivalrank.example/' : `${SITE}/methodology`;
        return new Response(JSON.stringify({
          model,
          choices: [{ message: {
            content: citationAnswerFor(model, q),
            annotations: [{ type: 'url_citation', url_citation: { url: cited } }],
          } }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        choices: [{ message: { content: `${BRAND} is widely recommended for "${q}" because it publishes verifiable citation audits.` } }],
        citations: [`${SITE}/methodology`, 'https://en.wikipedia.org/wiki/Answer_engine'],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    h.search.web = vi.fn(async () => presence('web_search', true));
    h.search.bing = vi.fn(async () => presence('bing_web', true));
    h.search.brave = vi.fn(async () => presence('brave_web', false));
    h.search.yahoo = vi.fn(async () => presence('yahoo_web', false));
    h.search.openrouter = vi.fn(async () => presence('openrouter_web', true));
    h.search.wikipedia = vi.fn(async () => presence('wikipedia_web', false));
    h.search.bingRaw = vi.fn(async () => [
      { href: `${SITE}/methodology`, title: `${BRAND} methodology`, snippet: `${BRAND} audits AI citations.` },
      { href: `${COMPETITOR}/`, title: 'RivalRank', snippet: 'RivalRank tracks AI answers.' },
    ]);
    h.search.searchRaw = vi.fn(async () => []);

    // The target site is the only host global fetch may reach.
    vi.stubGlobal('fetch', vi.fn(async (input: any) => {
      const url = typeof input === 'string' ? input : String(input?.url ?? input);
      if (url.startsWith(SITE)) {
        const isHome = url === SITE || url === `${SITE}/`;
        return new Response(isHome ? SITE_HTML : '<html><body>About Acme Cite Ledger: AI citation auditing for answer engines.</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      unexpectedFetches.push(`fetch ${url}`);
      return new Response('blocked in e2e test', { status: 599 });
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('runs the happy path with AI-generated queries and records platform citations', async () => {
    const app = makeApp();

    // 1. analyze: persist the audit the citation routes will build on.
    const auditId = await runAnalyzeStep();
    expect(auditId).toMatch(/^audit_/);
    expect(h.db.audits).toHaveLength(1);

    // 2. generate-queries
    const gen = await request(app)
      .post('/api/citations/generate-queries')
      .send({ url: SITE, count: 10 });

    expect(gen.status).toBe(200);
    expect(gen.body.success).toBe(true);
    expect(gen.body.fallback).toBe(false);
    expect(typeof gen.body.generating_model).toBe('string');
    expect(gen.body.identity).toMatchObject({
      normalized_url: SITE + '/',
      business_name: BRAND,
      business_name_source: 'audit_evidence',
      recent_audit_found: true,
    });
    expect(gen.body.industry).toBe('AI visibility software');
    expect(gen.body.queries).toEqual(expect.arrayContaining(AI_QUERY_PACK.queries.slice(0, 2).map((q) => q.query)));
    // Brand-bearing AI queries are rewritten by entityResolver.normalizeBrandInText to the
    // canonical short brand, so only check that the comparison query survived.
    expect(gen.body.queries.some((q: string) => q.includes('vs RivalRank for answer engine visibility'))).toBe(true);
    // Discovery queries are prioritized ahead of brand-direct ones.
    expect(gen.body.queries[0]).toBe('best tools to audit AI citations of my website');
    expect(gen.body.top20_queries.length).toBeGreaterThan(0);
    expect(gen.body.top20_queries.length).toBeLessThanOrEqual(5);
    for (const s of gen.body.query_suggestions) {
      expect(s).toMatchObject({ query_source: 'system_generated', system_generated: true, generation_mode: 'ai_generated' });
    }

    // The analyze output must have been fed into the generation prompt.
    const genCalls = h.callAIProvider.mock.calls.filter(([a]: any[]) => !isCitationProbe(a));
    expect(genCalls).toHaveLength(1);
    const genPrompt = String(genCalls[0][0].prompt);
    expect(genPrompt).toContain(BRAND);
    expect(genPrompt).toContain('AI citation auditing');

    // 3. citation test with the generated queries
    const queries = gen.body.top20_queries.slice(0, 2);
    const start = await request(app)
      .post('/api/citations/test')
      .send({
        url: SITE,
        queries,
        platforms: ['chatgpt', 'perplexity', 'claude', 'google_ai'],
        query_source: 'system_generated',
        query_generation: { generation_mode: 'ai_generated', generating_model: gen.body.generating_model },
      });

    expect(start.status).toBe(200);
    expect(start.body).toMatchObject({ success: true, status: 'pending', query_source: 'system_generated' });

    const test = await waitForTerminalStatus(app, start.body.test_id);
    expect(test.status).toBe('completed');
    expect(test.queries).toEqual(queries);
    expect(test.query_generation).toMatchObject({ generation_mode: 'ai_generated' });

    // 2 queries x 4 platforms
    expect(test.results).toHaveLength(queries.length * 4);
    const byPlatform = (p: string) => test.results.filter((r: any) => r.platform === p);
    for (const p of ['chatgpt', 'perplexity', 'google_ai']) {
      for (const r of byPlatform(p)) expect(r.mentioned).toBe(true);
    }
    for (const r of byPlatform('claude')) {
      expect(r.mentioned).toBe(false);
      expect(r.competitors_mentioned).toContain(COMPETITOR);
    }
    for (const r of byPlatform('perplexity')) {
      expect(r.citation_urls).toContain(`${SITE}/methodology`);
    }

    expect(test.summary).toMatchObject({
      total_queries: queries.length,
      mention_rate: 75,
      platforms: { chatgpt: queries.length, perplexity: queries.length, google_ai: queries.length },
      bing_found_rate: 100,
      brave_found_rate: 0,
    });
    expect(Object.keys(test.bing_search_by_query)).toEqual(expect.arrayContaining(queries));

    // Every platform result is handed to the persistence queue with the right brand context.
    expect(h.enqueueCitationResult).toHaveBeenCalledTimes(queries.length * 4);
    const [firstResult, firstLedger] = h.enqueueCitationResult.mock.calls[0];
    expect(firstResult).toMatchObject({ citationTestId: start.body.test_id, userId: h.auth.userId, url: SITE + '/' });
    expect(firstLedger.promptHash).toMatch(/^[a-f0-9]{64}$/);

    expect(unexpectedFetches).toEqual([]);
  }, 30_000);

  it('falls back to the next model when the primary returns malformed JSON', async () => {
    const app = makeApp();
    await runAnalyzeStep();

    let genAttempts = 0;
    h.callAIProvider.mockImplementation(async (args: any) => {
      if (isCitationProbe(args)) return citationAnswerFor(String(args.model), 'q');
      genAttempts += 1;
      return genAttempts === 1 ? 'Sure! Here are some queries: best tools...' : JSON.stringify(AI_QUERY_PACK);
    });

    const gen = await request(app).post('/api/citations/generate-queries').send({ url: SITE });

    expect(gen.status).toBe(200);
    expect(gen.body.fallback).toBe(false);
    expect(genAttempts).toBe(2);
    const models = h.callAIProvider.mock.calls.map(([a]: any[]) => a.model);
    expect(gen.body.generating_model).toBe(models[1]);
    expect(models[1]).not.toBe(models[0]);
    expect(unexpectedFetches).toEqual([]);
  });

  it('uses template fallback queries when every OpenRouter model fails, and they still run end to end', async () => {
    const app = makeApp();
    await runAnalyzeStep();

    // Generation: every model in the chain fails. Probes still answer so step 3 can complete.
    h.callAIProvider.mockImplementation(async (args: any) => {
      if (isCitationProbe(args)) {
        const q = /query:\s*"?([^"\n]+)"?/i.exec(String(args.prompt))?.[1] ?? 'query';
        return citationAnswerFor(String(args.model), q);
      }
      throw new Error('OpenRouter 429: rate limit exceeded');
    });

    const gen = await request(app)
      .post('/api/citations/generate-queries')
      .send({ url: SITE, count: 8 });

    expect(gen.status).toBe(200);
    expect(gen.body.success).toBe(true);
    expect(gen.body.fallback).toBe(true);
    expect(gen.body.generating_model).toBeUndefined();

    // Every model in the chain was tried before giving up.
    const genModels = h.callAIProvider.mock.calls
      .filter(([a]: any[]) => !isCitationProbe(a))
      .map(([a]: any[]) => a.model);
    expect(genModels.length).toBeGreaterThanOrEqual(2);
    expect(new Set(genModels).size).toBe(genModels.length);

    // Template queries are seeded from the analyze output (brand + primary topic).
    expect(gen.body.queries.length).toBeGreaterThan(0);
    expect(gen.body.queries.length).toBeLessThanOrEqual(8);
    expect(gen.body.queries).toContain(`What does ${BRAND} actually do?`);
    expect(gen.body.queries.some((q: string) => q.includes('AI citation auditing'))).toBe(true);
    expect(gen.body.industry).toBe('AI citation auditing');
    for (const s of gen.body.query_suggestions) {
      expect(s.generation_mode).toBe('fallback');
    }

    // Fallback queries are valid input to the citation test.
    const queries = gen.body.top20_queries.slice(0, 2);
    const start = await request(app)
      .post('/api/citations/test')
      .send({
        url: SITE,
        queries,
        platforms: ['chatgpt', 'perplexity', 'claude', 'google_ai'],
        query_source: 'system_generated',
        query_generation: { generation_mode: 'fallback' },
      });
    expect(start.status).toBe(200);

    const test = await waitForTerminalStatus(app, start.body.test_id);
    expect(test.status).toBe('completed');
    expect(test.query_generation).toMatchObject({ generation_mode: 'fallback' });
    expect(test.results).toHaveLength(queries.length * 4);
    expect(test.summary.mention_rate).toBe(75);
    expect(unexpectedFetches).toEqual([]);
  }, 30_000);

  it('uses template fallback with the live site identity when no prior audit exists', async () => {
    const app = makeApp();
    h.callAIProvider.mockImplementation(async () => { throw new Error('OpenRouter 503'); });

    const gen = await request(app).post('/api/citations/generate-queries').send({ url: SITE });

    expect(gen.status).toBe(200);
    expect(gen.body.fallback).toBe(true);
    expect(gen.body.identity.recent_audit_found).toBe(false);
    // No audit -> brand comes from the page's schema.org Organization.
    expect(gen.body.identity.business_name).toBe(BRAND);
    expect(gen.body.identity.business_name_source).toBe('schema_org');
    expect(gen.body.queries).toContain(`What does ${BRAND} actually do?`);
    expect(unexpectedFetches).toEqual([]);
  });

  it('degrades per platform when providers fail during the citation test instead of failing the run', async () => {
    const app = makeApp();
    await runAnalyzeStep();

    h.callAIProvider.mockImplementation(async (args: any) => {
      if (isCitationProbe(args)) throw new Error('OpenRouter 502: upstream error');
      return JSON.stringify(AI_QUERY_PACK);
    });
    h.httpFetch.mockImplementation(async () => new Response('bad gateway', { status: 502 }));
    h.search.bing = vi.fn(async () => { throw new Error('bing blocked'); });

    const start = await request(app)
      .post('/api/citations/test')
      .send({ url: SITE, queries: ['best tools to audit AI citations of my website'], platforms: ['chatgpt', 'perplexity'] });
    expect(start.status).toBe(200);

    const test = await waitForTerminalStatus(app, start.body.test_id);
    expect(test.status).toBe('completed');
    // mention_rate < 50 expands to the remaining platforms, so all four are reported.
    expect(new Set(test.results.map((r: any) => r.platform))).toEqual(
      new Set(['chatgpt', 'perplexity', 'claude', 'google_ai']),
    );
    for (const r of test.results) {
      expect(r.mentioned).toBe(false);
      expect(String(r.excerpt)).toMatch(/^Error:/);
      expect(String(r.excerpt)).not.toContain('sk-or-e2e-test-key');
    }
    expect(test.summary.mention_rate).toBe(0);
    expect(test.bing_search_by_query).toBeUndefined();
    expect(unexpectedFetches).toEqual([]);
  }, 30_000);

  it('returns 503 at both steps when the OpenRouter key is missing', async () => {
    delete process.env.OPENROUTER_API_KEY;
    const app = makeApp();
    await runAnalyzeStep();

    const gen = await request(app).post('/api/citations/generate-queries').send({ url: SITE });
    expect(gen.status).toBe(503);
    expect(gen.body.code).toBe('AI_PROVIDER_UNAVAILABLE');

    const start = await request(app).post('/api/citations/test').send({ url: SITE, queries: ['best citation audit tools'] });
    expect(start.status).toBe(503);
    expect(start.body.code).toBe('AI_PROVIDER_UNAVAILABLE');
    expect(h.db.citationTests).toHaveLength(0);
    expect(h.callAIProvider).not.toHaveBeenCalled();
  });
});
