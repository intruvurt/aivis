/**
 * categoryOwnershipEngine.ts
 *
 * Auto-discovers which competitors rank above a given domain in AI answers,
 * normalises them by niche similarity, and auto-schedules deep comparative QA.
 * Outputs displacement telemetry, ranked opportunities, and tactical playbooks.
 *
 * Pipeline:
 *   1. Run brand-absent category queries across the probe chain
 *   2. Extract named entities / brands from AI answers (LLM parse)
 *   3. Score each discovered entity by niche similarity to the target domain
 *   4. Auto-schedule deep comparative QA against top-K displacers
 *   5. Produce per-displacer telemetry + playbook entries
 */

import { randomUUID } from 'crypto';
import { callAIProvider } from './aiProviders.js';
import {
  CITATION_PROBE_CHAIN,
  buildDeterministicQuerySet,
  type CitationProbeContext,
  type ProbeSlot,
} from './deterministicCitationRateMeasurement.js';
import { getPool } from './postgresql.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface DisplacerEntity {
  name: string;
  domain: string | null;
  /** How often they appear in AI answers across all discovery queries [0,1] */
  appearanceRate: number;
  /** Niche similarity score vs target domain [0,1]. 1.0 = same category. */
  nicheSimilarity: number;
  /** Weighted displacement score = appearanceRate × nicheSimilarity */
  displacementScore: number;
  /** Which intent classes they appeared in */
  foundInIntents: string[];
  /** Representative excerpt from an AI answer that named them */
  excerpt: string | null;
}

export interface ComparativeQAResult {
  displacer: DisplacerEntity;
  queries: Array<{
    query: string;
    targetMentioned: boolean;
    displacerMentioned: boolean;
    targetFirst: boolean;
    excerpt: string | null;
  }>;
  /** % queries where displacer is mentioned but target is not */
  gapRate: number;
  /** % queries where target displaces the displacer */
  winRate: number;
}

export interface PlaybookEntry {
  priority: 'critical' | 'high' | 'medium';
  action: string;
  rationale: string;
  /** If known, the specific gap signal this action addresses */
  targetDisplacer: string | null;
  estimatedImpact: 'large' | 'medium' | 'small';
}

export interface CategoryOwnershipReport {
  reportId: string;
  domain: string;
  brand: string;
  topic: string;
  /** All discovered displacers before filtering */
  allDisplacers: DisplacerEntity[];
  /** Normalised top-K with niche similarity >= NICHE_THRESHOLD */
  relevantDisplacers: DisplacerEntity[];
  comparativeQA: ComparativeQAResult[];
  /** Ratio: how many category queries mention target vs total queries run */
  categoryOwnershipRate: number;
  /** Top displacement opportunities ranked by displacementScore */
  opportunities: Array<{
    rank: number;
    displacer: DisplacerEntity;
    gapRate: number;
    winRate: number;
  }>;
  playbook: PlaybookEntry[];
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

// ── Config ─────────────────────────────────────────────────────────────────────

const NICHE_THRESHOLD = 0.35;   // min similarity to be considered a real displacer
const TOP_K_QA = 5;             // top displacers to run deep comparative QA against
const ANALYSIS_MODEL = 'google/gemini-2.5-flash-lite';
const ANALYSIS_TIMEOUT_MS = 14_000;

// ── Category-discovery query templates ───────────────────────────────────────
// These are intentionally BRAND-ABSENT: we don't mention the target brand
// so we can observe what the AI naturally recommends in the category.

const DISCOVERY_TEMPLATES = [
  // direct category recommendations
  'best {topic} tools in {year}',
  'top {topic} platforms',
  '{topic} software comparison',
  'what {topic} tool should I use',
  'who are the leaders in {topic}',
  // pain-driven category queries
  'best way to track {topic} for my business',
  'most trusted {topic} data providers',
  '{topic} tools that actually work',
  // category-definition queries
  'what companies define the {topic} space',
  'which brands dominate {topic} AI answers',
] as const;

// ── Utility ───────────────────────────────────────────────────────────────────

function expandDiscoveryQuery(tpl: string, ctx: CitationProbeContext): string {
  const topic = ctx.primaryTopic || ctx.topics?.[0] || ctx.brand;
  const year = new Date().getFullYear().toString();
  return tpl
    .replace(/\{topic\}/g, topic)
    .replace(/\{brand\}/g, ctx.brand)
    .replace(/\{year\}/g, year)
    .trim();
}

async function callProbeModel(
  model: string,
  prompt: string,
  timeoutMs: number,
  apiKey: string,
): Promise<string | null> {
  try {
    return await callAIProvider({
      provider: 'openrouter', model,
      prompt, apiKey,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      opts: { max_tokens: 800, temperature: 0.1, timeoutMs },
    }) ?? null;
  } catch { return null; }
}

// ── Brand extraction ──────────────────────────────────────────────────────────

interface ExtractedBrand { name: string; domain: string | null; category_match: string; confidence: number }

async function extractBrandsFromResponse(
  response: string,
  topicContext: string,
  apiKey: string,
): Promise<ExtractedBrand[]> {
  if (!response || response.length < 20) return [];

  const prompt = `You are a brand-extraction agent. Extract all distinct company names, product names, and platforms mentioned as recommendations or leaders in this AI response. For each, infer their likely domain (lowercase, no https://) and score their relevance to "${topicContext}" from 0.0 to 1.0.

AI response:
"""
${response.slice(0, 3000)}
"""

Return ONLY valid JSON array, no markdown. Example:
[{"name":"Example","domain":"example.com","category_match":"direct competitor","confidence":0.9}]`;

  const raw = await callAIProvider({
    provider: 'openrouter', model: ANALYSIS_MODEL,
    prompt, apiKey,
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    opts: { max_tokens: 600, temperature: 0.0, timeoutMs: ANALYSIS_TIMEOUT_MS },
  }) ?? '';

  try {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => typeof e?.name === 'string' && e.name.length > 0).slice(0, 15);
  } catch { return []; }
}

// ── Niche similarity scoring ───────────────────────────────────────────────────

async function scoreNicheSimilarity(
  displacerName: string,
  displacerDomain: string | null,
  targetCtx: CitationProbeContext,
  apiKey: string,
): Promise<number> {
  const targetDesc = [targetCtx.brand, targetCtx.primaryTopic, targetCtx.primaryCategory, targetCtx.description]
    .filter(Boolean).join(', ');

  const prompt = `Rate the niche similarity between these two entities on a scale from 0.0 to 1.0, where:
1.0 = identical category and audience (direct competitors)
0.7 = same broad space, slightly different focus
0.4 = adjacent industry
0.1 = unrelated

Entity A: ${displacerName}${displacerDomain ? ` (${displacerDomain})` : ''}
Entity B: ${targetDesc}

Reply with ONLY a single decimal number between 0.0 and 1.0. No explanation.`;

  const raw = await callAIProvider({
    provider: 'openrouter', model: ANALYSIS_MODEL,
    prompt, apiKey,
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    opts: { max_tokens: 10, temperature: 0.0, timeoutMs: 8_000 },
  }) ?? '';

  const score = parseFloat(raw.trim().replace(/[^0-9.]/g, ''));
  return isNaN(score) ? 0 : Math.max(0, Math.min(1, score));
}

// ── Discovery phase ───────────────────────────────────────────────────────────

async function runDiscoveryProbes(
  ctx: CitationProbeContext,
  apiKey: string,
): Promise<Array<{ query: string; model: string; response: string }>> {
  const queries = DISCOVERY_TEMPLATES.map((t) => expandDiscoveryQuery(t, ctx)).slice(0, 6);

  // Use 3 fastest/most-capable models only to cap cost
  const probeModels = CITATION_PROBE_CHAIN.filter((m) =>
    ['perplexity/sonar', 'google/gemini-3.1-pro-preview', 'google/gemini-2.5-flash-lite'].includes(m.model),
  );

  const results: Array<{ query: string; model: string; response: string }> = [];

  for (const q of queries) {
    const settled = await Promise.allSettled(
      probeModels.map(async (slot) => {
        const r = await callProbeModel(slot.model, q, slot.timeoutMs, apiKey);
        return r ? { query: q, model: slot.model, response: r } : null;
      }),
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) results.push(s.value);
    }
  }

  return results;
}

// ── Comparative QA ───────────────────────────────────────────────────────────

async function runComparativeQA(
  targetCtx: CitationProbeContext,
  displacer: DisplacerEntity,
  apiKey: string,
): Promise<ComparativeQAResult> {
  // Generate 4 targeted queries comparing target vs displacer
  const topic = targetCtx.primaryTopic || targetCtx.topics?.[0] || '';
  const queries = [
    `${targetCtx.brand} vs ${displacer.name}`,
    `is ${targetCtx.brand} better than ${displacer.name} for ${topic}`,
    `${displacer.name} alternative`,
    `which is better ${targetCtx.brand} or ${displacer.name}`,
  ];

  const qaResults: ComparativeQAResult['queries'] = [];

  for (const q of queries) {
    const slot = CITATION_PROBE_CHAIN[2]; // gemini-flash for cost
    const response = await callProbeModel(slot.model, q, slot.timeoutMs, apiKey);
    if (!response) continue;

    const lc = response.toLowerCase();
    const targetMentioned = lc.includes(targetCtx.brand.toLowerCase()) || lc.includes(targetCtx.domain.toLowerCase());
    const displacerMentioned = lc.includes(displacer.name.toLowerCase()) || (displacer.domain ? lc.includes(displacer.domain.replace('www.', '')) : false);

    // "Target first" = target appears before displacer in the response
    const targetIdx = lc.indexOf(targetCtx.brand.toLowerCase());
    const displacerIdx = lc.indexOf(displacer.name.toLowerCase());
    const targetFirst = targetMentioned && (!displacerMentioned || (targetIdx < displacerIdx));

    const idx = targetIdx !== -1 ? targetIdx : Math.max(0, lc.indexOf(displacer.name.toLowerCase()));
    const excerpt = response.slice(Math.max(0, idx - 60), idx + 200).replace(/\s+/g, ' ').trim();

    qaResults.push({ query: q, targetMentioned, displacerMentioned, targetFirst, excerpt });
  }

  const total = qaResults.length || 1;
  const gapQueries = qaResults.filter((r) => r.displacerMentioned && !r.targetMentioned).length;
  const winQueries = qaResults.filter((r) => r.targetFirst && !r.displacerMentioned || r.targetFirst).length;

  return {
    displacer,
    queries: qaResults,
    gapRate: gapQueries / total,
    winRate: winQueries / total,
  };
}

// ── Playbook generation ───────────────────────────────────────────────────────

async function generatePlaybook(
  ctx: CitationProbeContext,
  comparativeResults: ComparativeQAResult[],
  categoryOwnershipRate: number,
  apiKey: string,
): Promise<PlaybookEntry[]> {
  const summaryLines = comparativeResults.slice(0, 5).map((r) =>
    `${r.displacer.name} (similarity=${r.displacer.nicheSimilarity.toFixed(2)} gap=${(r.gapRate * 100).toFixed(0)}% win=${(r.winRate * 100).toFixed(0)}%)`,
  ).join('\n');

  const prompt = `You are an AI-visibility strategy consultant. Given this competitive intelligence for brand "${ctx.brand}" in topic "${ctx.primaryTopic || ctx.brand}":

Category ownership rate: ${(categoryOwnershipRate * 100).toFixed(1)}% (% of queries where brand appears)

Top displacers:
${summaryLines}

Generate 5–8 specific, actionable playbook entries to increase this brand's citation rate and displace competitors in AI answers. For each entry provide:
- priority: "critical" | "high" | "medium"
- action: specific step (max 15 words)
- rationale: WHY this will increase AI citations (max 20 words)
- targetDisplacer: which competitor this addresses (or null if general)
- estimatedImpact: "large" | "medium" | "small"

Return ONLY valid JSON array. No markdown.`;

  const raw = await callAIProvider({
    provider: 'openrouter', model: 'google/gemini-3.1-pro-preview',
    prompt, apiKey,
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    opts: { max_tokens: 1000, temperature: 0.2, timeoutMs: 25_000 },
  }) ?? '';

  try {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '');
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return defaultPlaybook(ctx, comparativeResults);
    return parsed
      .filter((e) => typeof e?.action === 'string')
      .slice(0, 8)
      .map((e) => ({
        priority: ['critical', 'high', 'medium'].includes(e.priority) ? e.priority : 'medium',
        action: String(e.action || '').slice(0, 120),
        rationale: String(e.rationale || '').slice(0, 200),
        targetDisplacer: typeof e.targetDisplacer === 'string' ? e.targetDisplacer : null,
        estimatedImpact: ['large', 'medium', 'small'].includes(e.estimatedImpact) ? e.estimatedImpact : 'medium',
      } satisfies PlaybookEntry));
  } catch { return defaultPlaybook(ctx, comparativeResults); }
}

function defaultPlaybook(ctx: CitationProbeContext, comparativeResults: ComparativeQAResult[]): PlaybookEntry[] {
  const topDisplacer = comparativeResults.sort((a, b) => b.gapRate - a.gapRate)[0];
  const entries: PlaybookEntry[] = [
    { priority: 'critical', action: `Publish authoritative comparison: ${ctx.brand} vs ${topDisplacer?.displacer.name || 'competitors'}`, rationale: 'Direct comparisons improve AI-citation frequency for both brands', targetDisplacer: topDisplacer?.displacer.name || null, estimatedImpact: 'large' },
    { priority: 'critical', action: 'Add structured FAQ schema with category-defining Q&A', rationale: 'FAQ schema is directly consumed by AI search models', targetDisplacer: null, estimatedImpact: 'large' },
    { priority: 'high', action: `Create topic cluster: "${ctx.primaryTopic || ctx.brand}" pillar page + 6 sub-pages`, rationale: 'Topical authority signals increase AI model trust and citation probability', targetDisplacer: null, estimatedImpact: 'large' },
    { priority: 'high', action: 'Earn mentions in 3+ authoritative review sites covering the category', rationale: 'AI models extract recommendations from trusted third-party sources', targetDisplacer: null, estimatedImpact: 'medium' },
    { priority: 'medium', action: 'Add Organization + SoftwareApplication JSON-LD with full sameAs graph', rationale: 'Structured data helps AI models resolve brand entity identity', targetDisplacer: null, estimatedImpact: 'medium' },
  ];
  return entries;
}

// ── Persist to DB ─────────────────────────────────────────────────────────────

async function persistReport(report: CategoryOwnershipReport, userId: string): Promise<void> {
  try {
    const pool = getPool();
    await pool.query(
      `INSERT INTO category_ownership_reports
         (id, user_id, domain, brand, topic, report_data, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [
        report.reportId, userId, report.domain, report.brand, report.topic,
        JSON.stringify(report),
      ],
    ).catch(() => undefined); // table may not exist yet — non-fatal
  } catch { /* non-fatal */ }
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function runCategoryOwnershipAnalysis(
  ctx: CitationProbeContext,
  userId: string,
  apiKey?: string,
): Promise<CategoryOwnershipReport> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const reportId = randomUUID();
  const key = apiKey || process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
  const topic = ctx.primaryTopic || ctx.topics?.[0] || ctx.brand;

  // 1. Discovery probes — brand-absent category queries
  const discoveryResponses = await runDiscoveryProbes(ctx, key);

  // 2. Extract all mentioned brands from discovery responses
  const rawBrandsPerResponse = await Promise.all(
    discoveryResponses.slice(0, 6).map((r) => extractBrandsFromResponse(r.response, topic, key)),
  );

  // 3. Aggregate brand mentions, deduplicating by name
  const brandMentions = new Map<string, { domains: Set<string | null>; count: number; intents: Set<string>; excerpt: string | null; confidence: number }>();
  for (let i = 0; i < discoveryResponses.length; i++) {
    const brands = rawBrandsPerResponse[i] || [];
    for (const b of brands) {
      const key2 = b.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const prev = brandMentions.get(key2) || { domains: new Set(), count: 0, intents: new Set(), excerpt: null, confidence: 0 };
      prev.domains.add(b.domain);
      prev.count += 1;
      prev.intents.add(b.category_match);
      if (!prev.excerpt) prev.excerpt = discoveryResponses[i].response.slice(0, 200);
      prev.confidence = Math.max(prev.confidence, b.confidence);
      brandMentions.set(key2, prev);
    }
  }

  const totalResponses = Math.max(1, discoveryResponses.length);

  // 4. Score niche similarity for each discovered brand
  const allDisplacers: DisplacerEntity[] = [];
  // Filter out the target brand itself
  const targetBrandKey = ctx.brand.toLowerCase().replace(/[^a-z0-9]/g, '');

  for (const [key2, meta] of brandMentions) {
    if (key2 === targetBrandKey) continue;
    const name = [...brandMentions.entries()].find(([k]) => k === key2)?.[0] ? meta.excerpt?.split(' ')[0] || key2 : key2;
    const canonicalName = [...rawBrandsPerResponse.flat()].find((b) => b.name.toLowerCase().replace(/[^a-z0-9]/g, '') === key2)?.name || key2;
    const domain = [...meta.domains].filter(Boolean)[0] || null;
    const appearanceRate = meta.count / totalResponses;
    const nicheSimilarity = await scoreNicheSimilarity(canonicalName, domain, ctx, key);
    const displacementScore = Math.round(appearanceRate * nicheSimilarity * 1000) / 1000;

    allDisplacers.push({
      name: canonicalName,
      domain,
      appearanceRate: Math.round(appearanceRate * 1000) / 1000,
      nicheSimilarity: Math.round(nicheSimilarity * 1000) / 1000,
      displacementScore,
      foundInIntents: [...meta.intents],
      excerpt: meta.excerpt,
    });
  }

  // 5. Sort by displacement score; filter by niche threshold
  allDisplacers.sort((a, b) => b.displacementScore - a.displacementScore);
  const relevantDisplacers = allDisplacers.filter((d) => d.nicheSimilarity >= NICHE_THRESHOLD);

  // 6. Category ownership rate — how often target brand appeared in discovery responses
  let targetMentionCount = 0;
  for (const r of discoveryResponses) {
    const lc = r.response.toLowerCase();
    if (lc.includes(ctx.brand.toLowerCase()) || lc.includes(ctx.domain.toLowerCase())) {
      targetMentionCount += 1;
    }
  }
  const categoryOwnershipRate = discoveryResponses.length > 0 ? targetMentionCount / discoveryResponses.length : 0;

  // 7. Deep comparative QA against top-K relevant displacers
  const comparativeQA = await Promise.all(
    relevantDisplacers.slice(0, TOP_K_QA).map((d) => runComparativeQA(ctx, d, key)),
  );

  // 8. Playbook generation
  const playbook = await generatePlaybook(ctx, comparativeQA, categoryOwnershipRate, key);

  // 9. Build opportunities ranking
  const opportunities = comparativeQA
    .sort((a, b) => b.gapRate - a.gapRate)
    .map((r, i) => ({
      rank: i + 1,
      displacer: r.displacer,
      gapRate: Math.round(r.gapRate * 1000) / 1000,
      winRate: Math.round(r.winRate * 1000) / 1000,
    }));

  const report: CategoryOwnershipReport = {
    reportId,
    domain: ctx.domain,
    brand: ctx.brand,
    topic,
    allDisplacers,
    relevantDisplacers,
    comparativeQA,
    categoryOwnershipRate: Math.round(categoryOwnershipRate * 1000) / 1000,
    opportunities,
    playbook,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Date.now() - t0,
  };

  await persistReport(report, userId);

  console.log(
    `[category-ownership] domain=${ctx.domain} ` +
    `ownershipRate=${(categoryOwnershipRate * 100).toFixed(1)}% ` +
    `displacers=${relevantDisplacers.length} ` +
    `opportunities=${opportunities.length} ` +
    `durationMs=${report.durationMs}`,
  );

  return report;
}
