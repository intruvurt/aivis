/**
 * gap-worker — AiVIS Citation Engine: Stage 3 — Citation Gap Analysis
 *
 * Consumes ENTITIES_RESOLVED from aivis_stream.
 * For each entity, fires multi-model AI citation probes via OpenRouter.
 * Models probed (parallel): chatgpt, perplexity, claude, google_ai.
 * Detects which queries fail to cite the entity — those are the citation gaps.
 * Emits GAPS_DETECTED with per-engine citation breakdown + top gap queries.
 *
 * Security:
 *   - OPEN_ROUTER_API_KEY read from env only
 *   - userId + scanId enforced for multitenancy
 *   - Per-userId rate limit: max 1 gap scan per 60s
 *   - Response content capped; no raw AI output logged
 */
import Redis from "ioredis";

// ── Config ────────────────────────────────────────────────────────────────────
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const STREAM_KEY = process.env.STREAM_KEY || "aivis_stream";
const CONSUMER_GROUP = "workers-gap";
const CONSUMER_ID = `gap-${process.env.HOSTNAME || "local"}-${process.pid}`;
const OPEN_ROUTER_API_KEY = process.env.OPEN_ROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || "";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const RATE_LIMIT_WINDOW_MS = 60_000;

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
const rlRedis = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });

// ── Probe models ──────────────────────────────────────────────────────────────
// These are the citation engines AiVIS tests against — maps to HeatmapSurface engines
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
  if (!OPEN_ROUTER_API_KEY) {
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
        Authorization: `Bearer ${OPEN_ROUTER_API_KEY}`,
        "HTTP-Referer": "https://aivis.biz",
        "X-Title": "AiVIS.biz Citation Probe",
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
    openrouter_available: OPEN_ROUTER_API_KEY.length > 0,
    analyzedAt: new Date().toISOString(),
  };

  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify({
    id: crypto.randomUUID(),
    job_id: event.job_id,
    type: "GAPS_DETECTED",
    payload,
    ts: new Date().getTime(),
  }));

  // Side-channel: write citation rate for feedback-loop-worker to read
  await redis.setex(`gap:rate:${scanId}`, 3600, String(overallCitationRate));

  console.log(
    `[gap-worker] GAPS_DETECTED scanId=${scanId} entity="${entityName}" ` +
    `citationRate=${(overallCitationRate * 100).toFixed(1)}% gaps=${gaps.length} probes=${allProbes.length}`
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
    console.error(`[gap-worker] failed msgId=${msgId}:`, (e as Error).message);
  }
}

async function run(): Promise<never> {
  await ensureGroup();
  console.log(`[gap-worker] consumer=${CONSUMER_ID} openrouterAvailable=${OPEN_ROUTER_API_KEY.length > 0}`);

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
