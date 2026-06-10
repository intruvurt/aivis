/**
 * deterministicCitationRateMeasurement.ts
 *
 * Deterministic, failure-proof citation rate measurement.
 *
 * Architecture:
 *  - 7-model probe chain covering AI search, general LLM, data/SEO, and authority
 *    roles. Includes gemini-2.5-pro, perplexity/sonar-pro, and cheap frontier
 *    models so the cost-to-signal ratio stays low.
 *  - Queries are DETERMINISTICALLY derived from a sha256 hash of the domain +
 *    content context so repeat runs use identical queries → trends are comparable.
 *  - Per-model circuit breakers (fail-count + reset-window) prevent one flaky
 *    provider from blocking the whole chain.
 *  - Minimum quorum: 2 of 7 models must respond to emit a valid measurement.
 *    Below quorum, the result is emitted with basis='insufficient_quorum'.
 *  - Citation detection is two-pass:
 *      (1) Heuristic string match (fast, free, always runs)
 *      (2) LLM analysis via gemini-2.5-flash-lite only when heuristic confidence
 *          is in the uncertain band [0.25, 0.75] — saves tokens on clear cases.
 */

import { createHash, randomUUID } from 'crypto';
import { callAIProvider } from './aiProviders.js';
import { renderPrompt } from './promptRegistry.js';

// ── 7-model probe chain ───────────────────────────────────────────────────────
// Role legend:
//   ai_search   — search-grounded models that simulate real AI answer engines
//   general_llm — instruction-following models sampled at low temperature
//   data_parse  — models with strong structured-output / entity-extraction
//   authority   — models trained on broad web corpora for SEO/authority signals

export const CITATION_PROBE_CHAIN = [
  { model: 'perplexity/sonar-pro',                      role: 'ai_search',   timeoutMs: 22_000, weight: 1.40 },
  { model: 'google/gemini-2.5-pro',                     role: 'ai_search',   timeoutMs: 30_000, weight: 1.30 },
  { model: 'google/gemini-2.5-flash-lite',              role: 'general_llm', timeoutMs: 14_000, weight: 1.00 },
  { model: 'anthropic/claude-haiku-4.5',                role: 'general_llm', timeoutMs: 14_000, weight: 1.00 },
  { model: 'openai/gpt-4o-mini',                        role: 'general_llm', timeoutMs: 14_000, weight: 1.00 },
  { model: 'mistralai/mistral-small-3.2-24b-instruct',  role: 'data_parse',  timeoutMs: 20_000, weight: 0.90 },
  { model: 'meta-llama/llama-3.3-70b-instruct:free',    role: 'authority',   timeoutMs: 25_000, weight: 0.80 },
] as const satisfies ReadonlyArray<ProbeSlot>;

// Model used only for the second-pass analysis step (not a probe model).
const ANALYSIS_MODEL = 'google/gemini-2.5-flash-lite';
const ANALYSIS_TIMEOUT_MS = 10_000;

// Quorum: minimum models that must respond for a non-degraded result.
const QUORUM_MIN = 2;

// Circuit breaker thresholds (per model, in-process memory).
const CB_FAIL_THRESHOLD = 3;   // consecutive failures before tripping
const CB_RESET_WINDOW_MS = 60_000; // 1 min cooldown after trip

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ProbeSlot {
  model: string;
  role: 'ai_search' | 'general_llm' | 'data_parse' | 'authority';
  timeoutMs: number;
  weight: number;
}

export interface CitationProbeContext {
  domain: string;
  brand: string;
  /** Inferred primary topic (e.g. "AI visibility", "e-commerce analytics") */
  primaryTopic?: string;
  /** Additional topic tokens extracted from page content */
  topics?: string[];
  /** Schema.org types present on the page */
  schemaTypes?: string[];
  /** Named entities extracted from page text */
  entityLabels?: string[];
  /** Meta description or short content summary */
  description?: string;
  /** Inferred use-case category (e.g. "B2B SaaS", "retail") */
  primaryCategory?: string;
}

export interface PerModelCitationResult {
  model: string;
  role: ProbeSlot['role'];
  weight: number;
  status: 'cited' | 'not_cited' | 'timeout' | 'circuit_open' | 'error';
  mentioned: boolean;
  cited: boolean;
  confidence: number;
  excerpt: string | null;
  rawResponseLength: number;
  detectionPass: 'heuristic' | 'llm_analysis' | 'none';
  latencyMs: number;
}

export interface QueryProbeResult {
  query: string;
  queryIntent: QueryIntent;
  modelResults: PerModelCitationResult[];
  /** Weighted citation rate for this query (0–1) */
  citationRate: number;
  mentionRate: number;
  quorumMet: boolean;
}

export interface CitationRateMeasurement {
  measurementId: string;
  domain: string;
  brand: string;
  /** Deterministic seed that produced this query set */
  contextHash: string;
  queries: QueryProbeResult[];
  /** Aggregate weighted citation rate across all queries and responding models (0–1) */
  citationRate: number;
  /** Aggregate weighted mention rate (0–1) */
  mentionRate: number;
  /**
   * measured   — quorum met on ≥50% of queries
   * partial    — quorum met on some queries
   * insufficient_quorum — fewer than QUORUM_MIN models responded on all queries
   */
  basis: 'measured' | 'partial' | 'insufficient_quorum';
  queriesTotal: number;
  queriesWithQuorum: number;
  modelsAttempted: number;
  modelsResponded: number;
  /** Per-model aggregate mention rate */
  perModelMentionRate: Record<string, number>;
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

// ── Circuit breaker (module-level, shared across calls) ───────────────────────

interface CircuitBreakerState {
  failCount: number;
  trippedAt: number | null;
}

const circuitBreakers = new Map<string, CircuitBreakerState>();

function cbState(model: string): CircuitBreakerState {
  if (!circuitBreakers.has(model)) {
    circuitBreakers.set(model, { failCount: 0, trippedAt: null });
  }
  return circuitBreakers.get(model)!;
}

function isCircuitOpen(model: string): boolean {
  const s = cbState(model);
  if (s.trippedAt === null) return false;
  if (Date.now() - s.trippedAt > CB_RESET_WINDOW_MS) {
    // Half-open: allow one attempt through
    s.trippedAt = null;
    s.failCount = 0;
    return false;
  }
  return true;
}

function recordCbSuccess(model: string): void {
  const s = cbState(model);
  s.failCount = 0;
  s.trippedAt = null;
}

function recordCbFailure(model: string): void {
  const s = cbState(model);
  s.failCount += 1;
  if (s.failCount >= CB_FAIL_THRESHOLD) {
    s.trippedAt = Date.now();
  }
}

// ── Deterministic query generation ───────────────────────────────────────────

type QueryIntent =
  | 'brand_direct'
  | 'brand_review'
  | 'brand_comparative'
  | 'topic_recommendation'
  | 'topic_buyer_intent'
  | 'authority_signal'
  | 'seo_visibility';

interface QueryTemplate {
  intent: QueryIntent;
  template: string;
  /** Required context tokens. Query is skipped if these are all empty. */
  requires?: Array<'topic' | 'category'>;
}

const QUERY_TEMPLATES: QueryTemplate[] = [
  // Brand direct — always available, calibration anchors
  { intent: 'brand_direct',       template: 'what is {brand}' },
  { intent: 'brand_direct',       template: 'how does {brand} work' },
  { intent: 'brand_direct',       template: '{brand} platform overview' },
  { intent: 'brand_direct',       template: 'explain {brand}' },
  { intent: 'brand_direct',       template: '{brand} features and capabilities' },
  // Brand review
  { intent: 'brand_review',       template: '{brand} review and analysis' },
  { intent: 'brand_review',       template: 'is {brand} reliable' },
  { intent: 'brand_review',       template: '{brand} pros and cons' },
  // Brand comparative
  { intent: 'brand_comparative',  template: '{brand} vs competitors' },
  { intent: 'brand_comparative',  template: 'alternatives to {brand}' },
  { intent: 'brand_comparative',  template: 'tools similar to {brand}' },
  // Topic-gated: recommendation queries
  { intent: 'topic_recommendation', template: 'best {topic} tools',           requires: ['topic'] },
  { intent: 'topic_recommendation', template: 'top {topic} platforms',        requires: ['topic'] },
  { intent: 'topic_recommendation', template: 'recommended {topic} software', requires: ['topic'] },
  { intent: 'topic_recommendation', template: '{topic} solutions for businesses', requires: ['topic'] },
  { intent: 'topic_recommendation', template: 'best tools for {topic}',       requires: ['topic'] },
  { intent: 'topic_recommendation', template: 'leading {topic} providers',    requires: ['topic'] },
  // Topic-gated: buyer intent
  { intent: 'topic_buyer_intent', template: 'how to choose {topic} software', requires: ['topic'] },
  { intent: 'topic_buyer_intent', template: '{topic} platform comparison',    requires: ['topic'] },
  { intent: 'topic_buyer_intent', template: '{category} {topic} tools',       requires: ['topic', 'category'] },
  { intent: 'topic_buyer_intent', template: 'enterprise {topic} solutions',   requires: ['topic'] },
  // Authority
  { intent: 'authority_signal',   template: 'expert {topic} resources',       requires: ['topic'] },
  { intent: 'authority_signal',   template: 'trusted {topic} data providers', requires: ['topic'] },
  { intent: 'authority_signal',   template: '{topic} authority and rankings',  requires: ['topic'] },
  // SEO / AI visibility
  { intent: 'seo_visibility',     template: '{topic} AI citation measurement', requires: ['topic'] },
  { intent: 'seo_visibility',     template: 'AI visibility tools for {topic}', requires: ['topic'] },
  { intent: 'seo_visibility',     template: 'which {topic} platforms do AI models recommend', requires: ['topic'] },
];

/**
 * LCG-based deterministic seeded shuffle (Fisher-Yates variant).
 * Same seed always produces the same permutation.
 */
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  // Knuth's multiplicative hash step — keeps the LCG from collapsing on small seeds
  let s = (seed ^ (seed >>> 16)) * 0x45d9f3b | 0;
  s = (s ^ (s >>> 16)) * 0x45d9f3b | 0;
  s = (s ^ (s >>> 16)) | 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = Math.imul(s, 1664525) + 1013904223 | 0;
    const j = (Math.abs(s) >>> 0) % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Build a stable context hash from the probe context.
 * Only uses fields that are stable per site (domain, primary topic, schema types).
 * Intentionally excludes volatile fields (descriptions, entity labels) so the
 * query set is stable across minor content changes.
 */
function buildContextHash(ctx: CitationProbeContext): string {
  const stable = [
    ctx.domain,
    ctx.brand.toLowerCase().trim(),
    (ctx.primaryTopic || '').toLowerCase().trim(),
    [...(ctx.schemaTypes || [])].sort().join(','),
  ].join('|');
  return createHash('sha256').update(stable).digest('hex').slice(0, 16);
}

function contextHashToSeed(hash: string): number {
  return parseInt(hash.slice(0, 8), 16);
}

function expandTemplate(tpl: string, ctx: CitationProbeContext): string {
  const topic = ctx.primaryTopic || ctx.topics?.[0] || '';
  const category = ctx.primaryCategory || '';
  return tpl
    .replace(/\{brand\}/g, ctx.brand)
    .replace(/\{topic\}/g, topic)
    .replace(/\{category\}/g, category)
    .trim();
}

/**
 * Build a deterministic, context-enriched query set.
 *
 * Algorithm:
 *  1. Filter templates to those whose required tokens are available.
 *  2. Seeded-shuffle the eligible pool.
 *  3. Take the first N, ensuring at least 2 brand_direct anchors are included.
 */
export function buildDeterministicQuerySet(
  ctx: CitationProbeContext,
  targetCount = 5,
): Array<{ query: string; intent: QueryIntent }> {
  const contextHash = buildContextHash(ctx);
  const seed = contextHashToSeed(contextHash);

  const hasTopic = Boolean(ctx.primaryTopic || ctx.topics?.[0]);
  const hasCategory = Boolean(ctx.primaryCategory);

  const eligible = QUERY_TEMPLATES.filter((t) => {
    if (!t.requires) return true;
    return t.requires.every((req) => {
      if (req === 'topic') return hasTopic;
      if (req === 'category') return hasCategory;
      return false;
    });
  });

  const shuffled = seededShuffle(eligible, seed);

  // Always lead with at least 2 brand_direct anchors (calibration)
  const anchors = shuffled.filter((t) => t.intent === 'brand_direct').slice(0, 2);
  const rest = shuffled.filter((t) => t.intent !== 'brand_direct').slice(0, targetCount - anchors.length);
  const selected = [...anchors, ...rest].slice(0, targetCount);

  return selected.map((t) => ({
    query: expandTemplate(t.template, ctx),
    intent: t.intent,
  }));
}

// ── Heuristic citation detection ──────────────────────────────────────────────

interface HeuristicResult {
  mentioned: boolean;
  confidence: number;
  excerpt: string | null;
}

function heuristicDetect(response: string, brand: string, domain: string): HeuristicResult {
  const lc = response.toLowerCase();
  const brandLc = brand.toLowerCase();
  const domainLc = domain.toLowerCase().replace(/^www\./, '');

  // Exact brand match
  const brandIdx = lc.indexOf(brandLc);
  // Domain match (without www/https)
  const domainMatch = lc.includes(domainLc);
  // TLD-stripped domain (e.g. "aivis" from "aivis.biz")
  const stripped = domainLc.split('.')[0];
  const strippedMatch = stripped.length > 3 && lc.includes(stripped);

  const mentioned = brandIdx !== -1 || domainMatch || strippedMatch;

  if (!mentioned) return { mentioned: false, confidence: 0.85, excerpt: null };

  // Confidence: higher when brand appears multiple times or near start
  const brandCount = (lc.match(new RegExp(brandLc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  const nearStart = brandIdx !== -1 && brandIdx < 300;
  const confidence = Math.min(0.95, 0.70 + brandCount * 0.05 + (nearStart ? 0.10 : 0));

  // Extract a short excerpt around the first mention
  const idx = brandIdx !== -1 ? brandIdx : lc.indexOf(stripped);
  const start = Math.max(0, idx - 80);
  const end = Math.min(response.length, idx + 160);
  const excerpt = response.slice(start, end).replace(/\s+/g, ' ').trim();

  return { mentioned: true, confidence, excerpt };
}

// ── LLM analysis pass (second-pass, uncertain band only) ─────────────────────

async function llmAnalysisPass(
  response: string,
  query: string,
  brand: string,
  domain: string,
  apiKey: string,
): Promise<{ mentioned: boolean; cited: boolean; confidence: number; excerpt: string | null }> {
  const prompt = renderPrompt('existence.probe_analysis', {
    query,
    queryType: 'direct',
    queryRationale: 'citation rate measurement',
    brandName: brand,
    url: domain,
    primaryEntity: brand,
    aiResponse: response.slice(0, 2000),
    model: ANALYSIS_MODEL,
  });

  let raw = '';
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ANALYSIS_TIMEOUT_MS);
    raw = await callAIProvider({
      provider: 'openrouter',
      model: ANALYSIS_MODEL,
      prompt: prompt.prompt,
      apiKey,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      opts: { max_tokens: 300, temperature: 0.1 },
    }) ?? '';
    clearTimeout(timer);
  } catch {
    // Analysis failed — fall back to heuristic with lower confidence
    const h = heuristicDetect(response, brand, domain);
    return { mentioned: h.mentioned, cited: false, confidence: h.confidence * 0.7, excerpt: h.excerpt };
  }

  try {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');
    const p = JSON.parse(cleaned);
    return {
      mentioned: Boolean(p.mentioned),
      cited: Boolean(p.cited),
      confidence: typeof p.confidence === 'number' ? Math.max(0, Math.min(1, p.confidence)) : 0.6,
      excerpt: typeof p.excerpt === 'string' ? p.excerpt.slice(0, 400) : null,
    };
  } catch {
    const h = heuristicDetect(response, brand, domain);
    return { mentioned: h.mentioned, cited: false, confidence: 0.55, excerpt: h.excerpt };
  }
}

// ── Per-model probe execution ─────────────────────────────────────────────────

async function probeOneModel(
  slot: ProbeSlot,
  query: string,
  brand: string,
  domain: string,
  apiKey: string,
): Promise<PerModelCitationResult> {
  const t0 = Date.now();
  const base: Omit<PerModelCitationResult, 'status' | 'mentioned' | 'cited' | 'confidence' | 'excerpt' | 'rawResponseLength' | 'detectionPass' | 'latencyMs'> = {
    model: slot.model,
    role: slot.role,
    weight: slot.weight,
  };

  if (isCircuitOpen(slot.model)) {
    return { ...base, status: 'circuit_open', mentioned: false, cited: false, confidence: 0, excerpt: null, rawResponseLength: 0, detectionPass: 'none', latencyMs: 0 };
  }

  let raw = '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), slot.timeoutMs);

    raw = await callAIProvider({
      provider: 'openrouter',
      model: slot.model,
      prompt: query,
      apiKey,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      opts: {
        max_tokens: 600,
        temperature: 0.2,
        systemPrompt: 'You are a helpful AI assistant. Answer the question directly and concisely, mentioning specific brands, products, or services where relevant.',
      },
    }) ?? '';

    clearTimeout(timer);
    recordCbSuccess(slot.model);
  } catch (err: any) {
    const isTimeout = String(err?.message || err).toLowerCase().includes('timeout') ||
      String(err?.message || err).toLowerCase().includes('aborted') ||
      String(err?.message || err).toLowerCase().includes('canceled');
    recordCbFailure(slot.model);
    return {
      ...base,
      status: isTimeout ? 'timeout' : 'error',
      mentioned: false,
      cited: false,
      confidence: 0,
      excerpt: null,
      rawResponseLength: 0,
      detectionPass: 'none',
      latencyMs: Date.now() - t0,
    };
  }

  if (!raw.trim()) {
    recordCbFailure(slot.model);
    return { ...base, status: 'error', mentioned: false, cited: false, confidence: 0, excerpt: null, rawResponseLength: 0, detectionPass: 'none', latencyMs: Date.now() - t0 };
  }

  // Pass 1: heuristic
  const h = heuristicDetect(raw, brand, domain);
  let mentioned = h.mentioned;
  let cited = false;
  let confidence = h.confidence;
  let excerpt = h.excerpt;
  let detectionPass: PerModelCitationResult['detectionPass'] = 'heuristic';

  // Pass 2: LLM analysis only when heuristic is uncertain
  const heuristicUncertain = confidence >= 0.25 && confidence <= 0.75;
  if (heuristicUncertain) {
    const analysis = await llmAnalysisPass(raw, query, brand, domain, apiKey);
    mentioned = analysis.mentioned;
    cited = analysis.cited;
    confidence = analysis.confidence;
    excerpt = analysis.excerpt ?? excerpt;
    detectionPass = 'llm_analysis';
  } else {
    cited = mentioned && h.confidence >= 0.85;
  }

  return {
    ...base,
    status: mentioned ? 'cited' : 'not_cited',
    mentioned,
    cited,
    confidence,
    excerpt,
    rawResponseLength: raw.length,
    detectionPass,
    latencyMs: Date.now() - t0,
  };
}

// ── Query-level orchestration ─────────────────────────────────────────────────

async function probeQueryAcrossChain(
  query: string,
  intent: QueryIntent,
  brand: string,
  domain: string,
  apiKey: string,
  concurrency = 4,
): Promise<QueryProbeResult> {
  // Run probe chain in batches to avoid OpenRouter rate-limit bursts
  const modelResults: PerModelCitationResult[] = [];
  const slots = [...CITATION_PROBE_CHAIN];

  for (let i = 0; i < slots.length; i += concurrency) {
    const batch = slots.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(
      batch.map((slot) => probeOneModel(slot, query, brand, domain, apiKey)),
    );
    for (const r of batchResults) {
      if (r.status === 'fulfilled') {
        modelResults.push(r.value);
      }
    }
  }

  const responding = modelResults.filter((r) => r.status === 'cited' || r.status === 'not_cited');
  const quorumMet = responding.length >= QUORUM_MIN;

  // Weighted citation and mention rates
  const totalWeight = responding.reduce((s, r) => s + r.weight, 0) || 1;
  const citationWeight = responding.filter((r) => r.cited).reduce((s, r) => s + r.weight, 0);
  const mentionWeight = responding.filter((r) => r.mentioned).reduce((s, r) => s + r.weight, 0);

  return {
    query,
    queryIntent: intent,
    modelResults,
    citationRate: quorumMet ? citationWeight / totalWeight : 0,
    mentionRate: quorumMet ? mentionWeight / totalWeight : 0,
    quorumMet,
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Run a full deterministic citation rate measurement for a domain.
 *
 * @param ctx        Domain context used for query generation
 * @param queryCount Number of queries to test (default 5; max 10)
 * @param apiKey     OpenRouter API key
 */
export async function measureCitationRate(
  ctx: CitationProbeContext,
  queryCount = 5,
  apiKey?: string,
): Promise<CitationRateMeasurement> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const measurementId = randomUUID();
  const contextHash = buildContextHash(ctx);
  const key = apiKey || process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';

  const count = Math.max(2, Math.min(10, queryCount));
  const querySet = buildDeterministicQuerySet(ctx, count);

  // Run all queries sequentially to avoid hammering rate limits on small deployments.
  // Parallelise within each query (across models) instead.
  const queryResults: QueryProbeResult[] = [];
  for (const { query, intent } of querySet) {
    const result = await probeQueryAcrossChain(query, intent, ctx.brand, ctx.domain, key);
    queryResults.push(result);
  }

  // Aggregate
  const queriesWithQuorum = queryResults.filter((q) => q.quorumMet).length;
  const respondingByModel = new Map<string, { mentioned: number; total: number }>();

  for (const qr of queryResults) {
    for (const mr of qr.modelResults) {
      if (mr.status !== 'cited' && mr.status !== 'not_cited') continue;
      const prev = respondingByModel.get(mr.model) || { mentioned: 0, total: 0 };
      respondingByModel.set(mr.model, {
        mentioned: prev.mentioned + (mr.mentioned ? 1 : 0),
        total: prev.total + 1,
      });
    }
  }

  const perModelMentionRate: Record<string, number> = {};
  for (const [model, counts] of respondingByModel) {
    perModelMentionRate[model] = counts.total > 0 ? counts.mentioned / counts.total : 0;
  }

  const quorumQueries = queryResults.filter((q) => q.quorumMet);
  const citationRate = quorumQueries.length > 0
    ? quorumQueries.reduce((s, q) => s + q.citationRate, 0) / quorumQueries.length
    : 0;
  const mentionRate = quorumQueries.length > 0
    ? quorumQueries.reduce((s, q) => s + q.mentionRate, 0) / quorumQueries.length
    : 0;

  const modelsAttempted = CITATION_PROBE_CHAIN.length;
  const modelsResponded = respondingByModel.size;

  const basis: CitationRateMeasurement['basis'] =
    queriesWithQuorum === 0 ? 'insufficient_quorum'
    : queriesWithQuorum >= Math.ceil(count * 0.5) ? 'measured'
    : 'partial';

  return {
    measurementId,
    domain: ctx.domain,
    brand: ctx.brand,
    contextHash,
    queries: queryResults,
    citationRate,
    mentionRate,
    basis,
    queriesTotal: queryResults.length,
    queriesWithQuorum,
    modelsAttempted,
    modelsResponded,
    perModelMentionRate,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Date.now() - t0,
  };
}

/**
 * Convenience: extract a CitationProbeContext from the scraped data object
 * that `scrapeWebsite()` returns. Safe on all optional fields.
 */
export function contextFromScrapedData(
  domain: string,
  sd: Record<string, unknown>,
): CitationProbeContext {
  const hostname = domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const brand = String((sd.brandName as string) || hostname.split('.')[0] || hostname);

  const topics: string[] = [];
  if (Array.isArray(sd.topics)) {
    for (const t of sd.topics) { if (typeof t === 'string') topics.push(t); }
  }

  const schemaTypes: string[] = [];
  if (Array.isArray(sd.schemaTypes)) {
    for (const t of sd.schemaTypes) { if (typeof t === 'string') schemaTypes.push(t); }
  }

  const entityLabels: string[] = [];
  if (Array.isArray(sd.entities)) {
    for (const e of sd.entities) {
      const label = typeof e === 'string' ? e : (e as any)?.label;
      if (typeof label === 'string') entityLabels.push(label);
    }
  }

  return {
    domain: hostname,
    brand,
    primaryTopic: topics[0],
    topics,
    schemaTypes,
    entityLabels,
    description: typeof sd.description === 'string' ? sd.description : undefined,
    primaryCategory: typeof sd.category === 'string' ? sd.category : undefined,
  };
}

/**
 * Circuit breaker status snapshot (for health endpoints / diagnostics).
 */
export function getCitationProbeChainHealth(): Array<{
  model: string;
  role: ProbeSlot['role'];
  circuitOpen: boolean;
  failCount: number;
}> {
  return CITATION_PROBE_CHAIN.map((slot) => {
    const s = cbState(slot.model);
    return {
      model: slot.model,
      role: slot.role,
      circuitOpen: isCircuitOpen(slot.model),
      failCount: s.failCount,
    };
  });
}
