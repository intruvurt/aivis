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
  OPENROUTER_API_KEY: string;
  OPEN_ROUTER_MODEL?: string;
  OPEN_ROUTER_BASE_URL?: string;
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  STREAM_KEY?: string;
  OUTPUT_STREAM_KEY?: string;
  STREAM_BATCH_SIZE?: string;
  EMBEDDING_MODEL?: string;
  AI?: {
    run(model: string, input: { text: string | string[] }): Promise<{ data?: number[][]; shape?: number[] }>;
  };
  VISIBILITY_STATE: WorkerKVNamespace;
  /** Optional: AiVIS Cite Ledger server URL for direct dataset visibility posting */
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
  adwin_drift_index?: number;
  semantic_drift_index?: number;
  drift_type?: 'none' | 'abrupt' | 'gradual';
  adwin_window_size?: number;
  adwin_mean?: number;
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
const ADWIN_STATE_PREFIX = "adwin:";
const SEMANTIC_STATE_PREFIX = "semantic:";

function openRouterModel(env: Env): string {
  const model = env.OPEN_ROUTER_MODEL?.trim();
  if (!model) {
    throw new Error("Missing required env var: OPEN_ROUTER_MODEL");
  }
  return model;
}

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

function visibilityAliases(entity: string): string[] {
  const normalized = entity
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");

  const domain = normalized.split("/")[0];
  const hostnameWithoutTld = domain.replace(/\.[a-z]{2,}$/i, "");

  return [...new Set(
    [normalized, domain, hostnameWithoutTld].filter(alias => alias.length >= 3)
  )];
}

function isVisibilityHit(text: string, entity: string): boolean {
  const haystack = text.toLowerCase();
  return visibilityAliases(entity).some(alias => haystack.includes(alias));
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

function tokenVector(text: string): number[] {
  const tokens = text.toLowerCase().replace(/[^a-z0-9\s.-]/g, " ").split(/\s+/).filter(Boolean);
  return tokens.map((token) => {
    let hash = 0;
    for (let i = 0; i < token.length; i += 1) {
      hash = (hash * 31 + token.charCodeAt(i)) >>> 0;
    }
    return (hash % 1000) / 1000;
  }).slice(0, 64);
}

function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const size = Math.min(left.length, right.length);
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let i = 0; i < size; i += 1) {
    dot += left[i] * right[i];
    leftMagnitude += left[i] * left[i];
    rightMagnitude += right[i] * right[i];
  }
  const denominator = Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude);
  return denominator === 0 ? 0 : dot / denominator;
}

async function loadJsonState<T>(env: Env, key: string): Promise<T | null> {
  const raw = await env.VISIBILITY_STATE.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function saveJsonState(env: Env, key: string, value: unknown): Promise<void> {
  await env.VISIBILITY_STATE.put(key, JSON.stringify(value));
}

const MAX_ADWIN_WINDOW = 500;

async function computeAdwinDrift(env: Env, entityKey: string, citationRate: number): Promise<{
  driftDetected: boolean;
  windowSize: number;
  mean: number;
  driftType: 'none' | 'abrupt' | 'gradual';
}> {
  const stateKey = `${ADWIN_STATE_PREFIX}${entityKey}`;
  const state = await loadJsonState<{ delta?: number; minWindowSize?: number; window?: number[] }>(env, stateKey);
  const window = Array.isArray(state?.window) ? state.window.filter((value) => Number.isFinite(value)) : [];
  const delta = Number(state?.delta || 0.002);
  const minWindowSize = Math.max(5, Number(state?.minWindowSize || 10));
  const clamped = Math.max(0, Math.min(1, citationRate));

  window.push(clamped);
  if (window.length > MAX_ADWIN_WINDOW) {
    window.splice(0, window.length - MAX_ADWIN_WINDOW);
  }
  const total = window.reduce((sum, value) => sum + value, 0);
  let driftDetected = false;
  let driftType: 'none' | 'abrupt' | 'gradual' = 'none';

  if (window.length >= minWindowSize * 2) {
    for (let cut = minWindowSize; cut <= window.length - minWindowSize; cut += 1) {
      const left = window.slice(0, cut);
      const right = window.slice(cut);
      const meanLeft = left.reduce((sum, value) => sum + value, 0) / left.length;
      const meanRight = right.reduce((sum, value) => sum + value, 0) / right.length;
      const diff = Math.abs(meanLeft - meanRight);
      const m = Math.max(left.length, right.length);
      const epsilon = Math.sqrt((1 / (2 * m)) * Math.log(4 / delta));

      if (diff > epsilon) {
        driftDetected = true;
        driftType = diff > 0.25 ? 'abrupt' : 'gradual';
        const trimmed = window.slice(Math.floor(window.length / 2));
        await saveJsonState(env, stateKey, { delta, minWindowSize, window: trimmed });
        return {
          driftDetected,
          windowSize: trimmed.length,
          mean: trimmed.length > 0 ? trimmed.reduce((sum, value) => sum + value, 0) / trimmed.length : 0,
          driftType,
        };
      }
    }
  }

  await saveJsonState(env, stateKey, { delta, minWindowSize, window });

  return {
    driftDetected,
    windowSize: window.length,
    mean: window.length > 0 ? total / window.length : 0,
    driftType,
  };
}

async function computeSemanticDrift(env: Env, entityKey: string, currentFingerprint: string): Promise<number> {
  const stateKey = `${SEMANTIC_STATE_PREFIX}${entityKey}`;
  const baseline = await loadJsonState<{ fingerprint?: string; embedding?: number[] }>(env, stateKey);
  const embeddingModel = env.EMBEDDING_MODEL?.trim() || "@cf/google/embeddinggemma-300m";
  const currentEmbedding = await (async () => {
    if (!env.AI?.run) {
      return tokenVector(currentFingerprint);
    }

    try {
      const result = await env.AI.run(embeddingModel, { text: currentFingerprint });
      const vector = result?.data?.[0];
      if (Array.isArray(vector) && vector.length > 0) {
        return vector.map((value) => Number(value) || 0).slice(0, 1024);
      }
    } catch {
      // fall back to deterministic lexical vector below
    }

    return tokenVector(currentFingerprint);
  })();

  if (!baseline?.fingerprint) {
    await saveJsonState(env, stateKey, {
      fingerprint: currentFingerprint,
      embedding: currentEmbedding,
    });
    return 0;
  }

  const lexicalDrift = 1 - overlapScore(baseline.fingerprint, currentFingerprint);
  const hasRealEmbedding = (baseline.embedding?.length ?? 0) > 0 && currentEmbedding.length > 0;
  const semanticDistance = hasRealEmbedding
    ? 1 - Math.max(-1, Math.min(1, cosineSimilarity(baseline.embedding!, currentEmbedding)))
    : lexicalDrift;
  const combined = Math.max(0, Math.min(1, lexicalDrift * 0.55 + semanticDistance * 0.45));

  await saveJsonState(env, stateKey, {
    fingerprint: currentFingerprint,
    embedding: currentEmbedding,
  });

  return Math.round(combined * 100) / 100;
}

/** Drift index = 1 − overlap(baseline, current). 0 = no drift, 1 = total drift */
async function computeDrift(env: Env, entityKey: string, currentFingerprint: string): Promise<number> {
  const kvKey = `${BASELINE_KV_PREFIX}${entityKey}`;
  const baseline = await env.VISIBILITY_STATE.get(kvKey);
  if (!baseline) {
    // First observation, store baseline, drift = 0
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
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const res = await fetch(
      env.OPEN_ROUTER_BASE_URL?.trim() || OPENROUTER_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
          "HTTP-Referer": "https://aivis.biz",
          "X-Title": "AiVIS Cite Ledger Visibility Worker",
        },
        body: JSON.stringify({
          model: openRouterModel(env),
          messages: [{ role: "user", content: query.slice(0, 1_000) }],
          max_tokens: 500,
          temperature: 0,
        }),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      console.error(`[probe] OpenRouter returned ${res.status}`);
      return null;
    }

    return responseTextFromOpenRouter(await res.json());
  } catch (error) {
    console.error("[probe] request failed", error);
    return null;
  } finally {
    clearTimeout(timeout);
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
      adwin_drift_index: result.adwin_drift_index,
      semantic_drift_index: result.semantic_drift_index,
      drift_type: result.drift_type,
      adwin_window_size: result.adwin_window_size,
      adwin_mean: result.adwin_mean,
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

/** POST visibility observation directly to AiVIS Cite Ledger server API (if configured) */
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
    adwinWindowSize: result.adwin_window_size,
    adwinMean: result.adwin_mean,
    lastAdwinDriftAt: result.drift_type && result.drift_type !== 'none' ? new Date().toISOString() : undefined,
    driftType: result.drift_type,
    semanticDriftIndex: result.semantic_drift_index,
    bragConfidence: result.brag_confidence,
    querySource: result.entity,
    url: result.entity,
    modelId: openRouterModel(env),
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
      const responseText = await res.text();
      throw new Error(
        `Visibility API failed (${res.status}): ${responseText.slice(0, 500)}`,
      );
    }
  } catch (err) {
    console.error("[visibility-worker] API post error:", err);
    throw err;
  }
}

async function runVisibilityProbe(entity: string, env: Env, queryOverride?: string): Promise<VisibilityResult> {
  const queries = queryOverride?.trim().length
    ? [queryOverride.trim()]
    : [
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
  const model = openRouterModel(env).replace(/[^a-z0-9]/gi, "_");
  const queryScope = queries.join("|").replace(/[^a-z0-9|]/gi, "_").slice(0, 120);
  const scopedKey = `${entityKey}__${model}__${queryScope}`;
  const driftIndex = await computeDrift(env, scopedKey, combinedFingerprint);
  const adwinStats = await computeAdwinDrift(env, scopedKey, score ?? 0);
  const semanticDriftIndex = await computeSemanticDrift(env, scopedKey, combinedFingerprint);
  const adwinDriftIndex = adwinStats.driftDetected ? Math.max(driftIndex, 1 - adwinStats.mean) : 1 - adwinStats.mean;

  return {
    entity,
    score,
    brag_confidence: bragConfidence,
    drift_index: Math.round(((driftIndex * 0.4) + (adwinDriftIndex * 0.35) + (semanticDriftIndex * 0.25)) * 100) / 100,
    adwin_drift_index: Math.round(adwinDriftIndex * 100) / 100,
    semantic_drift_index: semanticDriftIndex,
    drift_type: adwinStats.driftType,
    adwin_window_size: adwinStats.windowSize,
    adwin_mean: Math.round(adwinStats.mean * 100) / 100,
    hits,
    valid_responses: validResponses,
    total_queries: queries.length,
    query_results: queryResults,
  };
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

  const queryOverride = typeof event.payload?.query === "string" ? event.payload.query : undefined;
  const result = await runVisibilityProbe(entity, env, queryOverride);
  await publishFeedback(env, event.job_id, result, datasetEntryId, userId);

  // If dataset entry context is available, POST directly to AiVIS Cite Ledger API
  if (datasetEntryId && userId) {
    await postVisibilityToAPI(env, result, datasetEntryId, userId, vertical, event.job_id);
  }
}

async function processDatasetVisibilityProbe(event: PipelineEvent, env: Env): Promise<void> {
  // Explicit dataset probe event, same as PUBLISHED but always posts to API
  const rawEntity = typeof event.payload?.url === "string" ? event.payload.url : "";
  const datasetEntryId = typeof event.payload?.dataset_entry_id === "string" ? event.payload.dataset_entry_id : undefined;
  const userId = typeof event.payload?.user_id === "string" ? event.payload.user_id : undefined;
  const vertical = typeof event.payload?.vertical === "string" ? event.payload.vertical : undefined;

  if (!rawEntity || !datasetEntryId || !userId) return;

  const entity = sanitizeEntity(rawEntity);
  const queryOverride = typeof event.payload?.query === "string" ? event.payload.query : undefined;
  const result = await runVisibilityProbe(entity, env, queryOverride);
  await publishFeedback(env, event.job_id, result, datasetEntryId, userId);
  await postVisibilityToAPI(env, result, datasetEntryId, userId, vertical, event.job_id);
}

async function runCycle(env: Env): Promise<{ processed: number; cursor: string; input_stream: string; output_stream: string }> {
  const inputStream = streamKey(env);
  const lastCursor = (await env.VISIBILITY_STATE.get(CURSOR_KV_KEY));

  if (!lastCursor) {
    await env.VISIBILITY_STATE.put(CURSOR_KV_KEY, "$");
    return {
      processed: 0,
      cursor: "$",
      input_stream: inputStream,
      output_stream: outputStreamKey(env),
    };
  }

  const records = await readStream(env, lastCursor, batchSize(env));

  let cursor = lastCursor;
  let processed = 0;

  for (const record of records) {
    try {
      if (record.event.type === "PUBLISHED") {
        await processPublishedEvent(record.event, env);
        processed++;
      } else if (record.event.type === "DATASET_VISIBILITY_PROBE") {
        await processDatasetVisibilityProbe(record.event, env);
        processed++;
      }

      cursor = record.id;
      await env.VISIBILITY_STATE.put(CURSOR_KV_KEY, cursor);
    } catch (err) {
      console.error(`[cycle] failed processing ${record.id}:`, err);
      break;
    }
  }

  return {
    processed,
    cursor,
    input_stream: inputStream,
    output_stream: outputStreamKey(env)
  };
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let result = 0;
  for (let i = 0; i < left.length; i += 1) {
    result |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return result === 0;
}

function isAuthorized(request: Request, env: Env): boolean {
  const configuredKey = env.AIVIS_SERVICE_KEY?.trim();
  const suppliedKey = request.headers.get("X-Service-Key")?.trim();
  return Boolean(
    configuredKey &&
    suppliedKey &&
    constantTimeEqual(suppliedKey, configuredKey),
  );
}

function requireEnv(env: Env): void {
  const required = ["OPENROUTER_API_KEY", "OPEN_ROUTER_MODEL", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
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
      const message = err instanceof Error ? err.message : 'Invalid worker configuration';
      return new Response(JSON.stringify({ ok: false, error: "worker_configuration_unavailable", detail: message }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      const origin = request.headers.get('Origin') || '';
      const allowedOrigins = ['https://aivis.biz', 'https://api.aivis.biz'];
      const allowOrigin = allowedOrigins.includes(origin) ? origin : '';

      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': allowOrigin,
          'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Service-Key',
        },
      });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      return new Response(JSON.stringify({
        ok: true,
        worker: 'visibility-worker',
        version: '2.0.0',
        features: ['drift_detection', 'brag_confidence', 'dataset_visibility_probe', 'api_reporting'],
        input_stream: streamKey(env),
        output_stream: outputStreamKey(env),
      }), { headers: { 'Content-Type': 'application/json' } });
    }

    if (request.method === 'POST' && url.pathname === '/run') {
      if (!isAuthorized(request, env)) {
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      try {
        return new Response(JSON.stringify({ ok: true, ...(await runCycle(env)) }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        return new Response(JSON.stringify({ ok: false, error: message }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response('Not found', { status: 404 });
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
