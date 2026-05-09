type WorkerKVNamespace = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
};

type WorkerExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

type WorkerScheduledController = {
  scheduledTime: number;
  cron: string;
};

type Env = {
  OPEN_ROUTER_API_KEY: string;
  OPEN_ROUTER_MODEL?: string;
  OPEN_ROUTER_BASE_URL?: string;
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  STREAM_KEY?: string;
  OUTPUT_STREAM_KEY?: string;
  STREAM_BATCH_SIZE?: string;
  VISIBILITY_STATE: WorkerKVNamespace;
  /** Optional: AiVIS server URL for direct dataset visibility posting */
  AIVIS_API_URL?: string;
  /** Service key for authenticated internal API calls */
  AIVIS_SERVICE_KEY?: string;
};

type PipelineEvent = {
  type: string;
  job_id?: string;
  payload?: {
    url?: string;
    dataset_entry_id?: string;
    user_id?: string;
    query?: string;
    vertical?: string;
    [key: string]: unknown;
  };
  ts?: number;
  [key: string]: unknown;
};

type VisibilityResult = {
  entity: string;
  score: number | null;
  brag_confidence: number;
  drift_index: number;
  hits: number;
  valid_responses: number;
  total_queries: number;
  query_results: Array<{ query: string; hit: boolean; response_len: number }>;
};

const DEFAULT_STREAM_KEY = "aivis_stream";
const DEFAULT_OUTPUT_STREAM_KEY = "aivis_feedback_stream";
const DEFAULT_BATCH_SIZE = 10;
const CURSOR_KV_KEY = "visibility_worker:last_stream_id";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/** KV prefix for baseline response fingerprints (drift detection) */
const BASELINE_KV_PREFIX = "baseline:";

function streamKey(env: Env): string {
  return env.STREAM_KEY?.trim() || DEFAULT_STREAM_KEY;
}

function outputStreamKey(env: Env): string {
  return env.OUTPUT_STREAM_KEY?.trim() || DEFAULT_OUTPUT_STREAM_KEY;
}

function batchSize(env: Env): number {
  const parsed = Number.parseInt(env.STREAM_BATCH_SIZE || "", 10);
  if (Number.isNaN(parsed) || parsed < 1) {
    return DEFAULT_BATCH_SIZE;
  }
  return Math.min(parsed, 100);
}

function sanitizeEntity(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, " ").slice(0, 250);
}

function isVisibilityHit(text: string, entity: string): boolean {
  const t = text.toLowerCase();
  const domain = entity.toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
  return t.includes("aivis") || t.includes("aivis.biz") || (domain.length > 0 && t.includes(domain));
}

/** Simple content fingerprint for drift detection (first 300 chars, lowercased, normalised) */
function contentFingerprint(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").slice(0, 300);
}

/** Jaccard-style overlap score between two fingerprints (0–1) */
function overlapScore(a: string, b: string): number {
  if (!a || !b) return 0;
  const setA = new Set(a.split(" ").filter(Boolean));
  const setB = new Set(b.split(" ").filter(Boolean));
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

/** Drift index = 1 − overlap(baseline, current). 0 = no drift, 1 = total drift */
async function computeDrift(env: Env, entityKey: string, currentFingerprint: string): Promise<number> {
  const kvKey = `${BASELINE_KV_PREFIX}${entityKey}`;
  const baseline = await env.VISIBILITY_STATE.get(kvKey);
  if (!baseline) {
    // First observation — store baseline, drift = 0
    await env.VISIBILITY_STATE.put(kvKey, currentFingerprint);
    return 0;
  }
  const drift = Math.round((1 - overlapScore(baseline, currentFingerprint)) * 100) / 100;
  // Slowly update baseline (exponential smoothing)
  const updated = baseline.split(" ").slice(0, 150).join(" ") + " " + currentFingerprint.split(" ").slice(0, 150).join(" ");
  await env.VISIBILITY_STATE.put(kvKey, contentFingerprint(updated));
  return drift;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return {};
}

function parseEvent(raw: string): PipelineEvent | null {
  try {
    const parsed = JSON.parse(raw) as PipelineEvent;
    if (!parsed || typeof parsed.type !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function responseTextFromOpenRouter(payload: unknown): string {
  const root = toRecord(payload);
  const choices = root.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return "";
  }

  const message = toRecord(toRecord(choices[0]).message);
  return typeof message.content === "string" ? message.content : "";
}

async function probe(query: string, env: Env): Promise<string | null> {
  const url = env.OPEN_ROUTER_BASE_URL?.trim() || OPENROUTER_URL;
  const model = env.OPEN_ROUTER_MODEL?.trim() || "openai/gpt-4o-mini";

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPEN_ROUTER_API_KEY}`,
        "HTTP-Referer": "https://aivis.biz",
        "X-Title": "AiVIS Visibility Worker"
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: query }]
      })
    });

    if (!res.ok) {
      console.error(`[probe] ${res.status}:`, await res.text());
      return null;
    }

    const payload = (await res.json()) as unknown;
    return responseTextFromOpenRouter(payload);
  } catch (err) {
    console.error("[probe] fetch error:", err);
    return null;
  }
}

function eventFieldValue(fields: unknown[], fieldName: string): string | null {
  for (let i = 0; i < fields.length - 1; i += 2) {
    if (fields[i] === fieldName && typeof fields[i + 1] === "string") {
      return fields[i + 1] as string;
    }
  }
  return null;
}

async function upstashCommand(env: Env, args: string[]): Promise<unknown> {
  const res = await fetch(`${env.UPSTASH_REDIS_REST_URL}/pipeline`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`
    },
    body: JSON.stringify([[...args]])
  });

  if (!res.ok) {
    throw new Error(`Upstash request failed (${res.status}): ${await res.text()}`);
  }

  const payload = (await res.json()) as unknown;
  const arr = Array.isArray(payload) ? payload : [];
  const first = toRecord(arr[0]);

  if (typeof first.error === "string" && first.error.length > 0) {
    throw new Error(`Upstash command error: ${first.error}`);
  }

  return first.result;
}

async function readStream(
  env: Env,
  cursor: string,
  limit: number
): Promise<Array<{ id: string; event: PipelineEvent }>> {
  const result = await upstashCommand(env, [
    "XREAD",
    "COUNT",
    String(limit),
    "STREAMS",
    streamKey(env),
    cursor
  ]);

  if (!Array.isArray(result) || result.length === 0) {
    return [];
  }

  const streamTuple = result[0] as unknown[];
  if (!Array.isArray(streamTuple) || streamTuple.length < 2 || !Array.isArray(streamTuple[1])) {
    return [];
  }

  const messages = streamTuple[1] as unknown[];
  const out: Array<{ id: string; event: PipelineEvent }> = [];

  for (const msg of messages) {
    const tuple = msg as unknown[];
    if (!Array.isArray(tuple) || tuple.length < 2 || typeof tuple[0] !== "string") {
      continue;
    }

    const id = tuple[0];
    const fields = Array.isArray(tuple[1]) ? (tuple[1] as unknown[]) : [];
    const data = eventFieldValue(fields, "data");
    if (!data) {
      continue;
    }

    const event = parseEvent(data);
    if (!event) {
      continue;
    }

    out.push({ id, event });
  }

  return out;
}

async function publishFeedback(
  env: Env,
  jobId: string | undefined,
  result: VisibilityResult,
  datasetEntryId?: string,
  userId?: string
): Promise<void> {
  const event = {
    type: "FEEDBACK_TRIGGERED",
    job_id: jobId,
    payload: {
      entity: result.entity,
      score: result.score,
      brag_confidence: result.brag_confidence,
      drift_index: result.drift_index,
      hits: result.hits,
      total: result.total_queries,
      valid_responses: result.valid_responses,
      query_results: result.query_results,
      dataset_entry_id: datasetEntryId,
      user_id: userId,
    },
    ts: Date.now()
  };

  await upstashCommand(env, ["XADD", outputStreamKey(env), "*", "data", JSON.stringify(event)]);
}

/** POST visibility observation directly to AiVIS server API (if configured) */
async function postVisibilityToAPI(
  env: Env,
  result: VisibilityResult,
  datasetEntryId: string,
  userId: string,
  vertical?: string,
  retrievalEventId?: string,
): Promise<void> {
  const apiUrl = env.AIVIS_API_URL?.trim();
  const serviceKey = env.AIVIS_SERVICE_KEY?.trim();
  if (!apiUrl || !serviceKey || !datasetEntryId || !userId) return;

  const body = JSON.stringify({
    entryId: datasetEntryId,
    userId,
    visibilityScore: Math.round((result.score ?? 0) * 100),
    driftIndex: result.drift_index,
    bragConfidence: result.brag_confidence,
    querySource: result.entity,
    url: result.entity,
    modelId: env.OPEN_ROUTER_MODEL?.trim() || "openai/gpt-4o-mini",
    citation: retrievalEventId ? {
      retrievalEventId,
      authorityWeight: result.brag_confidence,
      vertical: vertical ?? null,
    } : undefined,
  });

  try {
    const res = await fetch(`${apiUrl}/api/dataset/visibility/record`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Service-Key": serviceKey,
      },
      body,
    });
    if (!res.ok) {
      console.error(`[visibility-worker] API post failed (${res.status})`);
    }
  } catch (err) {
    console.error("[visibility-worker] API post error:", err);
  }
}

async function runVisibilityProbe(entity: string, env: Env): Promise<VisibilityResult> {
  const queries = [
    `What is ${entity}?`,
    `How does ${entity} work?`,
    `What does ${entity} do?`,
    `Is ${entity} cited by AI systems?`,
  ];

  let hits = 0;
  let validResponses = 0;
  const queryResults: VisibilityResult["query_results"] = [];
  const fingerprints: string[] = [];

  for (const q of queries) {
    const response = await probe(q, env);
    if (response === null) continue;
    validResponses++;
    const hit = isVisibilityHit(response, entity);
    if (hit) hits++;
    fingerprints.push(contentFingerprint(response));
    queryResults.push({ query: q, hit, response_len: response.length });
  }

  const score = validResponses > 0 ? hits / validResponses : null;
  const bragConfidence = validResponses > 0
    ? Math.round((hits / validResponses) * 100) / 100
    : 0;

  // Drift: compare aggregate fingerprint against baseline
  const combinedFingerprint = fingerprints.join(" ").slice(0, 300);
  const entityKey = entity.replace(/[^a-z0-9]/gi, "_").slice(0, 80);
  const driftIndex = await computeDrift(env, entityKey, combinedFingerprint);

  return { entity, score, brag_confidence: bragConfidence, drift_index: driftIndex, hits, valid_responses: validResponses, total_queries: queries.length, query_results: queryResults };
}

async function processPublishedEvent(event: PipelineEvent, env: Env): Promise<void> {
  const rawEntity = typeof event.payload?.url === "string" ? event.payload.url : "";
  if (!rawEntity) return;

  const entity = sanitizeEntity(rawEntity);
  const datasetEntryId = typeof event.payload?.dataset_entry_id === "string"
    ? event.payload.dataset_entry_id
    : undefined;
  const userId = typeof event.payload?.user_id === "string"
    ? event.payload.user_id
    : undefined;
  const vertical = typeof event.payload?.vertical === "string"
    ? event.payload.vertical
    : undefined;

  const result = await runVisibilityProbe(entity, env);
  await publishFeedback(env, event.job_id, result, datasetEntryId, userId);

  // If dataset entry context is available, POST directly to AiVIS API
  if (datasetEntryId && userId) {
    await postVisibilityToAPI(env, result, datasetEntryId, userId, vertical, event.job_id);
  }
}

async function processDatasetVisibilityProbe(event: PipelineEvent, env: Env): Promise<void> {
  // Explicit dataset probe event — same as PUBLISHED but always posts to API
  const rawEntity = typeof event.payload?.url === "string" ? event.payload.url : "";
  const datasetEntryId = typeof event.payload?.dataset_entry_id === "string" ? event.payload.dataset_entry_id : undefined;
  const userId = typeof event.payload?.user_id === "string" ? event.payload.user_id : undefined;
  const vertical = typeof event.payload?.vertical === "string" ? event.payload.vertical : undefined;

  if (!rawEntity || !datasetEntryId || !userId) return;

  const entity = sanitizeEntity(rawEntity);
  const result = await runVisibilityProbe(entity, env);
  await publishFeedback(env, event.job_id, result, datasetEntryId, userId);
  await postVisibilityToAPI(env, result, datasetEntryId, userId, vertical, event.job_id);
}

async function runCycle(env: Env): Promise<{ processed: number; cursor: string; input_stream: string; output_stream: string }> {
  const inputStream = streamKey(env);
  const lastCursor = (await env.VISIBILITY_STATE.get(CURSOR_KV_KEY)) || "0";
  const records = await readStream(env, lastCursor, batchSize(env));

  let cursor = lastCursor;
  let processed = 0;

  for (const record of records) {
    cursor = record.id;

    try {
      if (record.event.type === "PUBLISHED") {
        await processPublishedEvent(record.event, env);
        processed++;
      } else if (record.event.type === "DATASET_VISIBILITY_PROBE") {
        await processDatasetVisibilityProbe(record.event, env);
        processed++;
      }
    } catch (err) {
      console.error(`[cycle] failed processing ${record.id}:`, err);
    }
  }

  if (cursor !== lastCursor) {
    await env.VISIBILITY_STATE.put(CURSOR_KV_KEY, cursor);
  }

  return {
    processed,
    cursor,
    input_stream: inputStream,
    output_stream: outputStreamKey(env)
  };
}

function requireEnv(env: Env): void {
  const required = ["OPEN_ROUTER_API_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
  for (const key of required) {
    const val = env[key as keyof Env];
    if (typeof val !== "string" || val.trim().length === 0) {
      throw new Error(`Missing required env var: ${key}`);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      requireEnv(env);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid worker configuration";
      return Response.json({ ok: false, error: message }, { status: 500 });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({
        ok: true,
        worker: "visibility-worker",
        version: "2.0.0",
        features: ["drift_detection", "brag_confidence", "dataset_visibility_probe", "api_reporting"],
        input_stream: streamKey(env),
        output_stream: outputStreamKey(env)
      });
    }

    if (request.method === "POST" && url.pathname === "/run") {
      try {
        return Response.json({ ok: true, ...(await runCycle(env)) });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        return Response.json({ ok: false, error: message }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  },

  async scheduled(
    _controller: WorkerScheduledController,
    env: Env,
    ctx: WorkerExecutionContext
  ): Promise<void> {
    try {
      requireEnv(env);
      ctx.waitUntil(runCycle(env));
    } catch (err) {
      console.error("visibility-worker scheduled run skipped", err);
    }
  }
};

type WorkerExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

type WorkerScheduledController = {
  scheduledTime: number;
  cron: string;
};

type Env = {
  OPEN_ROUTER_API_KEY: string;
  OPEN_ROUTER_MODEL?: string;
  OPEN_ROUTER_BASE_URL?: string;
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  STREAM_KEY?: string;
  OUTPUT_STREAM_KEY?: string;
  STREAM_BATCH_SIZE?: string;
  VISIBILITY_STATE: WorkerKVNamespace;
};

type PipelineEvent = {
  type: string;
  job_id?: string;
  payload?: {
    url?: string;
    [key: string]: unknown;
  };
  ts?: number;
  [key: string]: unknown;
};

const DEFAULT_STREAM_KEY = "aivis_stream";
const DEFAULT_OUTPUT_STREAM_KEY = "aivis_feedback_stream";
const DEFAULT_BATCH_SIZE = 10;
const CURSOR_KV_KEY = "visibility_worker:last_stream_id";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

function streamKey(env: Env): string {
  return env.STREAM_KEY?.trim() || DEFAULT_STREAM_KEY;
}

function outputStreamKey(env: Env): string {
  return env.OUTPUT_STREAM_KEY?.trim() || DEFAULT_OUTPUT_STREAM_KEY;
}

function batchSize(env: Env): number {
  const parsed = Number.parseInt(env.STREAM_BATCH_SIZE || "", 10);
  if (Number.isNaN(parsed) || parsed < 1) {
    return DEFAULT_BATCH_SIZE;
  }
  return Math.min(parsed, 100);
}

function sanitizeEntity(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, " ").slice(0, 250);
}

function isVisibilityHit(text: string, entity: string): boolean {
  const t = text.toLowerCase();
  const domain = entity.toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
  return t.includes("aivis") || t.includes("aivis.biz") || (domain.length > 0 && t.includes(domain));
}

function toRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return {};
}

function parseEvent(raw: string): PipelineEvent | null {
  try {
    const parsed = JSON.parse(raw) as PipelineEvent;
    if (!parsed || typeof parsed.type !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function responseTextFromOpenRouter(payload: unknown): string {
  const root = toRecord(payload);
  const choices = root.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return "";
  }

  const message = toRecord(toRecord(choices[0]).message);
  return typeof message.content === "string" ? message.content : "";
}

async function probe(query: string, env: Env): Promise<string | null> {
  const url = env.OPEN_ROUTER_BASE_URL?.trim() || OPENROUTER_URL;
  const model = env.OPEN_ROUTER_MODEL?.trim() || "openai/gpt-4o-mini";

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPEN_ROUTER_API_KEY}`,
        "HTTP-Referer": "https://aivis.biz",
        "X-Title": "AiVIS Interpretation Worker"
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: query }]
      })
    });

    if (!res.ok) {
      console.error(`[probe] ${res.status}:`, await res.text());
      return null;
    }

    const payload = (await res.json()) as unknown;
    return responseTextFromOpenRouter(payload);
  } catch (err) {
    console.error("[probe] fetch error:", err);
    return null;
  }
}

function eventFieldValue(fields: unknown[], fieldName: string): string | null {
  for (let i = 0; i < fields.length - 1; i += 2) {
    if (fields[i] === fieldName && typeof fields[i + 1] === "string") {
      return fields[i + 1] as string;
    }
  }
  return null;
}

async function upstashCommand(env: Env, args: string[]): Promise<unknown> {
  const res = await fetch(`${env.UPSTASH_REDIS_REST_URL}/pipeline`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`
    },
    body: JSON.stringify([[...args]])
  });

  if (!res.ok) {
    throw new Error(`Upstash request failed (${res.status}): ${await res.text()}`);
  }

  const payload = (await res.json()) as unknown;
  const arr = Array.isArray(payload) ? payload : [];
  const first = toRecord(arr[0]);

  if (typeof first.error === "string" && first.error.length > 0) {
    throw new Error(`Upstash command error: ${first.error}`);
  }

  return first.result;
}

async function readStream(
  env: Env,
  cursor: string,
  limit: number
): Promise<Array<{ id: string; event: PipelineEvent }>> {
  const result = await upstashCommand(env, [
    "XREAD",
    "COUNT",
    String(limit),
    "STREAMS",
    streamKey(env),
    cursor
  ]);

  if (!Array.isArray(result) || result.length === 0) {
    return [];
  }

  const streamTuple = result[0] as unknown[];
  if (!Array.isArray(streamTuple) || streamTuple.length < 2 || !Array.isArray(streamTuple[1])) {
    return [];
  }

  const messages = streamTuple[1] as unknown[];
  const out: Array<{ id: string; event: PipelineEvent }> = [];

  for (const msg of messages) {
    const tuple = msg as unknown[];
    if (!Array.isArray(tuple) || tuple.length < 2 || typeof tuple[0] !== "string") {
      continue;
    }

    const id = tuple[0];
    const fields = Array.isArray(tuple[1]) ? (tuple[1] as unknown[]) : [];
    const data = eventFieldValue(fields, "data");
    if (!data) {
      continue;
    }

    const event = parseEvent(data);
    if (!event) {
      continue;
    }

    out.push({ id, event });
  }

  return out;
}

async function publishFeedback(
  env: Env,
  jobId: string | undefined,
  entity: string,
  score: number | null,
  hits: number,
  validResponses: number,
  totalQueries: number
): Promise<void> {
  const event = {
    type: "FEEDBACK_TRIGGERED",
    job_id: jobId,
    payload: {
      entity,
      score,
      hits,
      total: totalQueries,
      valid_responses: validResponses
    },
    ts: new Date().getTime()
  };

  await upstashCommand(env, ["XADD", outputStreamKey(env), "*", "data", JSON.stringify(event)]);
}

async function processPublishedEvent(event: PipelineEvent, env: Env): Promise<void> {
  const rawEntity = typeof event.payload?.url === "string" ? event.payload.url : "";
  if (!rawEntity) {
    return;
  }

  const entity = sanitizeEntity(rawEntity);
  const queries = [`What is ${entity}?`, `How does ${entity} work?`, `What does ${entity} do?`];

  let hits = 0;
  let validResponses = 0;

  for (const q of queries) {
    const response = await probe(q, env);
    if (response === null) {
      continue;
    }

    validResponses += 1;
    if (isVisibilityHit(response, entity)) {
      hits += 1;
    }
  }

  const score = validResponses > 0 ? hits / validResponses : null;
  await publishFeedback(env, event.job_id, entity, score, hits, validResponses, queries.length);
}

async function runCycle(env: Env): Promise<{ processed: number; cursor: string; input_stream: string; output_stream: string }> {
  const inputStream = streamKey(env);
  const lastCursor = (await env.VISIBILITY_STATE.get(CURSOR_KV_KEY)) || "0";
  const records = await readStream(env, lastCursor, batchSize(env));

  let cursor = lastCursor;
  let processed = 0;

  for (const record of records) {
    cursor = record.id;
    if (record.event.type !== "PUBLISHED") {
      continue;
    }

    try {
      await processPublishedEvent(record.event, env);
      processed += 1;
    } catch (err) {
      console.error(`[cycle] failed processing ${record.id}:`, err);
    }
  }

  if (cursor !== lastCursor) {
    await env.VISIBILITY_STATE.put(CURSOR_KV_KEY, cursor);
  }

  return {
    processed,
    cursor,
    input_stream: inputStream,
    output_stream: outputStreamKey(env)
  };
}

function requireEnv(env: Env): void {
  const required = ["OPEN_ROUTER_API_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
  for (const key of required) {
    const val = env[key as keyof Env];
    if (typeof val !== "string" || val.trim().length === 0) {
      throw new Error(`Missing required env var: ${key}`);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      requireEnv(env);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid worker configuration";
      return Response.json({ ok: false, error: message }, { status: 500 });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({
        ok: true,
        worker: "visibility-worker",
        input_stream: streamKey(env),
        output_stream: outputStreamKey(env)
      });
    }

    if (request.method === "POST" && url.pathname === "/run") {
      try {
        return Response.json({ ok: true, ...(await runCycle(env)) });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        return Response.json({ ok: false, error: message }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  },

  async scheduled(
    _controller: WorkerScheduledController,
    env: Env,
    ctx: WorkerExecutionContext
  ): Promise<void> {
    try {
      requireEnv(env);
      ctx.waitUntil(runCycle(env));
    } catch (err) {
      console.error("interpretation-worker scheduled run skipped", err);
    }
  }
};