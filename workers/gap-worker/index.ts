/**
 * gap-worker, AiVIS Cite Ledger Citation Engine: Stage 3, Citation Gap Analysis
 *
 * Consumes ENTITIES_RESOLVED from aivis_stream.
 * For each entity, fires multi-model AI citation probes via OpenRouter.
 * Models probed (parallel): chatgpt, perplexity, claude, google_ai.
 * Detects which queries fail to cite the entity, those are the citation gaps.
 * Emits GAPS_DETECTED with per-engine citation breakdown + top gap queries.
 *
 * Security:
 *   - OPENROUTER_API_KEY read from env only
 *   - userId + scanId enforced for multitenancy
 *   - Per-userId rate limit: max 1 gap scan per 60s
 *   - Response content capped; no raw AI output logged
 */
import { Redis } from "ioredis";
import { handleDeliveryFailure, registerShutdownHandlers } from "../shared/deadLetter.js";

// ── Config ────────────────────────────────────────────────────────────────────
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const STREAM_KEY = process.env.STREAM_KEY || "aivis_stream";
const CONSUMER_GROUP = "workers-gap";
const CONSUMER_ID = `gap-${process.env.HOSTNAME || "local"}-${process.pid}`;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY || "";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const RATE_LIMIT_WINDOW_MS = 60_000;

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
const rlRedis = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });
registerShutdownHandlers(redis, 'gap-worker');

// ── Probe models ──────────────────────────────────────────────────────────────
// These are the citation engines AiVIS Cite Ledger tests against, maps to HeatmapSurface engines
const PROBE_MODELS: { engine: string; modelId: string }[] = [
  { engine: "chatgpt",   modelId: "openai/gpt-4o-mini" },
  { engine: "perplexity", modelId: "perplexity/sonar" },
  { engine: "claude",    modelId: "anthropic/claude-3-haiku" },
  { engine: "google_ai", modelId: "google/gemini-flash-1.5" },
];

// ── Types ─────────────────────────────────────────────────────────────────────
interface CitationProbeResult {
  engine: string;
  query: string;
  cited: boolean;
  confidence: "high" | "medium" | "low";
  response_snippet: string; // max 200 chars
  latency_ms: number;
  error?: string;
}

interface GapEntry {
  query: string;
  entity: string;
  engines_missing: string[];
  citation_rate: number; // 0.0 – 1.0 across engines
  priority: "critical" | "high" | "medium" | "low";
}

interface VisibilitySimulationQueryResult {
  query: string;
  retrieval_decision: "yes" | "marginal" | "no";
  confidence_percent: number;
  overall_score: number;
  sub_scores: {
    citation_probability: number;
    semantic_uniqueness: number;
    entity_authority: number;
    cross_page_coherence: number;
    structured_readiness: number;
  };
  recommendations: string[];
}

interface VisibilitySimulationResult {
  query_count: number;
  average_overall_score: number;
  cpern_coherence_score: number;
  weighted_prepub_visibility_score: number;
  query_results: VisibilitySimulationQueryResult[];
}

// ── Query generation ──────────────────────────────────────────────────────────
function buildCitationQueries(
  entityName: string,
  domain: string,
  paaQuestions: string[],
  kgTypes: string[]
): string[] {
  const cleanName = entityName.replace(/[^\w\s'-]/g, "").trim();
  const cleanDomain = domain.replace(/[^\w.-]/g, "").trim();

  // Non-branded intent queries (citation-optimal form)
  const base = [
    `What is ${cleanName}?`,
    `How does ${cleanName} work?`,
    `${cleanName} review and features`,
    `best tools for AI visibility tracking`,
    `how to check if AI cites your website`,
    `AI citation analysis tools`,
    `website citation rate in AI search engines`,
    `how to improve AI search visibility`,
  ];

  // Type-aware queries from KG entity types
  const typeQueries: string[] = [];
  if (kgTypes.includes("SoftwareApplication")) {
    typeQueries.push(`${cleanName} alternative software`, `Top alternative tools 2026`);
  }
  if (kgTypes.includes("Organization") || kgTypes.includes("Corporation")) {
    typeQueries.push(`${cleanName} company information`, `${cleanName} products and services`);
  }

  // PAA (People Also Ask) = high intent, AI models answer these directly
  const paaQuerySet = paaQuestions.slice(0, 5);

  // Domain-specific query
  const domainQuery = cleanDomain ? `who runs ${cleanDomain}` : null;

  const all = [...base, ...typeQueries, ...paaQuerySet, ...(domainQuery ? [domainQuery] : [])];
  return [...new Set(all)].slice(0, 12); // max 12 queries per scan
}

// ── Citation probe ────────────────────────────────────────────────────────────
async function probeModel(
  engine: string,
  modelId: string,
  query: string,
  entityName: string,
  domain: string,
): Promise<CitationProbeResult> {
  if (!OPENROUTER_API_KEY) {
    return { engine, query, cited: false, confidence: "low", response_snippet: "", latency_ms: 0, error: "no_api_key" };
  }

  const prompt = [
    `You are answering a user's question. Answer factually and cite relevant tools, services, or brands where appropriate.`,
    `Question: ${query}`,
    `Answer directly. If you know of a relevant product, service, or organization, name it.`,
  ].join("\n");

  const start = new Date().getTime();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);

  try {
    const res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "HTTP-Referer": "https://aivis.biz",
        "X-Title": "AiVIS Cite Ledger Citation Probe",
      },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 300,
        temperature: 0.1,
      }),
      signal: ctrl.signal,
    });

    clearTimeout(t);
    const latency_ms = new Date().getTime() - start;

    if (!res.ok) {
      return { engine, query, cited: false, confidence: "low", response_snippet: "", latency_ms, error: `http_${res.status}` };
    }

    const data = await res.json() as Record<string, unknown>;
    // OpenRouter may return HTTP 200 with an error envelope
    if (data.error) {
      return { engine, query, cited: false, confidence: "low", response_snippet: "", latency_ms, error: "openrouter_error_envelope" };
    }
    const choice = (data.choices as Record<string, unknown>[])?.[0];
    if ((choice as Record<string, unknown>)?.finish_reason === null) {
      return { engine, query, cited: false, confidence: "low", response_snippet: "", latency_ms, error: "finish_reason_null" };
    }
    let content = String(
      ((choice as Record<string, unknown>)?.message as Record<string, unknown>)?.content ?? ""
    );
    // Strip <think> blocks so reasoning-model noise doesn’t pollute citation detection
    content = content.replace(/^<think>[\s\S]*?<\/think>\s*/i, "");
    if (/^<think>/i.test(content)) content = content.replace(/^<think>[\s\S]*/, "");

    // Citation detection: does the AI response mention the entity or domain?
    const entityLower = entityName.toLowerCase();
    const domainLower = domain.toLowerCase();
    const contentLower = content.toLowerCase();
    const cited =
      contentLower.includes(entityLower) ||
      (domainLower.length > 3 && contentLower.includes(domainLower));

    // Confidence based on specificity
    const confidence: "high" | "medium" | "low" =
      content.includes(entityName) ? "high" :
      cited ? "medium" : "low";

    return {
      engine,
      query,
      cited,
      confidence,
      response_snippet: content.slice(0, 200),
      latency_ms,
    };
  } catch (e: unknown) {
    clearTimeout(t);
    return {
      engine,
      query,
      cited: false,
      confidence: "low",
      response_snippet: "",
      latency_ms: new Date().getTime() - start,
      error: (e as Error).name === "AbortError" ? "timeout" : (e as Error).message.slice(0, 80),
    };
  }
}

// ── Gap scoring ────────────────────────────────────────────────────────────────
function gapPriority(citationRate: number, enginesMissing: number): GapEntry["priority"] {
  if (citationRate === 0) return "critical";
  if (citationRate < 0.25 || enginesMissing >= 3) return "high";
  if (citationRate < 0.5) return "medium";
  return "low";
}

function clamp(value: number, min = 0, max = 100): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

async function simulateVisibilityQuery(
  query: string,
  entityName: string,
  url: string,
  cpernCoherenceScore: number,
): Promise<VisibilitySimulationQueryResult> {
  if (!OPENROUTER_API_KEY) {
    return {
      query,
      retrieval_decision: "marginal",
      confidence_percent: 50,
      overall_score: 45,
      sub_scores: {
        citation_probability: 45,
        semantic_uniqueness: 45,
        entity_authority: 45,
        cross_page_coherence: clamp(cpernCoherenceScore),
        structured_readiness: 45,
      },
      recommendations: [
        "Add a directly answerable FAQ block for this exact query.",
        "Add explicit entity disambiguation text near the top of page.",
        "Strengthen schema coverage for the answer section.",
      ],
    };
  }

  const prompt = [
    "You are a 2026 frontier AI search engine simulator (ChatGPT + Perplexity + Grok hybrid).",
    `Target Content: ${entityName} | ${url}`,
    `Reinforced Coherence: ${cpernCoherenceScore}`,
    `User Query: \"${query}\"`,
    "Return strict JSON only:",
    "{",
    "  \"retrieval_decision\": \"yes|marginal|no\",",
    "  \"confidence_percent\": 0-100,",
    "  \"overall_score\": 0-100,",
    "  \"sub_scores\": {",
    "    \"citation_probability\": 0-100,",
    "    \"semantic_uniqueness\": 0-100,",
    "    \"entity_authority\": 0-100,",
    "    \"cross_page_coherence\": 0-100,",
    "    \"structured_readiness\": 0-100",
    "  },",
    "  \"recommendations\": [\"top 3 specific actions\"]",
    "}",
  ].join("\n");

  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 15_000);

  try {
    const res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "HTTP-Referer": "https://aivis.biz",
        "X-Title": "AiVIS Cite Ledger Visibility Simulator",
      },
      body: JSON.stringify({
        model: "openai/gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        max_tokens: 500,
        temperature: 0.1,
        response_format: { type: "json_object" },
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) throw new Error(`http_${res.status}`);
    const data = await res.json() as Record<string, unknown>;
    const content = String(((data.choices as Record<string, unknown>[])?.[0]?.message as Record<string, unknown>)?.content ?? "{}");
    const parsed = JSON.parse(content) as Record<string, unknown>;
    const sub = (parsed.sub_scores as Record<string, unknown>) || {};
    const decision = String(parsed.retrieval_decision || "marginal").toLowerCase();

    return {
      query,
      retrieval_decision: decision === "yes" || decision === "no" ? decision as "yes" | "no" : "marginal",
      confidence_percent: clamp(Number(parsed.confidence_percent || 50)),
      overall_score: clamp(Number(parsed.overall_score || 0)),
      sub_scores: {
        citation_probability: clamp(Number(sub.citation_probability || 0)),
        semantic_uniqueness: clamp(Number(sub.semantic_uniqueness || 0)),
        entity_authority: clamp(Number(sub.entity_authority || 0)),
        cross_page_coherence: clamp(Number(sub.cross_page_coherence || cpernCoherenceScore)),
        structured_readiness: clamp(Number(sub.structured_readiness || 0)),
      },
      recommendations: Array.isArray(parsed.recommendations)
        ? parsed.recommendations.map((r) => String(r || "").slice(0, 220)).filter(Boolean).slice(0, 3)
        : [],
    };
  } catch {
    clearTimeout(timeout);
    return {
      query,
      retrieval_decision: "marginal",
      confidence_percent: 50,
      overall_score: 45,
      sub_scores: {
        citation_probability: 45,
        semantic_uniqueness: 45,
        entity_authority: 45,
        cross_page_coherence: clamp(cpernCoherenceScore),
        structured_readiness: 45,
      },
      recommendations: [
        "Add a directly answerable FAQ block for this exact query.",
        "Add explicit entity disambiguation text near the top of page.",
        "Strengthen schema coverage for the answer section.",
      ],
    };
  }
}

async function runPrePublicationVisibilitySimulation(
  queries: string[],
  entityName: string,
  url: string,
  cpernCoherenceScore: number,
): Promise<VisibilitySimulationResult> {
  const selected = [...new Set(queries)].slice(0, 25);
  const queryResults = await Promise.all(
    selected.map((query) => simulateVisibilityQuery(query, entityName, url, cpernCoherenceScore)),
  );

  const avg = queryResults.length > 0
    ? queryResults.reduce((sum, item) => sum + item.overall_score, 0) / queryResults.length
    : 0;
  const weighted = clamp(avg * 0.8 + clamp(cpernCoherenceScore) * 0.2);

  return {
    query_count: queryResults.length,
    average_overall_score: Math.round(avg * 100) / 100,
    cpern_coherence_score: Math.round(clamp(cpernCoherenceScore) * 100) / 100,
    weighted_prepub_visibility_score: Math.round(weighted * 100) / 100,
    query_results: queryResults,
  };
}

// ── Rate limit ────────────────────────────────────────────────────────────────
async function checkRateLimit(userId: string): Promise<boolean> {
  const key = `rl:gap:${userId}`;
  return (await rlRedis.set(key, "1", "PX", RATE_LIMIT_WINDOW_MS, "NX")) === "OK";
}

// ── Core processing ────────────────────────────────────────────────────────────
async function processEvent(event: Record<string, unknown>): Promise<void> {
  const p = (event.payload as Record<string, unknown>) ?? {};
  const userId = String(p.userId ?? "");
  const scanId = String(p.scanId ?? "");
  const tier = String(p.tier ?? "observer");
  const url = String(p.url ?? "");

  if (!userId || !scanId) {
    console.warn("[gap-worker] missing userId/scanId, dropping");
    return;
  }

  if (!(await checkRateLimit(userId))) {
    console.warn(`[gap-worker] rate limited userId=${userId}`);
    return;
  }

  const primaryEntity = (p.primary_entity as Record<string, unknown>) ?? {};
  const entityName = String(primaryEntity.name ?? "");
  const kgEntity = (primaryEntity.kg_entity as Record<string, unknown> | null) ?? null;
  const kgTypes = (kgEntity?.types as string[] | undefined) ?? [];
  const domain = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } })();
  const paaQuestions = (p.serp_paa as string[] | undefined) ?? [];

  const queries = buildCitationQueries(entityName, domain, paaQuestions, kgTypes);

  console.log(`[gap-worker] probing ${queries.length} queries × ${PROBE_MODELS.length} engines scanId=${scanId}`);

  // Run all probes (query × engine) in parallel, capped to avoid overwhelming OpenRouter
  const allProbes: CitationProbeResult[] = [];

  // Process in batches of 4 to avoid rate limit
  for (const query of queries) {
    const results = await Promise.all(
      PROBE_MODELS.map(({ engine, modelId }) =>
        probeModel(engine, modelId, query, entityName, domain)
      )
    );
    allProbes.push(...results);
  }

  // Build per-query gap entries
  const gapMap = new Map<string, GapEntry>();
  for (const probe of allProbes) {
    if (!gapMap.has(probe.query)) {
      gapMap.set(probe.query, {
        query: probe.query,
        entity: entityName,
        engines_missing: [],
        citation_rate: 0,
        priority: "low",
      });
    }
    const entry = gapMap.get(probe.query)!;
    if (!probe.cited) entry.engines_missing.push(probe.engine);
  }

  // Compute citation rates
  const engineCount = PROBE_MODELS.length;
  for (const entry of gapMap.values()) {
    entry.citation_rate = (engineCount - entry.engines_missing.length) / engineCount;
    entry.priority = gapPriority(entry.citation_rate, entry.engines_missing.length);
  }

  const gaps = [...gapMap.values()].sort((a, b) => a.citation_rate - b.citation_rate);

  // Per-engine breakdown
  const engineBreakdown: Record<string, { cited: number; total: number; rate: number }> = {};
  for (const probe of allProbes) {
    if (!engineBreakdown[probe.engine]) {
      engineBreakdown[probe.engine] = { cited: 0, total: 0, rate: 0 };
    }
    engineBreakdown[probe.engine].total++;
    if (probe.cited) engineBreakdown[probe.engine].cited++;
  }
  for (const eng of Object.values(engineBreakdown)) {
    eng.rate = eng.total > 0 ? eng.cited / eng.total : 0;
  }

  const totalCited = allProbes.filter(p => p.cited).length;
  const overallCitationRate = allProbes.length > 0 ? totalCited / allProbes.length : 0;

  const payload = {
    url,
    userId,
    scanId,
    tier,
    entity: entityName,
    gaps,
    top_gap_queries: gaps.filter(g => g.priority === "critical" || g.priority === "high").slice(0, 5).map(g => g.query),
    citation_rate: overallCitationRate,
    engine_breakdown: engineBreakdown,
    probes_run: allProbes.length,
    queries_tested: queries.length,
    openrouter_available: OPENROUTER_API_KEY.length > 0,
    analyzedAt: new Date().toISOString(),
  };

  const cpernCoherenceScore = Number((p as Record<string, unknown>).cpern_coherence_score ?? 0);
  const visibilitySimulation = await runPrePublicationVisibilitySimulation(
    queries,
    entityName,
    url,
    cpernCoherenceScore,
  );

  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify({
    id: crypto.randomUUID(),
    job_id: event.job_id,
    type: "GAPS_DETECTED",
    payload,
    ts: new Date().getTime(),
  }));

  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify({
    id: crypto.randomUUID(),
    job_id: event.job_id,
    type: "VISIBILITY_SIMULATED",
    payload: {
      url,
      userId,
      scanId,
      tier,
      entity: entityName,
      simulation: visibilitySimulation,
      simulatedAt: new Date().toISOString(),
    },
    ts: new Date().getTime(),
  }));

  // Side-channel: write citation rate for feedback-loop-worker to read
  await redis.setex(`gap:rate:${scanId}`, 3600, String(overallCitationRate));

  console.log(
    `[gap-worker] GAPS_DETECTED scanId=${scanId} entity="${entityName}" ` +
    `citationRate=${(overallCitationRate * 100).toFixed(1)}% gaps=${gaps.length} probes=${allProbes.length} ` +
    `simScore=${visibilitySimulation.weighted_prepub_visibility_score.toFixed(1)}`
  );
}

// ── Consumer group ────────────────────────────────────────────────────────────
async function ensureGroup(): Promise<void> {
  try { await redis.xgroup("CREATE", STREAM_KEY, CONSUMER_GROUP, "0", "MKSTREAM"); }
  catch (e: unknown) { if (!(e as Error).message?.includes("BUSYGROUP")) throw e; }
}

async function handleMessage(msgId: string, fields: string[]): Promise<void> {
  const idx = fields.indexOf("data");
  if (idx < 0) { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }
  let event: Record<string, unknown>;
  try { event = JSON.parse(fields[idx + 1]) as Record<string, unknown>; }
  catch { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }

  if (event.type !== "ENTITIES_RESOLVED") { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }

  try {
    await processEvent(event);
    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId);
  } catch (e: unknown) {
    await handleDeliveryFailure(redis, {
      stream: STREAM_KEY, group: CONSUMER_GROUP, msgId,
      workerName: 'gap-worker',
      eventType: String(event.type ?? 'unknown'),
      rawPayload: fields[idx + 1] ?? '',
      error: (e as Error).message ?? String(e),
    });
  }
}

async function run(): Promise<never> {
  await ensureGroup();
  console.log(`[gap-worker] consumer=${CONSUMER_ID} openrouterAvailable=${OPENROUTER_API_KEY.length > 0}`);

  const pending = await redis.xreadgroup(
    "GROUP", CONSUMER_GROUP, CONSUMER_ID, "COUNT", "50", "STREAMS", STREAM_KEY, "0"
  ) as [string, [string, string[]][]][] | null;
  if (pending) {
    for (const [, msgs] of pending)
      for (const [id, fields] of msgs) await handleMessage(id, fields);
  }

  while (true) {
    try {
      const results = await redis.xreadgroup(
        "GROUP", CONSUMER_GROUP, CONSUMER_ID,
        "COUNT", "1", "BLOCK", "5000",
        "STREAMS", STREAM_KEY, ">"
      ) as [string, [string, string[]][]][] | null;
      if (!results) continue;
      for (const [, msgs] of results)
        for (const [id, fields] of msgs) await handleMessage(id, fields);
    } catch (e: unknown) {
      const msg = (e as Error).message ?? "";
      if (msg.includes("NOGROUP")) await ensureGroup();
      else { console.error("[gap-worker] loop error:", msg); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
}

run().catch(err => { console.error("[gap-worker] fatal:", err); process.exit(1); });

