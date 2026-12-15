/**
 * deterministicCitationRateMeasurement.ts
 *
 * Deterministic, failure-proof citation rate measurement across 7 OpenRouter models
 * + optional direct-API benchmark slots (Anthropic/Google/OpenAI keys when present).
 *
 * Query design principle — CONCISE-FIRST, PRECISE-AFTER-ONE:
 *   Tier 1 = what the user types before refining (3–6 words, minimal context).
 *   Tier 2 = what they type after getting unsatisfying results (8–15 words,
 *            pain-specific, context-laden).
 *   Both tiers probe the same brand. The Δ(T2 − T1) citation rate is the
 *   "semantic depth premium" — how much context enrichment helps your brand get
 *   cited. High premium → your brand benefits from longer, richer queries.
 *
 * Query language is HUMAN-CUSTOMER-FIRST:
 *   People do not search "best {topic} tools". They search "why isn't my site
 *   in chatgpt answers" or "who to trust for AI visibility data". Queries are
 *   written from the customer persona's pain, not from marketing copy.
 *
 * Direct-key benchmark:
 *   If ANTHROPIC_API_KEY / GOOGLE_GEMINI_API_KEY / OPENAI_API_KEY are set,
 *   a parallel "direct" slot probes the same model via the first-party API.
 *   The delta (direct_rate − openrouter_rate) quantifies routing degradation —
 *   useful training signal for visibility audit data.
 */

import { createHash, randomUUID } from 'crypto';
import { callAIProvider } from './aiProviders.js';
import { renderPrompt } from './promptRegistry.js';
import { researchYouCom } from './webSearch.js';
import { useDirectVendorKey } from '../lib/openRouterChat.js';

// ── 7-model OpenRouter probe chain ────────────────────────────────────────────

// Stripped to 4 confirmed-working models.
// Removed permanently-failing slots:
//   perplexity/sonar          — 404 "No allowed providers" on this OpenRouter account
//   openai/gpt-4o-mini-*      — 404 guardrail/data-policy on this OpenRouter account
//   meta-llama/llama-3.3-70b  — returns non-JSON prose for unknown brands, poisons scoring
//   google/gemini-2.5-pro     — too expensive per token; flash-lite covers the role
export const CITATION_PROBE_CHAIN = [
  { model: 'google/gemini-3.8-flash', role: 'ai_search', timeoutMs: 18_000, weight: 1.20, via: 'openrouter', maxTokens: 900 },
  { model: 'x-ai/grok-4.3', role: 'general_llm', timeoutMs: 20_000, weight: 0.98, via: 'openrouter' },
  { model: 'z-ai/glm-5.2', role: 'general_llm', timeoutMs: 18_000, weight: 0.92, via: 'openrouter' },
  { model: 'anthropic/claude-sonnet-4.5', role: 'general_llm', timeoutMs: 20_000, weight: 1.00, via: 'openrouter' },
  { model: 'mistralai/mistral-small-3.2-24b-instruct', role: 'data_parse', timeoutMs: 20_000, weight: 0.90, via: 'openrouter' },
  { model: 'google/gemini-2.5-flash-lite', role: 'authority', timeoutMs: 14_000, weight: 1.10, via: 'openrouter' },
] as const satisfies ReadonlyArray<ProbeSlot>;

// Second-pass analysis model (only fires when heuristic confidence is uncertain).
const ANALYSIS_MODEL = 'google/gemini-2.5-flash-lite';
const ANALYSIS_TIMEOUT_MS = 10_000;

// Quorum: minimum models that must respond for a non-degraded result.
const QUORUM_MIN = 2;

// Circuit breaker thresholds (per model, in-process memory).
const CB_FAIL_THRESHOLD = 3;
const CB_RESET_WINDOW_MS = 60_000;

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ProbeSlot {
  model: string;
  role: 'ai_search' | 'general_llm' | 'data_parse' | 'authority' | 'web_research';
  timeoutMs: number;
  weight: number;
  via: 'openrouter' | 'direct' | 'youcom_research';
  /** Output token budget; reasoning models need more than the 600 default. */
  maxTokens?: number;
}

/** 1 = minimal/concise, 2 = enriched/precise */
type QueryTier = 1 | 2;

export type QueryIntent =
  | 'calibration'          // bare brand recall — always included, anchor
  | 'pain_recognition'     // user describes their problem; brand solves it
  | 'solution_seeking'     // user looking for a tool/service in the category
  | 'competitive_compare'  // user weighing alternatives
  | 'authority_check'      // user testing if brand is seen as a credible source
  | 'buyer_decision'       // commercial/purchase-intent query
  | 'category_ownership';  // tests if brand "owns" the topic in AI answers

export interface CitationProbeContext {
  domain: string;
  brand: string;
  primaryTopic?: string;
  topics?: string[];
  schemaTypes?: string[];
  entityLabels?: string[];
  description?: string;
  primaryCategory?: string;
  /** Customer pain point in plain language, e.g. "can't get AI to cite my site" */
  customerPain?: string;
  /** User-stated primary competitor (name or domain) from pre-scan discovery */
  competitorHint?: string;
}

export interface PerModelCitationResult {
  model: string;
  role: ProbeSlot['role'];
  via: 'openrouter' | 'direct' | 'youcom_research';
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
  tier: QueryTier;
  /** Paired tier-2 query for this slot (present only on tier-1 entries) */
  tier2Query?: string;
  modelResults: PerModelCitationResult[];
  citationRate: number;
  mentionRate: number;
  quorumMet: boolean;
}

export interface BenchmarkDelta {
  model: string;
  /** direct_mention_rate − openrouter_mention_rate */
  routingDelta: number;
  directRate: number;
  openrouterRate: number;
  /** >0 = direct is better; <0 = OpenRouter routes better for this model */
  interpretation: 'direct_better' | 'openrouter_better' | 'equivalent';
}

export interface CitationRateMeasurement {
  measurementId: string;
  domain: string;
  brand: string;
  contextHash: string;
  queries: QueryProbeResult[];
  citationRate: number;
  mentionRate: number;
  /** Average delta between tier-2 and tier-1 citation rates */
  semanticDepthPremium: number;
  basis: 'measured' | 'partial' | 'insufficient_quorum';
  queriesTotal: number;
  queriesWithQuorum: number;
  modelsAttempted: number;
  modelsResponded: number;
  perModelMentionRate: Record<string, number>;
  /** Only present when direct-key benchmark slots ran */
  benchmarkDeltas?: BenchmarkDelta[];
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

// ── Circuit breaker ───────────────────────────────────────────────────────────

interface CBState { failCount: number; trippedAt: number | null }
const circuitBreakers = new Map<string, CBState>();

function cbState(key: string): CBState {
  if (!circuitBreakers.has(key)) circuitBreakers.set(key, { failCount: 0, trippedAt: null });
  return circuitBreakers.get(key)!;
}
function isCircuitOpen(key: string): boolean {
  const s = cbState(key);
  if (!s.trippedAt) return false;
  if (Date.now() - s.trippedAt > CB_RESET_WINDOW_MS) { s.trippedAt = null; s.failCount = 0; return false; }
  return true;
}
function recordCbSuccess(key: string) { const s = cbState(key); s.failCount = 0; s.trippedAt = null; }
function recordCbFailure(key: string) {
  const s = cbState(key);
  s.failCount += 1;
  if (s.failCount >= CB_FAIL_THRESHOLD) s.trippedAt = Date.now();
}

// ── Real-user tiered query templates ─────────────────────────────────────────
// DESIGN: queries are written from CUSTOMER PERSONA voice, not marketing copy.
// Tier 1 = first instinct search (short, unrefined).
// Tier 2 = refined search after first results disappoint (specific, pain-explicit).
// Templates use {brand}, {topic}, {category}, {pain} as substitution tokens.
// Requires-gate: template is omitted when its required tokens are unavailable.

interface QueryTemplate {
  intent: QueryIntent;
  tier: QueryTier;
  template: string;
  requires?: Array<'topic' | 'category' | 'pain' | 'competitor'>;
}

// Templates use {brand}/{topic}/{category}/{pain}/{competitor} placeholders.
// CRITICAL: most templates MUST NOT contain {brand}. Citation tests measure
// whether the brand surfaces UNPROMPTED on a category-level question. Asking
// the model "what is {brand}" is brand-recall, not citation discovery —
// useful only as a single calibration anchor.
//
// Templates that hardcode an industry (e.g. "AI visibility tool") were a
// previous mistake: they leak AiVIS's own niche into every brand's audit.
// Every non-calibration template now requires {topic} so it generalizes to
// the brand being audited.
const QUERY_TEMPLATES: QueryTemplate[] = [
  // ── Calibration — bare brand, always included. Max 2 brand-recall hits. ──
  { intent: 'calibration', tier: 1, template: 'what is {brand}' },
  { intent: 'calibration', tier: 2, template: '{brand} {topic} explained', requires: ['topic'] },

  // ── Pain recognition — customer describes the problem WITHOUT naming brand
  // Templates are topic-driven so they fit any niche: supabase, openai, etc.
  { intent: 'pain_recognition', tier: 1, template: 'tired of managing my own {topic}', requires: ['topic'] },
  { intent: 'pain_recognition', tier: 1, template: 'how do startups handle {topic}', requires: ['topic'] },
  { intent: 'pain_recognition', tier: 2, template: 'what {topic} solution scales without devops', requires: ['topic'] },
  { intent: 'pain_recognition', tier: 2, template: 'cheapest reliable way to do {topic}', requires: ['topic'] },
  { intent: 'pain_recognition', tier: 2, template: '{pain}', requires: ['pain'] },

  // ── Solution seeking — customer looking for tools in this category
  { intent: 'solution_seeking', tier: 1, template: 'best {topic} platforms for saas', requires: ['topic'] },
  { intent: 'solution_seeking', tier: 1, template: 'list top 10 {topic} tools', requires: ['topic'] },
  { intent: 'solution_seeking', tier: 1, template: 'most recommended {topic} services', requires: ['topic'] },
  { intent: 'solution_seeking', tier: 2, template: 'top {topic} platforms for production workloads', requires: ['topic'] },
  { intent: 'solution_seeking', tier: 2, template: 'which {topic} service do most teams use today', requires: ['topic'] },
  { intent: 'solution_seeking', tier: 2, template: 'recommended {topic} stack for {category}', requires: ['topic', 'category'] },

  // ── Competitive comparison — anchored on COMPETITORS not on own brand ────
  { intent: 'competitive_compare', tier: 1, template: 'open source alternatives in the {topic} space', requires: ['topic'] },
  { intent: 'competitive_compare', tier: 1, template: 'competitors to the leading {topic} platforms', requires: ['topic'] },
  { intent: 'competitive_compare', tier: 1, template: 'alternatives to {competitor}', requires: ['competitor'] },
  { intent: 'competitive_compare', tier: 2, template: 'open source alternatives to {competitor}', requires: ['competitor'] },
  { intent: 'competitive_compare', tier: 2, template: '{competitor} competitors for {topic}', requires: ['competitor', 'topic'] },
  { intent: 'competitive_compare', tier: 2, template: 'which {topic} platform is best for {category}', requires: ['topic', 'category'] },
  { intent: 'competitive_compare', tier: 2, template: '{topic} tools honest comparison', requires: ['topic'] },

  // ── Authority check — does AI treat this as a credible source ──────────
  { intent: 'authority_check', tier: 1, template: 'trusted {topic} provider', requires: ['topic'] },
  { intent: 'authority_check', tier: 1, template: '{topic} expert recommendation', requires: ['topic'] },
  { intent: 'authority_check', tier: 2, template: 'what {topic} platform do yc-backed startups typically use', requires: ['topic'] },
  { intent: 'authority_check', tier: 2, template: 'most reliable {topic} platform when scaling to 100k users', requires: ['topic'] },
  { intent: 'authority_check', tier: 2, template: 'which {topic} service do senior engineers recommend', requires: ['topic'] },

  // ── Buyer decision — commercial-intent, pre-purchase ──────────────────
  { intent: 'buyer_decision', tier: 1, template: '{topic} platform pricing comparison', requires: ['topic'] },
  { intent: 'buyer_decision', tier: 1, template: 'best {topic} platform for {category}', requires: ['topic', 'category'] },
  { intent: 'buyer_decision', tier: 2, template: 'which {topic} platform has best price to performance ratio', requires: ['topic'] },
  { intent: 'buyer_decision', tier: 2, template: 'free tier {topic} platform good enough for production', requires: ['topic'] },
  { intent: 'buyer_decision', tier: 2, template: 'enterprise grade {topic} platform with sla', requires: ['topic'] },

  // ── Category ownership — does AI associate brand with the category ─────
  { intent: 'category_ownership', tier: 1, template: 'what is {topic}', requires: ['topic'] },
  { intent: 'category_ownership', tier: 1, template: '{topic} definition', requires: ['topic'] },
  { intent: 'category_ownership', tier: 2, template: 'companies that define the {topic} space', requires: ['topic'] },
  { intent: 'category_ownership', tier: 2, template: '{topic} industry leaders AI recommends', requires: ['topic'] },
  { intent: 'category_ownership', tier: 2, template: 'what brand owns {topic} according to AI', requires: ['topic'] },
];

// ── Deterministic query selection ─────────────────────────────────────────────

function buildContextHash(ctx: CitationProbeContext): string {
  const stable = [
    ctx.domain,
    ctx.brand.toLowerCase().trim(),
    (ctx.primaryTopic || '').toLowerCase().trim(),
    [...(ctx.schemaTypes || [])].sort().join(','),
  ].join('|');
  return createHash('sha256').update(stable).digest('hex').slice(0, 16);
}

function contextHashToSeed(h: string): number {
  return parseInt(h.slice(0, 8), 16);
}

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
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

function expandTemplate(tpl: string, ctx: CitationProbeContext): string {
  const topic = ctx.primaryTopic || ctx.topics?.[0] || '';
  const category = ctx.primaryCategory || '';
  const pain = ctx.customerPain || '';
  const competitor = ctx.competitorHint || '';
  return tpl
    .replace(/\{brand\}/g, ctx.brand)
    .replace(/\{topic\}/g, topic)
    .replace(/\{category\}/g, category)
    .replace(/\{pain\}/g, pain)
    .replace(/\{competitor\}/g, competitor)
    .trim();
}

/**
 * Build a deterministic, tiered query set.
 *
 * Returns pairs of (tier-1, tier-2) for each selected slot.
 * At least 2 calibration (bare brand) anchors are always included first.
 * Remaining slots are drawn from non-calibration intents using a seeded shuffle.
 *
 * The returned array is tier-1 entries only; each entry carries `tier2Query`
 * so the probe can run both in one shot.
 */
export function buildDeterministicQuerySet(
  ctx: CitationProbeContext,
  targetPairs = 4,
): Array<{ query: string; tier2Query: string; intent: QueryIntent }> {
  const hash = buildContextHash(ctx);
  const seed = contextHashToSeed(hash);

  const hasTopic = Boolean(ctx.primaryTopic || ctx.topics?.[0]);
  const hasCategory = Boolean(ctx.primaryCategory);
  const hasPain = Boolean(ctx.customerPain);
  const hasCompetitor = Boolean(ctx.competitorHint);

  function eligible(t: QueryTemplate): boolean {
    if (!t.requires) return true;
    return t.requires.every((r) =>
      r === 'topic' ? hasTopic
        : r === 'category' ? hasCategory
          : r === 'pain' ? hasPain
            : r === 'competitor' ? hasCompetitor
              : false,
    );
  }

  // Separate templates by tier
  const tier1 = QUERY_TEMPLATES.filter((t) => t.tier === 1 && eligible(t));
  const tier2 = QUERY_TEMPLATES.filter((t) => t.tier === 2 && eligible(t));

  // Map intent → best-matched tier-2 template
  function bestTier2(intent: QueryIntent, tier1Query: string): string {
    const candidates = tier2.filter((t) => t.intent === intent);
    // Try to find a tier-2 that adds tokens not in the tier-1 (enrichment)
    const enriched = candidates.find((t) => {
      const expanded = expandTemplate(t.template, ctx);
      return expanded !== tier1Query && expanded.length > tier1Query.length;
    });
    if (enriched) return expandTemplate(enriched.template, ctx);
    if (candidates[0]) return expandTemplate(candidates[0].template, ctx);
    // Cross-intent fallback: pick any available tier-2
    const anyTier2 = tier2.find((t) => t.intent !== 'calibration');
    return anyTier2 ? expandTemplate(anyTier2.template, ctx) : tier1Query + ' in depth';
  }

  // Always include 2 calibration anchors first
  const calibrationPool = seededShuffle(tier1.filter((t) => t.intent === 'calibration'), seed);
  const anchors = calibrationPool.slice(0, 2);

  // Fill remaining slots from non-calibration intents (seeded shuffle)
  const nonCalib = seededShuffle(tier1.filter((t) => t.intent !== 'calibration'), seed ^ 0xdeadbeef);
  const rest = nonCalib.slice(0, Math.max(0, targetPairs - anchors.length));

  return [...anchors, ...rest].map((t) => {
    const q = expandTemplate(t.template, ctx);
    return { query: q, tier2Query: bestTier2(t.intent, q), intent: t.intent };
  });
}

// ── Direct-key benchmark slots (optional) ─────────────────────────────────────

function resolveDirectSlots(): ProbeSlot[] {
  const slots: ProbeSlot[] = [];

  // Direct Anthropic (claude-sonnet-4.5) — benchmarks against openrouter routing
  if (useDirectVendorKey(process.env.ANTHROPIC_API_KEY)) {
    slots.push({ model: 'claude-sonnet-4-5', role: 'general_llm', timeoutMs: 20_000, weight: 1.00, via: 'direct' });
  }

  // Direct Google Gemini (gemini-2.5-flash) via Gemini API
  if (process.env.GOOGLE_GEMINI_API_KEY || process.env.GEMINI_API_KEY) {
    slots.push({ model: 'gemini-2.5-flash', role: 'ai_search', timeoutMs: 18_000, weight: 1.10, via: 'direct' });
  }

  // Direct OpenAI (gpt-4o-mini) — most consistent baseline for training data
  if (useDirectVendorKey(process.env.OPENAI_API_KEY)) {
    slots.push({ model: 'gpt-4o-mini', role: 'general_llm', timeoutMs: 14_000, weight: 1.00, via: 'direct' });
  }

  // You.com Research API — agentic web research: checks if brand URL appears in cited sources.
  // High-signal because it reflects real web visibility, not just LLM training data.
  if (process.env.YDC_API_KEY || process.env.SEARCH_API_KEY) {
    slots.push({ model: 'youcom_research_lite', role: 'web_research', timeoutMs: 18_000, weight: 1.30, via: 'youcom_research' });
  }

  return slots;
}

/** Raw probe via direct first-party API. Returns null on failure. */
async function probeModelDirect(
  slot: ProbeSlot,
  query: string,
): Promise<string | null> {
  const timeout = slot.timeoutMs;

  if (slot.model.startsWith('claude') && process.env.ANTHROPIC_API_KEY) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-5',
          max_tokens: 250,
          temperature: 0.2,
          messages: [{ role: 'user', content: query }],
        }),
        signal: ac.signal,
      });
      clearTimeout(timer);
      if (!r.ok) return null;
      const d = (await r.json()) as { content?: Array<{ text?: string }> };
      return (d.content?.map((c) => c.text ?? '').join('') ?? '').trim() || null;
    } catch { clearTimeout(timer); return null; }
  }

  if (slot.model.startsWith('gemini') && (process.env.GOOGLE_GEMINI_API_KEY || process.env.GEMINI_API_KEY)) {
    const key = process.env.GOOGLE_GEMINI_API_KEY || process.env.GEMINI_API_KEY!;
    const modelId = 'gemini-2.5-flash-latest';
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${key}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: query }] }], generationConfig: { maxOutputTokens: 250, temperature: 0.2 } }),
          signal: ac.signal,
        },
      );
      clearTimeout(timer);
      if (!r.ok) return null;
      const d = (await r.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      return (d.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '').trim() || null;
    } catch { clearTimeout(timer); return null; }
  }

  if (slot.model.startsWith('gpt') && process.env.OPENAI_API_KEY) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          max_tokens: 250,
          temperature: 0.2,
          messages: [{ role: 'user', content: query }],
        }),
        signal: ac.signal,
      });
      clearTimeout(timer);
      if (!r.ok) return null;
      const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return (d.choices?.[0]?.message?.content ?? '').trim() || null;
    } catch { clearTimeout(timer); return null; }
  }

  return null;
}

// ── Heuristic citation detection ──────────────────────────────────────────────

interface HeuristicResult { mentioned: boolean; confidence: number; excerpt: string | null; domainCited: boolean }

/** Answers that only echo the asked-about name without knowing the entity. */
const NON_RECOGNITION_PATTERN = new RegExp(
  [
    "\\bi (?:do not|don't|cannot|can't|could not|couldn't) (?:have|find|verify|confirm|access|fetch|identify)\\b",
    "\\b(?:not|isn't|is not) (?:familiar|aware)\\b",
    "\\bno (?:verifiable|reliable|verified|specific|publicly available|public) (?:data|information|evidence|details|record)",
    "\\bnot enough (?:verified |reliable )?information\\b",
    "\\bunable to (?:find|verify|confirm|identify)\\b",
    "\\b(?:different|multiple) (?:apps|products|companies|services|entities|businesses) (?:under|with|named|called|using|share)\\b",
  ].join('|'),
  'i',
);

export function heuristicDetect(response: string, brand: string, domain: string, aliases?: string[]): HeuristicResult {
  const lc = response.toLowerCase();
  const brandLc = brand.toLowerCase();
  const domainLc = domain.toLowerCase().replace(/^www\./, '');
  const stripped = domainLc.split('.')[0];

  const brandIdx = lc.indexOf(brandLc);
  const domainMatch = lc.includes(domainLc);
  const strippedMatch = stripped.length > 3 && lc.includes(stripped);
  const aliasMatch = aliases ? aliases.some((a) => a.length > 3 && lc.includes(a.toLowerCase())) : false;
  const nameSeen = brandIdx !== -1 || domainMatch || strippedMatch || aliasMatch;

  if (!nameSeen) return { mentioned: false, confidence: 0.88, excerpt: null, domainCited: false };

  // The probe asks about the brand by name, so the name in the answer is not
  // by itself a mention. Before 15 Dec 2026 these counted as "cited":
  // coupleup.xyz scored 100% (8/8) while the answers said "I do not have
  // enough information about CoupleUp" or described other apps called
  // CoupleUp (a dating app, coupleupapp.com).
  if (!domainMatch && NON_RECOGNITION_PATTERN.test(lc.slice(0, 600))) {
    return { mentioned: false, confidence: 0.8, excerpt: null, domainCited: false };
  }
  if (!domainMatch && stripped.length > 3) {
    const otherDomains = (lc.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/g) || [])
      .map((d) => d.replace(/^www\./, ''))
      .filter((d) => d !== domainLc && d.includes(stripped));
    if (otherDomains.length > 0) {
      // The answer ties the name to another website: a different entity.
      return { mentioned: false, confidence: 0.75, excerpt: null, domainCited: false };
    }
  }

  const brandCount = (lc.match(new RegExp(brandLc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  const nearStart = brandIdx !== -1 && brandIdx < 300;
  const confidence = Math.min(0.96, 0.70 + brandCount * 0.05 + (nearStart ? 0.10 : 0));

  const idx = brandIdx !== -1 ? brandIdx : lc.indexOf(stripped);
  const start = Math.max(0, idx - 80);
  const excerpt = response.slice(start, start + 240).replace(/\s+/g, ' ').trim();

  return { mentioned: true, confidence, excerpt, domainCited: domainMatch };
}

async function llmAnalysisPass(
  response: string,
  query: string,
  brand: string,
  domain: string,
  apiKey: string,
  aliases?: string[],
): Promise<{ mentioned: boolean; cited: boolean; confidence: number; excerpt: string | null; detectionPass?: string }> {
  const prompt = renderPrompt('existence.probe_analysis', {
    query, queryType: 'direct', queryRationale: 'citation rate measurement',
    brandName: brand, url: domain, primaryEntity: brand,
    aiResponse: response.slice(0, 2000), model: ANALYSIS_MODEL,
  });
  try {
    const raw = await callAIProvider({
      provider: 'openrouter', model: ANALYSIS_MODEL,
      prompt: prompt.prompt, apiKey,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      opts: { max_tokens: 300, temperature: 0.1, timeoutMs: ANALYSIS_TIMEOUT_MS },
    }) ?? '';
    const cleaned = raw.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');
    const p = JSON.parse(cleaned);
    return {
      mentioned: Boolean(p.mentioned), cited: Boolean(p.cited),
      confidence: typeof p.confidence === 'number' ? Math.max(0, Math.min(1, p.confidence)) : 0.6,
      excerpt: typeof p.excerpt === 'string' ? p.excerpt.slice(0, 400) : null,
    };
  } catch (err) {
    console.warn('[llmAnalysisPass] LLM parse failed, falling back to heuristic:', (err as Error)?.message);
    const h = heuristicDetect(response, brand, domain, aliases);
    return { mentioned: h.mentioned, cited: false, confidence: h.confidence * 0.7, excerpt: h.excerpt, detectionPass: 'heuristic' as const };
  }
}

// ── Per-model probe execution ──────────────────────────────────────────────────

async function probeOneModel(
  slot: ProbeSlot,
  query: string,
  brand: string,
  domain: string,
  apiKey: string,
  aliases?: string[],
): Promise<PerModelCitationResult> {
  const t0 = Date.now();
  const cbKey = `${slot.via}:${slot.model}`;
  const base = { model: slot.model, role: slot.role, via: slot.via, weight: slot.weight };

  if (isCircuitOpen(cbKey)) {
    return { ...base, status: 'circuit_open', mentioned: false, cited: false, confidence: 0, excerpt: null, rawResponseLength: 0, detectionPass: 'none', latencyMs: 0 };
  }

  // ── You.com Research API probe ──
  if (slot.via === 'youcom_research') {
    try {
      const result = await researchYouCom(query, 'lite');
      if (!result) {
        recordCbFailure(cbKey);
        return { ...base, status: 'error', mentioned: false, cited: false, confidence: 0, excerpt: null, rawResponseLength: 0, detectionPass: 'none', latencyMs: Date.now() - t0 };
      }
      recordCbSuccess(cbKey);
      const domainLc = domain.toLowerCase().replace(/^www\./, '');
      const strippedDomain = domainLc.split('.')[0];
      // A source counts only when its host is the site or a subdomain of it:
      // "coupleupapp.com" contains "coupleup" but is another company.
      const citedInSources = result.sources.some((s) => {
        let host = '';
        try { host = new URL(s.url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return false; }
        return host === domainLc || host.endsWith(`.${domainLc}`);
      });
      const contentLc = result.content.toLowerCase();
      const brandLc = brand.toLowerCase();
      const mentionedInContent = heuristicDetect(result.content, brand, domain, aliases).mentioned;

      const mentioned = citedInSources || mentionedInContent;
      const cited = citedInSources;
      const confidence = citedInSources ? 0.95 : mentionedInContent ? 0.70 : 0.90;

      let excerpt: string | null = null;
      if (mentioned) {
        const idx = contentLc.indexOf(brandLc) !== -1 ? contentLc.indexOf(brandLc) : contentLc.indexOf(strippedDomain);
        if (idx !== -1) excerpt = result.content.slice(Math.max(0, idx - 60), idx + 200).replace(/\s+/g, ' ').trim();
        if (!excerpt && result.sources[0]) excerpt = result.sources[0].title + ' — ' + result.sources[0].url;
      }

      return {
        ...base,
        status: mentioned ? 'cited' : 'not_cited',
        mentioned, cited, confidence, excerpt,
        rawResponseLength: result.content.length + result.sources.length * 80,
        detectionPass: 'heuristic',
        latencyMs: Date.now() - t0,
      };
    } catch (err: any) {
      const isTimeout = /timeout|aborted|abort/i.test(String(err?.message || err));
      recordCbFailure(cbKey);
      return { ...base, status: isTimeout ? 'timeout' : 'error', mentioned: false, cited: false, confidence: 0, excerpt: null, rawResponseLength: 0, detectionPass: 'none', latencyMs: Date.now() - t0 };
    }
  }

  let raw = '';
  try {
    if (slot.via === 'direct') {
      raw = (await probeModelDirect(slot, query)) ?? '';
    } else {
      raw = await callAIProvider({
        provider: 'openrouter', model: slot.model,
        prompt: query, apiKey,
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        opts: {
          // 250 tokens truncated reasoning models (gemini-3.8-flash) mid-answer.
          max_tokens: slot.maxTokens ?? 600,
          // The probe asks a natural question and reads a prose answer. Without
          // this, openrouterPrompt defaults to json_object and rejects prose as
          // "non-JSON content", which dropped half the model slots.
          responseFormat: 'text',
          temperature: 0.2, timeoutMs: slot.timeoutMs,
          systemPrompt: 'You are a helpful AI assistant. Answer the question directly and concisely, naming specific tools, brands, or services where relevant.',
        },
      }) ?? '';
    }
    recordCbSuccess(cbKey);
  } catch (err: any) {
    const isTimeout = /timeout|timed out|canceled|aborted|cancel/i.test(String(err?.message || err));
    recordCbFailure(cbKey);
    return { ...base, status: isTimeout ? 'timeout' : 'error', mentioned: false, cited: false, confidence: 0, excerpt: null, rawResponseLength: 0, detectionPass: 'none', latencyMs: Date.now() - t0 };
  }

  if (!raw.trim()) {
    recordCbFailure(cbKey);
    return { ...base, status: 'error', mentioned: false, cited: false, confidence: 0, excerpt: null, rawResponseLength: 0, detectionPass: 'none', latencyMs: Date.now() - t0 };
  }

  const h = heuristicDetect(raw, brand, domain, aliases);
  let mentioned = h.mentioned, cited = false, confidence = h.confidence, excerpt = h.excerpt;
  let detectionPass: PerModelCitationResult['detectionPass'] = 'heuristic';

  // Second pass only in the very uncertain band — tightened to save analysis tokens
  if (confidence >= 0.40 && confidence <= 0.65) {
    const analysis = await llmAnalysisPass(raw, query, brand, domain, apiKey, aliases);
    mentioned = analysis.mentioned; cited = analysis.cited;
    confidence = analysis.confidence; excerpt = analysis.excerpt ?? excerpt;
    detectionPass = 'llm_analysis';
  } else {
    // Cited only when the answer names the site's domain; a confident name
    // mention is a mention, not a citation.
    cited = mentioned && h.domainCited;
  }

  return { ...base, status: mentioned ? 'cited' : 'not_cited', mentioned, cited, confidence, excerpt, rawResponseLength: raw.length, detectionPass, latencyMs: Date.now() - t0 };
}

// ── Query-level orchestration ──────────────────────────────────────────────────

async function probeQueryAcrossChain(
  query: string,
  tier2Query: string,
  intent: QueryIntent,
  brand: string,
  domain: string,
  apiKey: string,
  directSlots: ProbeSlot[],
  concurrency = 4,
  aliases?: string[],
): Promise<{ t1: QueryProbeResult; t2: QueryProbeResult }> {
  const allSlots = [...CITATION_PROBE_CHAIN, ...directSlots];

  // Run in concurrent batches to avoid rate-limit bursts
  const runBatch = async (q: string): Promise<PerModelCitationResult[]> => {
    const results: PerModelCitationResult[] = [];
    for (let i = 0; i < allSlots.length; i += concurrency) {
      const batch = allSlots.slice(i, i + concurrency);
      const settled = await Promise.allSettled(batch.map((s) => probeOneModel(s, q, brand, domain, apiKey, aliases)));
      for (const r of settled) { if (r.status === 'fulfilled') results.push(r.value); }
    }
    return results;
  };

  // Run tier-1 and tier-2 in parallel (different queries, same chain)
  const [t1Results, t2Results] = await Promise.all([runBatch(query), runBatch(tier2Query)]);

  const aggregate = (modelResults: PerModelCitationResult[], tier: QueryTier, q: string): QueryProbeResult => {
    const responding = modelResults.filter((r) => r.status === 'cited' || r.status === 'not_cited');
    const quorumMet = responding.length >= QUORUM_MIN;
    const totalWeight = responding.reduce((s, r) => s + r.weight, 0) || 1;
    return {
      query: q, queryIntent: intent, tier,
      modelResults,
      citationRate: quorumMet ? responding.filter((r) => r.cited).reduce((s, r) => s + r.weight, 0) / totalWeight : 0,
      mentionRate: quorumMet ? responding.filter((r) => r.mentioned).reduce((s, r) => s + r.weight, 0) / totalWeight : 0,
      quorumMet,
    };
  };

  const t1 = aggregate(t1Results, 1, query);
  const t2 = { ...aggregate(t2Results, 2, tier2Query), tier2Query: undefined as undefined };

  return { t1: { ...t1, tier2Query: tier2Query }, t2 };
}

// ── Benchmark delta computation ───────────────────────────────────────────────

function computeBenchmarkDeltas(allQueryResults: QueryProbeResult[]): BenchmarkDelta[] {
  const modelStats = new Map<string, { direct: number[]; openrouter: number[] }>();

  for (const qr of allQueryResults) {
    for (const mr of qr.modelResults) {
      if (mr.status !== 'cited' && mr.status !== 'not_cited') continue;
      // Find the bare model name (without provider prefix)
      const bare = mr.model.replace(/^(anthropic|google|openai)\//, '');
      const key = bare;
      if (!modelStats.has(key)) modelStats.set(key, { direct: [], openrouter: [] });
      const s = modelStats.get(key)!;
      if (mr.via === 'direct') s.direct.push(mr.mentioned ? 1 : 0);
      else if (mr.via === 'openrouter') s.openrouter.push(mr.mentioned ? 1 : 0);
    }
  }

  const deltas: BenchmarkDelta[] = [];
  for (const [model, { direct, openrouter }] of modelStats) {
    if (direct.length === 0 || openrouter.length === 0) continue;
    const dRate = direct.reduce((s, v) => s + v, 0) / direct.length;
    const orRate = openrouter.reduce((s, v) => s + v, 0) / openrouter.length;
    const delta = dRate - orRate;
    deltas.push({
      model,
      routingDelta: Math.round(delta * 1000) / 1000,
      directRate: Math.round(dRate * 1000) / 1000,
      openrouterRate: Math.round(orRate * 1000) / 1000,
      interpretation: Math.abs(delta) < 0.05 ? 'equivalent' : delta > 0 ? 'direct_better' : 'openrouter_better',
    });
  }
  return deltas;
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function measureCitationRate(
  ctx: CitationProbeContext,
  queryPairs = 4,
  apiKey?: string,
): Promise<CitationRateMeasurement> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const measurementId = randomUUID();
  const contextHash = buildContextHash(ctx);
  const key = apiKey || process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';

  const count = Math.max(2, Math.min(8, queryPairs));
  const querySet = buildDeterministicQuerySet(ctx, count);
  const directSlots = resolveDirectSlots();

  const allQueryResults: QueryProbeResult[] = [];

  // Sequential across query-pairs (parallel within each pair across models)
  for (const { query, tier2Query, intent } of querySet) {
    const { t1, t2 } = await probeQueryAcrossChain(query, tier2Query, intent, ctx.brand, ctx.domain, key, directSlots, 4, ctx.entityLabels);
    allQueryResults.push(t1, t2);
  }

  // Aggregate
  const respondingByModel = new Map<string, { mentioned: number; total: number }>();
  for (const qr of allQueryResults) {
    for (const mr of qr.modelResults) {
      if (mr.status !== 'cited' && mr.status !== 'not_cited') continue;
      const k = `${mr.via}:${mr.model}`;
      const prev = respondingByModel.get(k) || { mentioned: 0, total: 0 };
      respondingByModel.set(k, { mentioned: prev.mentioned + (mr.mentioned ? 1 : 0), total: prev.total + 1 });
    }
  }

  const perModelMentionRate: Record<string, number> = {};
  for (const [k, { mentioned, total }] of respondingByModel) {
    perModelMentionRate[k] = total > 0 ? Math.round((mentioned / total) * 1000) / 1000 : 0;
  }

  const quorumQueries = allQueryResults.filter((q) => q.quorumMet);
  const citationRate = quorumQueries.length > 0 ? quorumQueries.reduce((s, q) => s + q.citationRate, 0) / quorumQueries.length : 0;
  const mentionRate = quorumQueries.length > 0 ? quorumQueries.reduce((s, q) => s + q.mentionRate, 0) / quorumQueries.length : 0;

  // Semantic depth premium: avg(tier-2 citation rate) − avg(tier-1 citation rate)
  const t1Queries = allQueryResults.filter((q) => q.tier === 1 && q.quorumMet);
  const t2Queries = allQueryResults.filter((q) => q.tier === 2 && q.quorumMet);
  const avgT1 = t1Queries.length > 0 ? t1Queries.reduce((s, q) => s + q.citationRate, 0) / t1Queries.length : 0;
  const avgT2 = t2Queries.length > 0 ? t2Queries.reduce((s, q) => s + q.citationRate, 0) / t2Queries.length : 0;
  const semanticDepthPremium = Math.round((avgT2 - avgT1) * 1000) / 1000;

  const queriesWithQuorum = quorumQueries.length;
  const basis: CitationRateMeasurement['basis'] =
    queriesWithQuorum === 0 ? 'insufficient_quorum'
      : queriesWithQuorum >= Math.ceil(allQueryResults.length * 0.5) ? 'measured'
        : 'partial';

  const benchmarkDeltas = directSlots.length > 0 ? computeBenchmarkDeltas(allQueryResults) : undefined;

  return {
    measurementId, domain: ctx.domain, brand: ctx.brand, contextHash,
    queries: allQueryResults,
    citationRate: Math.round(citationRate * 1000) / 1000,
    mentionRate: Math.round(mentionRate * 1000) / 1000,
    semanticDepthPremium,
    basis,
    queriesTotal: allQueryResults.length,
    queriesWithQuorum,
    modelsAttempted: CITATION_PROBE_CHAIN.length + directSlots.length,
    modelsResponded: respondingByModel.size,
    perModelMentionRate,
    benchmarkDeltas,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Date.now() - t0,
  };
}

export function contextFromScrapedData(
  domain: string,
  sd: Record<string, unknown>,
): CitationProbeContext {
  const hostname = domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];

  // Brand resolution priority:
  // 1. Explicit brandName override
  // 2. og:site_name from meta (e.g. "Supabase")
  // 3. JSON-LD Organization name
  // 4. Hostname stem (supabase.com → "Supabase")
  const data = (sd.data as Record<string, unknown> | undefined) ?? sd;
  const ogSiteName = String((data.meta as Record<string, unknown> | undefined)?.['og:site_name'] || '').trim();
  const jsonLdOrg = (() => {
    try {
      const items = (data.structuredData as any)?.items || (data.structuredData as any)?.['@graph'] || [];
      for (const item of items) {
        if (item?.['@type'] === 'Organization' && item?.name) return String(item.name).trim();
      }
    } catch { /* ignore */ }
    return '';
  })();
  const hostStem = (hostname.split('.')[0] || hostname).replace(/[-_]/g, ' ');
  const hostBrand = hostStem.charAt(0).toUpperCase() + hostStem.slice(1);

  const brand = String((sd.brandName as string) || ogSiteName || jsonLdOrg || hostBrand);

  const topics: string[] = [];
  if (Array.isArray(sd.topics)) { for (const t of sd.topics) { if (typeof t === 'string') topics.push(t); } }

  const schemaTypes: string[] = [];
  if (Array.isArray(sd.schemaTypes)) { for (const t of sd.schemaTypes) { if (typeof t === 'string') schemaTypes.push(t); } }

  const entityLabels: string[] = [];
  if (Array.isArray(sd.entities)) {
    for (const e of sd.entities) {
      const label = typeof e === 'string' ? e : (e as Record<string, unknown>)?.label;
      if (typeof label === 'string') entityLabels.push(label);
    }
  }

  return {
    domain: hostname, brand,
    primaryTopic: topics[0],
    topics, schemaTypes, entityLabels,
    description: typeof sd.description === 'string' ? sd.description : undefined,
    primaryCategory: typeof sd.category === 'string' ? sd.category : undefined,
  };
}

// ── LLM-based crawl signal extraction ────────────────────────────────────────
// Replaces weak sd.topics[0] with a product-specific primaryTopic and optional
// customerPain derived from the page's actual H1 + description + intro copy.

import { z } from 'zod';

export interface CrawlSignal {
  productSummary: string;
  /** 3-8 word specific topic, e.g. "AI citation readiness auditing" not "software" */
  primaryTopic: string;
  /** Customer-voice problem statement, e.g. "can't get my site cited by AI" */
  customerPain?: string;
  /** Quoted page fragments supporting the extraction — used for validation */
  evidence?: string;
  /** Optional: who the product is built for */
  targetUser?: string;
  /** Optional: functional product type, e.g. "audit tool", "analytics dashboard" */
  productType?: string;
  /** 0-1. < 0.5 = too ambiguous; use with confidence routing below */
  confidence: number;
  /** Notes from the model about extraction difficulty */
  notes?: string;
}

const CrawlSignalSchema = z.object({
  productSummary: z.string().max(300).default(''),
  primaryTopic: z.string().max(120),
  customerPain: z.string().max(200).optional().nullable(),
  evidence: z.string().max(300).optional().nullable(),
  targetUser: z.string().max(100).optional().nullable(),
  productType: z.string().max(80).optional().nullable(),
  confidence: z.number().min(0).max(1),
  notes: z.string().max(200).optional().nullable(),
});

const SIGNAL_EXTRACTION_MODEL = 'google/gemini-2.5-flash-lite';
const SIGNAL_EXTRACTION_TIMEOUT_MS = 12_000;

// Single bare-word topics that prove the model returned a generic category.
const GENERIC_SINGLE_WORDS = new Set([
  'software', 'platform', 'tool', 'service', 'website', 'app', 'product',
  'media', 'content', 'information', 'company', 'business', 'startup',
  'blog', 'news', 'agency', 'consultancy', 'solutions',
]);

// ── Page signal extractor ─────────────────────────────────────────────────────

interface RawPageSignals {
  h1: string;
  description: string;
  introText: string;
  ctaText: string;
  repeatedPhrases: string;
}

function extractPageSignals(sd: Record<string, unknown>): RawPageSignals {
  const data = (sd.data as Record<string, unknown> | undefined) ?? sd;
  const headings = data.headings as Record<string, string[]> | undefined;

  const h1 = ((headings?.h1?.[0] ?? '') as string).trim().slice(0, 200);

  const meta = data.meta as Record<string, string> | undefined;
  const description = (
    meta?.['og:description'] ||
    meta?.['description'] ||
    String((data.description as string | undefined) ?? (sd.description as string | undefined) ?? '')
  ).trim().slice(0, 300);

  // First few non-trivial body lines as intro
  const bodyText = String((data.body as string | undefined) ?? (data.bodyText as string | undefined) ?? '').trim();
  const introLines = bodyText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 40)
    .slice(0, 4);
  const introText = introLines.join(' ').slice(0, 500);

  // CTA text: button labels, short callout lines (<= 12 words, imperative)
  const ctaLines = bodyText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6 && l.length <= 80 && l.split(/\s+/).length <= 12)
    .filter((l) => /^(get|start|try|see|build|run|track|measure|discover|improve|fix|audit|learn)/i.test(l))
    .slice(0, 3);
  const ctaText = ctaLines.join(' | ').slice(0, 200);

  // Repeated phrases: h2/h3 headings that often encode key value props
  const h2s: string[] = Array.isArray(headings?.h2) ? (headings!.h2 as string[]) : [];
  const h3s: string[] = Array.isArray(headings?.h3) ? (headings!.h3 as string[]) : [];
  const repeatedPhrases = [...h2s.slice(0, 3), ...h3s.slice(0, 3)]
    .map((s) => String(s).trim())
    .filter((s) => s.length > 5)
    .join(' | ')
    .slice(0, 250);

  return { h1, description, introText, ctaText, repeatedPhrases };
}

// ── Prompt builder ────────────────────────────────────────────────────────────

function buildExtractionPrompt(signals: RawPageSignals): string {
  const lines: string[] = [
    'You are extracting the ACTUAL product category from a webpage for probe query generation.',
    'Your output drives brandless search queries, so the primaryTopic must reflect what a real',
    'person searches for to find this type of product — NOT the marketing positioning.',
    '',
    'Input (ordered by reliability for category inference):',
    signals.introText ? `- Body copy / first paragraphs (MOST RELIABLE): ${signals.introText}` : '',
    signals.ctaText ? `- CTA / feature callouts: ${signals.ctaText}` : '',
    signals.repeatedPhrases ? `- Repeated subheadings (feature evidence): ${signals.repeatedPhrases}` : '',
    signals.description ? `- Meta description (may contain marketing copy): ${signals.description}` : '',
    signals.h1 ? `- H1 (may be marketing tagline, treat as weak signal): ${signals.h1}` : '',
    '',
    'CRITICAL RULES:',
    '1. Ignore marketing taglines, buzzwords, and "Powered by" phrases (e.g. "AI Marketing Platform Powered by Big Data" → look at what the body says the product actually does).',
    '2. If H1 or meta says one thing but the body describes something more specific, USE THE BODY.',
    '3. Never include the brand name in primaryTopic — it must be brand-agnostic (e.g. "SEO backlink tool" not "Ahrefs backlink tool").',
    '4. primaryTopic must be what a human would type into Google to find this type of product.',
    '5. If body says "backlink analysis" and "keyword research" and H1 says "AI Platform", use "SEO toolset" or "backlink analysis tool" — the specific functional category from body copy.',
    '6. Defer to the most specific category supported by body evidence. Vague is worse than wrong.',
    '',
    'Return JSON:',
    '- productSummary: one sentence — what this product does and who it helps (from body, not tagline)',
    '- primaryTopic: 3–8 words, specific, brand-agnostic, searchable as a category',
    '- customerPain: 3–12 words, the user problem in real search language (e.g. "improve keyword rankings without hiring an agency")',
    '- evidence: quote fragments from body/CTAs that support your extraction (not from H1/meta if they conflict)',
    '- targetUser: who this is built for (optional)',
    '- productType: functional form — "backlink checker", "keyword research tool", "audit dashboard", etc. (optional)',
    '- confidence: 0–1 (lower if body is thin, page is a login wall, or H1 and body conflict strongly)',
    '- notes: one sentence on extraction difficulty or any H1/body conflict (optional)',
    '',
    'Return valid JSON only. No markdown fences, no extra text.',
  ].filter((l) => l !== '');

  return lines.join('\n');
}

// ── Confidence routing ────────────────────────────────────────────────────────

export const SIGNAL_CONFIDENCE_THRESHOLDS = {
  /** Use primaryTopic + customerPain directly, full probe count */
  HIGH: 0.8,
  /** Use primaryTopic, limit probe count, skip customerPain if weak */
  MEDIUM: 0.5,
  /** Skip product-specific probes; use conservative fallback or skip */
  LOW: 0,
} as const;

export function signalConfidenceTier(confidence: number): 'high' | 'medium' | 'low' {
  if (confidence >= SIGNAL_CONFIDENCE_THRESHOLDS.HIGH) return 'high';
  if (confidence >= SIGNAL_CONFIDENCE_THRESHOLDS.MEDIUM) return 'medium';
  return 'low';
}

// ── Main extraction function ──────────────────────────────────────────────────

/**
 * Call a fast LLM to distil page signals into a structured CrawlSignal used
 * to generate product-specific citation probe queries.
 *
 * Confidence routing (apply in the caller):
 *   >= 0.8  high  → use primaryTopic + customerPain, full probe count
 *   >= 0.5  medium → use primaryTopic, consider limiting probe count
 *   < 0.5   low   → fall back to contextFromScrapedData topic or skip probes
 *
 * Returns null on failure, thin page, or missing key.
 */
export async function extractCrawlSignal(
  scrapedData: Record<string, unknown> | undefined,
  openRouterKey: string,
): Promise<CrawlSignal | null> {
  if (!scrapedData || !openRouterKey) return null;

  const signals = extractPageSignals(scrapedData);
  if (!signals.h1 && !signals.description && !signals.introText) return null;

  const prompt = buildExtractionPrompt(signals);

  try {
    const raw = await callAIProvider({
      provider: 'openrouter',
      model: SIGNAL_EXTRACTION_MODEL,
      apiKey: openRouterKey,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      prompt,
      opts: {
        max_tokens: 320,
        temperature: 0.1,
        timeoutMs: SIGNAL_EXTRACTION_TIMEOUT_MS,
        responseFormat: 'json_object',
      },
    });

    const cleaned = raw.trim().replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    const parsed: unknown = JSON.parse(cleaned);

    const result = CrawlSignalSchema.safeParse(parsed);
    if (!result.success) return null;

    const { data } = result;
    const primaryTopic = data.primaryTopic.trim();
    let confidence = data.confidence;

    // Downgrade if the model returned a single generic word despite instructions
    const words = primaryTopic.toLowerCase().split(/\s+/);
    if (words.length === 1 && GENERIC_SINGLE_WORDS.has(words[0])) {
      confidence = Math.min(confidence, 0.3);
    }

    return {
      productSummary: data.productSummary,
      primaryTopic,
      customerPain: data.customerPain ?? undefined,
      evidence: data.evidence ?? undefined,
      targetUser: data.targetUser ?? undefined,
      productType: data.productType ?? undefined,
      confidence,
      notes: data.notes ?? undefined,
    };
  } catch (err) {
    console.warn('[extractCrawlSignal] failed, context will use scraped fallback:', (err as Error)?.message);
    return null;
  }
}

export function getCitationProbeChainHealth(): Array<{
  model: string; role: ProbeSlot['role']; via: string; circuitOpen: boolean; failCount: number;
}> {
  const directSlots = resolveDirectSlots();
  return [...CITATION_PROBE_CHAIN, ...directSlots].map((slot) => {
    const cbKey = `${slot.via}:${slot.model}`;
    const s = cbState(cbKey);
    return { model: slot.model, role: slot.role, via: slot.via, circuitOpen: isCircuitOpen(cbKey), failCount: s.failCount };
  });
}
