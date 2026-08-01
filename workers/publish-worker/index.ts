/**
 * publish-worker, AiVIS Cite Ledger Citation Engine: Stage 5, Persistence & Brand Protection
 *
 * Consumes PAGE_GENERATED from aivis_stream.
 * Persists remediation results to Supabase via server REST API (avoids direct DB access).
 * Submits brand entity URLs to Cloudflare Brand Protection API for monitoring.
 * Emits PUBLISHED with DB record IDs and brand protection status.
 *
 * Security:
 *   - SERVER_API_URL + SERVER_API_SECRET for internal service auth
 *   - CF_API_TOKEN + CF_ACCOUNT_ID for brand protection (never logged)
 *   - userId + scanId enforced (multitenancy)
 *   - DB writes scoped to user_id always
 */
import { Redis } from "ioredis";
import { handleDeliveryFailure, registerShutdownHandlers } from "../shared/deadLetter.js";

// ── Config ────────────────────────────────────────────────────────────────────
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const STREAM_KEY = process.env.STREAM_KEY || "aivis_stream";
const CONSUMER_GROUP = "workers-publish";
const CONSUMER_ID = `publish-${process.env.HOSTNAME || "local"}-${process.pid}`;

// Internal server API for DB writes (avoids coupling workers directly to PG)
const SERVER_API_URL = process.env.SERVER_API_URL || process.env.INTERNAL_API_URL || "http://app:3000";
const SERVER_API_SECRET = process.env.INTERNAL_API_SECRET || process.env.WORKER_SECRET || "";

// Cloudflare Brand Protection
const CF_API_TOKEN = process.env.CF_API_TOKEN || "";
const CF_ACCOUNT_ID = process.env.CF_ACCOUNT_ID || "";

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
registerShutdownHandlers(redis, 'publish-worker');

// ── Internal API client ────────────────────────────────────────────────────────
async function callInternalAPI(
  path: string,
  body: unknown,
): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  if (!SERVER_API_SECRET) {
    console.warn("[publish-worker] INTERNAL_API_SECRET not set, DB writes disabled");
    return { ok: false, error: "no_secret" };
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`${SERVER_API_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Worker-Secret": SERVER_API_SECRET,
        "X-Worker-ID": CONSUMER_ID,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `http_${res.status}: ${text.slice(0, 100)}` };
    }
    const data = await res.json().catch(() => null);
    return { ok: true, data };
  } catch (e: unknown) {
    clearTimeout(t);
    return { ok: false, error: (e as Error).message.slice(0, 100) };
  }
}

// ── Cloudflare Brand Protection ───────────────────────────────────────────────
interface BrandProtectionResult {
  submitted: boolean;
  urls: string[];
  error?: string;
}

async function submitBrandProtection(
  entity: string,
  url: string,
  userId: string,
): Promise<BrandProtectionResult> {
  if (!CF_API_TOKEN || !CF_ACCOUNT_ID) {
    return { submitted: false, urls: [], error: "no_cf_credentials" };
  }

  // Cloudflare Brand Protection: register the entity domain for phishing/impersonation monitoring
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/brand-protection/submit`;
  const urlsToProtect = [url];

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12_000);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CF_API_TOKEN}`,
      },
      body: JSON.stringify({
        urls: urlsToProtect,
        tags: [`aivis-scan`, `entity:${entity.slice(0, 50)}`, `user:${userId}`],
      }),
      signal: ctrl.signal,
    });
    clearTimeout(t);

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { submitted: false, urls: [], error: `cf_${res.status}: ${txt.slice(0, 80)}` };
    }

    return { submitted: true, urls: urlsToProtect };
  } catch (e: unknown) {
    clearTimeout(t);
    return { submitted: false, urls: [], error: (e as Error).message.slice(0, 80) };
  }
}

// ── Core processing ────────────────────────────────────────────────────────────
async function processEvent(event: Record<string, unknown>): Promise<void> {
  const p = (event.payload as Record<string, unknown>) ?? {};
  const userId = String(p.userId ?? "");
  const scanId = String(p.scanId ?? "");
  const tier = String(p.tier ?? "observer");
  const url = String(p.url ?? "");
  const entity = String(p.entity ?? "");
  const pages = (p.pages as Record<string, unknown>[] | undefined) ?? [];

  if (!userId || !scanId) {
    console.warn("[publish-worker] missing userId/scanId, dropping");
    return;
  }

  const dbRowIds: string[] = [];
  const errors: string[] = [];

  // Persist remediation pages via internal API (bulk send matches server contract)
  if (pages.length === 0) {
    console.warn(`[publish-worker] scanId=${scanId} userId=${userId}, no remediation pages to persist`);
  }
  const remediationPages = pages.map((page) => ({
    gap_query: page.gap_query,
    faq_items: page.faq_items,
    defined_term_schema: page.defined_term_schema,
    faq_page_schema: page.faq_page_schema,
    estimated_lift: page.estimated_lift,
    priority: page.priority,
  }));
  const publishResult = await callInternalAPI("/api/internal/worker/publish-page", {
    userId,
    scanId,
    url,
    remediationPages,
  });
  if (publishResult.ok && publishResult.data) {
    const stored = Number((publishResult.data as Record<string, unknown>).stored ?? 0);
    if (stored === 0 && pages.length > 0) {
      console.error(`[publish-worker] scanId=${scanId}, server stored 0 pages despite ${pages.length} sent`);
    }
    const rowId = String((publishResult.data as Record<string, unknown>).id ?? "");
    if (rowId) dbRowIds.push(rowId);
  } else if (publishResult.error) {
    errors.push(publishResult.error);
  }
  // Legacy per-page loop block replaced above; for compatibility keep dbRowIds/errors populated
  for (const _page of []) {  // no-op, loop removed, keeping variable refs valid
    const result = { ok: false, data: null, error: null };
    if (result.ok && result.data) {
      const rowId = String((result.data as Record<string, unknown>).id ?? "");
      if (rowId) dbRowIds.push(rowId);
    } else if (result.error) {
      errors.push(result.error);
    }
  }

    if (result.ok && result.data) {
      const rowId = String((result.data as Record<string, unknown>).id ?? "");
      if (rowId) dbRowIds.push(rowId);
    } else if (result.error) {
      errors.push(result.error);
    }
  }

  // Write brand mention record (entityName matches server contract)
  const mentionResult = await callInternalAPI("/api/internal/worker/brand-mention", {
    userId,
    scanId,
    url,
    entityName: entity,
    pages_count: pages.length,
    total_estimated_lift: p.total_estimated_lift,
  });

  // Submit to CF Brand Protection (non-blocking)
  const brandProtection = await submitBrandProtection(entity, url, userId);

  const payload = {
    url,
    userId,
    scanId,
    tier,
    entity,
    pages_count: pages.length,
    db_row_ids: dbRowIds,
    db_errors: errors,
    brand_protection: brandProtection,
    mention_recorded: mentionResult.ok,
    publishedAt: new Date().toISOString(),
  };

  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify({
    id: crypto.randomUUID(),
    job_id: event.job_id,
    type: "PUBLISHED",
    payload,
    ts: new Date().getTime(),
  }));

  console.log(
    `[publish-worker] PUBLISHED scanId=${scanId} pages=${pages.length} ` +
    `dbRows=${dbRowIds.length} cfProtected=${brandProtection.submitted} errors=${errors.length}`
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

  if (event.type !== "PAGE_GENERATED") { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }

  try {
    await processEvent(event);
    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId);
  } catch (e: unknown) {
    await handleDeliveryFailure(redis, {
      stream: STREAM_KEY, group: CONSUMER_GROUP, msgId,
      workerName: 'publish-worker',
      eventType: String(event.type ?? 'unknown'),
      rawPayload: fields[idx + 1] ?? '',
      error: (e as Error).message ?? String(e),
    });
  }
}

async function run(): Promise<never> {
  await ensureGroup();
  console.log(`[publish-worker] consumer=${CONSUMER_ID} cfAvailable=${CF_API_TOKEN.length > 0}`);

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
      else { console.error("[publish-worker] loop error:", msg); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
}

run().catch(err => { console.error("[publish-worker] fatal:", err); process.exit(1); });


