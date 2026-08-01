/**
 * feedback-loop-worker, AiVIS Cite Ledger Citation Engine: Stage 6, Analytics & Velocity
 *
 * Consumes PUBLISHED from aivis_stream.
 * Tracks citation feedback events in PostHog for behavioral analytics.
 * Computes citation velocity: current citation_rate vs prior scan for same URL+user.
 * Schedules automatic re-scan if citation rate decays below threshold.
 * Emits FEEDBACK_TRIGGERED with velocity metrics and rescan schedule flag.
 *
 * Security:
 *   - POSTHOG_API_KEY read from env only (must start with phx_ or phis_)
 *   - userId as PostHog distinctId (never email or PII in event properties)
 *   - All Redis keys namespaced by userId+url hash
 */
import { Redis } from "ioredis";
import { handleDeliveryFailure, registerShutdownHandlers } from "../shared/deadLetter.js";
import * as crypto from "crypto";

// ── Config ────────────────────────────────────────────────────────────────────
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const STREAM_KEY = process.env.STREAM_KEY || "aivis_stream";
const CONSUMER_GROUP = "workers-feedback";
const CONSUMER_ID = `feedback-${process.env.HOSTNAME || "local"}-${process.pid}`;

const POSTHOG_API_KEY = process.env.POSTHOG_API_KEY || "";
const POSTHOG_HOST = process.env.POSTHOG_API_ENDPOINT || "https://app.posthog.com";
const POSTHOG_CAPTURE_URL = `${POSTHOG_HOST}/capture/`;

// Citation rate below this triggers auto-rescan scheduling
const RESCAN_THRESHOLD = 0.25;
// Velocity key TTL: 90 days (keep prior scan for comparison)
const VELOCITY_TTL_SECONDS = 90 * 24 * 3600;

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
registerShutdownHandlers(redis, 'feedback-loop-worker');

// ── PostHog event capture ─────────────────────────────────────────────────────
async function trackPostHogEvent(
  distinctId: string,
  eventName: string,
  properties: Record<string, unknown>,
): Promise<void> {
  // Validate key format: PostHog personal API keys start with phx_ or phis_
  if (!POSTHOG_API_KEY || (!POSTHOG_API_KEY.startsWith("phx_") && !POSTHOG_API_KEY.startsWith("phis_"))) {
    return; // silently skip, not an error, just unconfigured
  }

  const payload = {
    api_key: POSTHOG_API_KEY,
    event: eventName,
    distinct_id: distinctId,
    properties: {
      ...properties,
      $lib: "aivis-feedback-loop-worker",
      $lib_version: "1.0.0",
    },
    timestamp: new Date().toISOString(),
  };

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8_000);

  try {
    await fetch(POSTHOG_CAPTURE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    // Fire-and-forget: don't await response body
  } catch {
    // Non-fatal: analytics failure never blocks the pipeline
  } finally { clearTimeout(t); }
}

// ── Velocity computation ──────────────────────────────────────────────────────
function makeVelocityKey(userId: string, url: string): string {
  const hash = crypto.createHash("sha256").update(`${userId}:${url}`).digest("hex").slice(0, 16);
  return `velocity:${hash}`;
}

interface VelocityData {
  citation_rate: number;
  scanId: string;
  recordedAt: string;
}

async function getLastCitationRate(userId: string, url: string): Promise<VelocityData | null> {
  const key = makeVelocityKey(userId, url);
  const raw = await redis.get(key);
  if (!raw) return null;
  try { return JSON.parse(raw) as VelocityData; }
  catch { return null; }
}

async function saveCurrentCitationRate(
  userId: string,
  url: string,
  rate: number,
  scanId: string,
): Promise<void> {
  const key = makeVelocityKey(userId, url);
  const data: VelocityData = { citation_rate: rate, scanId, recordedAt: new Date().toISOString() };
  await redis.setex(key, VELOCITY_TTL_SECONDS, JSON.stringify(data));
}

async function scheduleRescan(userId: string, url: string, scanId: string): Promise<void> {
  // Write a rescan job key that the BIX scheduler can pick up
  const key = `rescan:scheduled:${userId}:${crypto.createHash("md5").update(url).digest("hex").slice(0, 8)}`;
  const payload = { userId, url, reason: "citation_decay", triggeredByScanId: scanId, scheduledAt: new Date().toISOString() };
  await redis.setex(key, 86_400, JSON.stringify(payload)); // 24h TTL
  console.log(`[feedback-worker] scheduled rescan for userId=${userId}`);
}

// ── Core processing ────────────────────────────────────────────────────────────
async function processEvent(event: Record<string, unknown>): Promise<void> {
  const p = (event.payload as Record<string, unknown>) ?? {};
  const userId = String(p.userId ?? "");
  const scanId = String(p.scanId ?? "");
  const tier = String(p.tier ?? "observer");
  const url = String(p.url ?? "");
  const entity = String(p.entity ?? "");
  const pagesCount = Number(p.pages_count ?? 0);
  const upstreamDriftIndex = Number(p.drift_index ?? 0);
  const upstreamAdwinDriftIndex = Number(p.adwin_drift_index ?? upstreamDriftIndex);
  const upstreamSemanticDriftIndex = Number(p.semantic_drift_index ?? 0);
  const upstreamDriftType = String(p.drift_type ?? "none");

  if (!userId || !scanId) {
    console.warn("[feedback-worker] missing userId/scanId, dropping");
    return;
  }

  // Read current citation rate from the gap analysis (carried through publish)
  // The publish-worker doesn't carry citation_rate, we need it from the gap stage.
  // Use a look-ahead from a side channel key set by gap-worker.
  const citationRateKey = `gap:rate:${scanId}`;
  const citationRateRaw = await redis.get(citationRateKey);
  const citationRate = Number(
    p.citation_rate ??
    p.score ??
    (citationRateRaw ? Number(citationRateRaw) : 0)
  );

  // Compute velocity (delta vs prior scan for same URL+user)
  const prior = await getLastCitationRate(userId, url);
  const weeklyDelta = prior ? citationRate - prior.citation_rate : null;
  const isDecaying = prior !== null && citationRate < prior.citation_rate;
  const belowThreshold = citationRate < RESCAN_THRESHOLD;
  const combinedDriftIndex = Math.max(
    0,
    Math.min(
      1,
      (upstreamDriftIndex * 0.4) + (upstreamAdwinDriftIndex * 0.35) + (upstreamSemanticDriftIndex * 0.25)
    )
  );

  // Save current rate for next comparison
  await saveCurrentCitationRate(userId, url, citationRate, scanId);

  // Schedule rescan if below threshold or decaying significantly
  const rescanScheduled = belowThreshold || (isDecaying && weeklyDelta !== null && weeklyDelta < -0.1);
  if (rescanScheduled) {
    await scheduleRescan(userId, url, scanId);
  }

  // Track in PostHog (userId as distinct_id, no PII)
  await trackPostHogEvent(userId, "citation_feedback", {
    scan_id: scanId,
    url: url.replace(/\?.*/, ""), // strip query params from analytics
    entity,
    tier,
    citation_rate: citationRate,
    weekly_delta: weeklyDelta,
    is_decaying: isDecaying,
    rescan_scheduled: rescanScheduled,
    pages_generated: pagesCount,
  });

  const payload = {
    url,
    userId,
    scanId,
    tier,
    entity,
    citation_rate: citationRate,
    drift_index: combinedDriftIndex,
    adwin_drift_index: upstreamAdwinDriftIndex,
    semantic_drift_index: upstreamSemanticDriftIndex,
    drift_type: upstreamDriftType,
    weekly_delta: weeklyDelta,
    is_decaying: isDecaying,
    rescan_scheduled: rescanScheduled,
    posthog_tracked: POSTHOG_API_KEY.length > 0,
    completedAt: new Date().toISOString(),
  };

  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify({
    id: crypto.randomUUID(),
    job_id: event.job_id,
    type: "FEEDBACK_TRIGGERED",
    payload,
    ts: new Date().getTime(),
  }));

  console.log(
    `[feedback-worker] FEEDBACK_TRIGGERED scanId=${scanId} rate=${(citationRate * 100).toFixed(1)}% ` +
    `delta=${weeklyDelta !== null ? (weeklyDelta * 100).toFixed(1) + "%" : "first-scan"} ` +
    `rescan=${rescanScheduled}`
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

  if (event.type !== "PUBLISHED") { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }

  try {
    await processEvent(event);
    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId);
  } catch (e: unknown) {
    await handleDeliveryFailure(redis, {
      stream: STREAM_KEY, group: CONSUMER_GROUP, msgId,
      workerName: 'feedback-loop-worker',
      eventType: String(event.type ?? 'unknown'),
      rawPayload: fields[idx + 1] ?? '',
      error: (e as Error).message ?? String(e),
    });
  }
}

async function run(): Promise<never> {
  await ensureGroup();
  console.log(
    `[feedback-worker] consumer=${CONSUMER_ID} posthogAvailable=${POSTHOG_API_KEY.length > 0}`
  );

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
      else { console.error("[feedback-worker] loop error:", msg); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
}

run().catch(err => { console.error("[feedback-worker] fatal:", err); process.exit(1); });


