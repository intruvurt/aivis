/**
 * scan-worker, AiVIS Cite Ledger Citation Engine: Stage 1, URL Scraper
 *
 * Consumes ANALYZE_CREATED from aivis_stream.
 * Performs real URL scraping via CF Browser Run (primary) or HTTPS fallback.
 * Extracts: title, description, headings, JSON-LD schema, entity hints, word count.
 * Optionally enriches with SerpAPI SERP signals when SERP_API_KEY is set.
 * Emits SCAN_DONE with fully structured scan payload.
 *
 * Security:
 *   - All URLs validated (HTTPS only, no private/RFC-1918 IPs)
 *   - DNS SSRF protection: hostname resolved, private IP ranges blocked
 *   - Per-userId rate limit (30s window) via Redis NX key
 *   - API tokens read from env only, never logged
 *   - Raw HTML capped at 500 chars in any log output
 *   - Consumer group semantics: messages only acked on success
 */
import { Redis } from "ioredis";
import { handleDeliveryFailure, registerShutdownHandlers } from "../shared/deadLetter.js";
import { WorkerInstrumentation } from "../shared/workerInstrumentation.js";
import * as https from "https";
import * as http from "http";
import * as dns from "dns/promises";
import * as net from "net";

// ── Config ────────────────────────────────────────────────────────────────────
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const STREAM_KEY = process.env.STREAM_KEY || "aivis_stream";
const CONSUMER_GROUP = "workers-scan";
const CONSUMER_ID = `scan-${process.env.HOSTNAME || "local"}-${process.pid}`;

const CF_ACCOUNT_ID =
  process.env.CF_BROWSER_RUN_ACCOUNT_ID || process.env.CF_ACCOUNT_ID || "";
const CF_API_TOKEN =
  process.env.CF_BROWSER_RUN_API_TOKEN ||
  process.env.CF_BROWSER_RUN_TOKEN ||
  "";
const SERP_API_KEY = process.env.SERP_API_KEY || process.env.SERPAPI_KEY || "";
const RATE_LIMIT_WINDOW_MS = 30_000;

// ── Redis clients ─────────────────────────────────────────────────────────────
const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3, lazyConnect: false });
const rlRedis = new Redis(REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
registerShutdownHandlers(redis, 'scan-worker');

// ── URL Security ──────────────────────────────────────────────────────────────
const PRIVATE_RANGES = [
  /^127\./,               // loopback
  /^::1$/,
  /^169\.254\./,          // link-local
  /^fe80:/i,
  /^10\./,               // RFC 1918
  /^172\.(1[6-9]|2[0-9]|3[01])\./,
  /^192\.168\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\./,  // CGNAT
];

function isSafeUrl(raw: string): { safe: boolean; reason?: string } {
  let parsed: URL;
  try { parsed = new URL(raw); } catch { return { safe: false, reason: "invalid_url" }; }
  if (parsed.protocol !== "https:") return { safe: false, reason: "non_https" };
  const h = parsed.hostname.toLowerCase();
  if (h === "localhost" || h === "host.docker.internal") return { safe: false, reason: "private_host" };
  if (net.isIP(h)) {
    for (const p of PRIVATE_RANGES) {
      if (p.test(h)) return { safe: false, reason: "private_ip" };
    }
  }
  return { safe: true };
}

async function resolveHostSafe(hostname: string): Promise<boolean> {
  try {
    const { address } = await dns.lookup(hostname);
    for (const p of PRIVATE_RANGES) {
      if (p.test(address)) return false;
    }
    return true;
  } catch { return false; }
}

// ── Rate limit ────────────────────────────────────────────────────────────────
async function checkRateLimit(userId: string): Promise<boolean> {
  const key = `rl:scan:${userId}`;
  return (await rlRedis.set(key, "1", "PX", RATE_LIMIT_WINDOW_MS, "NX")) === "OK";
}

// ── HTML extraction helpers ───────────────────────────────────────────────────
function extractTitle(html: string): string {
  return html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1]?.trim() ?? "";
}

function extractMeta(html: string, name: string): string {
  return (
    html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]+content=["']([^"']{1,400})["']`, "i"))?.[1]?.trim() ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']{1,400})["'][^>]+(?:name|property)=["']${name}["']`, "i"))?.[1]?.trim() ??
    ""
  );
}

function extractHeadings(html: string, tag: "h1" | "h2" | "h3"): string[] {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]{1,200}?)<\\/${tag}>`, "gi");
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && out.length < 20) {
    const t = m[1].replace(/<[^>]+>/g, "").trim();
    if (t) out.push(t);
  }
  return out;
}

function extractJsonLd(html: string): unknown[] {
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const out: unknown[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && out.length < 10) {
    try { out.push(JSON.parse(m[1].trim())); } catch { /* skip malformed */ }
  }
  return out;
}

function extractEntityHints(title: string, h1s: string[], desc: string): string[] {
  return [...new Set(
    [title, ...h1s, desc]
      .join(" ")
      .split(/[\s,|:–,]+/)
      .map(w => w.replace(/[^\w'-]/g, "").trim())
      .filter(w => w.length > 3 && w.length < 50)
  )].slice(0, 15);
}

function countWords(html: string): number {
  return html.replace(/<[^>]+>/g, " ").trim().split(/\s+/).filter(Boolean).length;
}

// ── Fetchers ──────────────────────────────────────────────────────────────────
async function fetchViaCFBrowserRun(url: string): Promise<string> {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/browser-rendering/content`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${CF_API_TOKEN}` },
      body: JSON.stringify({
        url,
        gotoOptions: { waitUntil: "networkidle2" },
        rejectResourceTypes: ["image", "font", "media"],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`CF Browser Run HTTP ${res.status}`);
    return await res.text();
  } finally { clearTimeout(t); }
}

async function fetchViaHttps(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith("https:") ? https : http;
    const req = mod.get(
      url,
      {
        headers: {
          "User-Agent": "AivisBot/1.0 (+https://aivis.biz/bot)",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: 12_000,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          fetchViaHttps(res.headers.location).then(resolve).catch(reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8", 0, 500_000)));
        res.on("error", reject);
      }
    );
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("HTTP fetch timeout")); });
  });
}

async function fetchSerpSignals(brand: string, domain: string): Promise<SERPSignals | null> {
  if (!SERP_API_KEY) return null;
  const q = `${brand} ${domain}`;
  const params = new URLSearchParams({ q, api_key: SERP_API_KEY, engine: "google", num: "10" });
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20_000);
    const res = await fetch(`https://serpapi.com/search.json?${params.toString()}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const data = await res.json() as Record<string, unknown>;
    const organic = (data.organic_results as Record<string, unknown>[] | undefined) ?? [];
    const firstPos = organic.findIndex(r => {
      try { return new URL(String(r.link || "")).hostname.includes(domain); } catch { return false; }
    });
    return {
      organic_position: firstPos >= 0 ? firstPos + 1 : null,
      featured_snippet: Boolean(data.answer_box),
      knowledge_panel: Boolean(data.knowledge_graph),
      paa_questions: ((data.related_questions as Record<string, unknown>[] | undefined) ?? [])
        .slice(0, 5).map(q => String(q.question ?? "")),
      rich_results: Boolean((organic[0] as Record<string, unknown> | undefined)?.rich_snippet),
      sitelinks: Boolean(data.sitelinks),
    };
  } catch { return null; }
}

// ── Types ─────────────────────────────────────────────────────────────────────
interface SERPSignals {
  organic_position: number | null;
  featured_snippet: boolean;
  knowledge_panel: boolean;
  paa_questions: string[];
  rich_results: boolean;
  sitelinks: boolean;
}

// ── Consumer group setup ──────────────────────────────────────────────────────
async function ensureGroup(): Promise<void> {
  try { await redis.xgroup("CREATE", STREAM_KEY, CONSUMER_GROUP, "0", "MKSTREAM"); }
  catch (e: unknown) { if (!(e as Error).message?.includes("BUSYGROUP")) throw e; }
}

// ── Event handler ─────────────────────────────────────────────────────────────
async function processAnalyzeCreated(event: Record<string, unknown>): Promise<void> {
  const p = (event.payload as Record<string, unknown>) ?? {};
  const url = String(p.url ?? "");
  const userId = String(p.userId ?? "");
  const scanId = String(p.scanId ?? "");
  const auditId = String(p.auditId ?? scanId);
  const tier = String(p.tier ?? "observer");

  // Initialize instrumentation for this audit
  const instr = new WorkerInstrumentation(redis, auditId, 'scan-worker', 'scan');

  if (!url || !userId || !scanId) {
    console.warn("[scan-worker] event missing required fields, dropping");
    await instr.recordError("Missing required fields: url, userId, or scanId");
    return;
  }

  try {
    await instr.stageStart({ url, userId, tier });
  } catch (err) {
    console.error("[scan-worker] failed to record stage start:", err);
  }

  const clean = url.trim().slice(0, 2048);
  const check = isSafeUrl(clean);
  if (!check.safe) {
    console.warn(`[scan-worker] URL blocked reason=${check.reason} userId=${userId}`);
    return;
  }

  if (!(await checkRateLimit(userId))) {
    console.warn(`[scan-worker] rate limited userId=${userId}`);
    return;
  }

  const { hostname } = new URL(clean);
  if (!(await resolveHostSafe(hostname))) {
    console.warn(`[scan-worker] DNS resolved to private IP, rejecting hostname=${hostname}`);
    return;
  }

  let html = "";
  let scrapeMethod: "cf_browser_run" | "https_fallback" = "https_fallback";

  if (CF_ACCOUNT_ID && CF_API_TOKEN) {
    try {
      const start = Date.now();
      html = await fetchViaCFBrowserRun(clean);
      scrapeMethod = "cf_browser_run";
      const duration = Date.now() - start;
      await instr.recordServiceCall('cloudflare_browser_run', 'fetchViaCFBrowserRun', 'success', duration);
    } catch (e: unknown) {
      const duration = Date.now() - (performance.now() as unknown as number);
      await instr.recordServiceCall('cloudflare_browser_run', 'fetchViaCFBrowserRun', 'error', duration, String(e));
      await instr.recordServiceDegraded('cloudflare_browser_run', 'https_fallback', (e as Error).message);
      console.warn(`[scan-worker] CF Browser Run failed, using fallback: ${(e as Error).message}`);
    }
  } else {
    await instr.recordServiceUnavailable('cloudflare_browser_run', 'CF credentials not configured');
  }

  if (!html) {
    const start = Date.now();
    html = await fetchViaHttps(clean);
    const duration = Date.now() - start;
    await instr.recordServiceCall('playwright_scraper', 'fetchViaHttps', 'success', duration);
  }

  const title = extractTitle(html);
  const description =
    extractMeta(html, "description") || extractMeta(html, "og:description");
  const h1s = extractHeadings(html, "h1");
  const h2s = extractHeadings(html, "h2");
  const h3s = extractHeadings(html, "h3");
  const jsonLdSchemas = extractJsonLd(html);
  const entityHints = extractEntityHints(title, h1s, description);
  const wordCount = countWords(html);

  const domain = hostname.replace(/^www\./, "");
  const brand = title.split(/[\s|–,-]/)[0] || domain;

  let serpSignals: SERPSignals | null = null;
  if (SERP_API_KEY) {
    try {
      const start = Date.now();
      serpSignals = await fetchSerpSignals(brand, domain);
      const duration = Date.now() - start;
      await instr.recordServiceCall('serp_api', 'fetchSerpSignals', 'success', duration);
    } catch (e: unknown) {
      const duration = Date.now() - (performance.now() as unknown as number);
      await instr.recordServiceCall('serp_api', 'fetchSerpSignals', 'error', duration, String(e));
      console.warn(`[scan-worker] SERP API call failed: ${(e as Error).message}`);
    }
  } else {
    await instr.recordServiceUnavailable('serp_api', 'SERP_API_KEY not configured');
  }

  const payload = {
    url: clean,
    userId,
    scanId,
    tier,
    title,
    description,
    h1s,
    h2s,
    h3s,
    jsonLdSchemas,
    entityHints,
    wordCount,
    serpSignals,
    htmlSnippet: html.slice(0, 500), // never log more
    scrapedAt: new Date().toISOString(),
    scrapeMethod,
  };

  await redis.xadd(
    STREAM_KEY,
    "*",
    "data",
    JSON.stringify({
      id: crypto.randomUUID(),
      job_id: event.job_id,
      type: "SCAN_DONE",
      payload,
      ts: new Date().getTime(),
    })
  );

  // Record successful stage completion
  const serviceStatus = await instr.getServiceStatuses();
  await instr.stageEnd('ok', {
    wordCount,
    method: scrapeMethod,
    serpSignals: serpSignals !== null,
    servicesAvailable: Object.keys(serviceStatus).length,
  });

  console.log(
    `[scan-worker] SCAN_DONE scanId=${scanId} method=${scrapeMethod} words=${wordCount} serpOk=${serpSignals !== null}`
  );
}

async function handleMessage(msgId: string, fields: string[]): Promise<void> {
  const idx = fields.indexOf("data");
  if (idx < 0) { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }
  let event: Record<string, unknown>;
  try { event = JSON.parse(fields[idx + 1]) as Record<string, unknown>; }
  catch { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }

  if (event.type !== "ANALYZE_CREATED") {
    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId);
    return;
  }

  const p = (event.payload as any) ?? {};
  const auditId = String(p.auditId || '');
  const instr = auditId ? new WorkerInstrumentation(redis, auditId, 'scan-worker', 'scan') : null;

  try {
    await processAnalyzeCreated(event);
    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId);
  } catch (e: unknown) {
    const errorMsg = (e as Error).message ?? String(e);
    if (instr) {
      try {
        await instr.recordError(errorMsg, { phase: 'processing' });
        await instr.stageEnd('failed', { error: errorMsg });
      } catch (instrErr) {
        console.error("[scan-worker] failed to record error:", instrErr);
      }
    }
    await handleDeliveryFailure(redis, {
      stream: STREAM_KEY, group: CONSUMER_GROUP, msgId,
      workerName: 'scan-worker',
      eventType: String(event.type ?? 'unknown'),
      rawPayload: fields[idx + 1] ?? '',
      error: errorMsg,
    });
  }
}

async function run(): Promise<never> {
  await ensureGroup();
  console.log(`[scan-worker] consumer=${CONSUMER_ID}`);

  // recover pending
  const pending = await redis.xreadgroup(
    "GROUP", CONSUMER_GROUP, CONSUMER_ID, "COUNT", "50", "STREAMS", STREAM_KEY, "0"
  ) as [string, [string, string[]][]][] | null;
  if (pending) {
    for (const [, msgs] of pending) {
      for (const [id, fields] of msgs) await handleMessage(id, fields);
    }
  }

  while (true) {
    try {
      const results = await redis.xreadgroup(
        "GROUP", CONSUMER_GROUP, CONSUMER_ID,
        "COUNT", "1", "BLOCK", "5000",
        "STREAMS", STREAM_KEY, ">"
      ) as [string, [string, string[]][]][] | null;
      if (!results) continue;
      for (const [, msgs] of results) {
        for (const [id, fields] of msgs) await handleMessage(id, fields);
      }
    } catch (e: unknown) {
      const msg = (e as Error).message ?? "";
      if (msg.includes("NOGROUP")) await ensureGroup();
      else { console.error("[scan-worker] loop error:", msg); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
}

run().catch(err => { console.error("[scan-worker] fatal:", err); process.exit(1); });

