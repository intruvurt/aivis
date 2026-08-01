/**
 * entity-worker, AiVIS Cite Ledger Citation Engine: Stage 2, Entity Resolution
 *
 * Consumes SCAN_DONE from aivis_stream.
 * Resolves entities via Google Knowledge Graph API.
 * Detects brand mentions within page content.
 * Identifies Knowledge Graph collisions (name conflicts between entities).
 * Emits ENTITIES_RESOLVED with structured entity graph.
 *
 * Security:
 *   - Google KG key must be provided per event payload (no shared env fallback)
 *   - userId + scanId enforced on all events (multitenancy)
 *   - No storing of raw HTML; entity hints only
 */
import { Redis } from "ioredis";
import { handleDeliveryFailure, registerShutdownHandlers } from "../shared/deadLetter.js";

// ── Config ────────────────────────────────────────────────────────────────────
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const STREAM_KEY = process.env.STREAM_KEY || "aivis_stream";
const CONSUMER_GROUP = "workers-entity";
const CONSUMER_ID = `entity-${process.env.HOSTNAME || "local"}-${process.pid}`;
const KG_ENDPOINT = "https://kgsearch.googleapis.com/v1/entities:search";
const KG_TIMEOUT_MS = 8_000;

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
registerShutdownHandlers(redis, 'entity-worker');

// ── Types ─────────────────────────────────────────────────────────────────────
interface KGEntity {
  kg_id: string;
  name: string;
  types: string[];
  description: string;
  detailed_description: string;
  url?: string;
  image_url?: string;
  result_score: number;
}

interface ResolvedEntity {
  name: string;
  kg_entity: KGEntity | null;
  collisions: KGEntity[];
  source: "kg_resolved" | "hint_only";
  authority_signal: number; // 0-1 based on KG score + types
}

interface BrandMention {
  source: "title" | "h1" | "description" | "body_hint";
  text: string;
  context: string;
}

// ── Google KG lookup ──────────────────────────────────────────────────────────
async function searchKG(query: string, limit = 5, apiKey = ""): Promise<KGEntity[]> {
  const normalizedKey = String(apiKey || "").trim();
  if (!normalizedKey || !query.trim()) return [];
  const params = new URLSearchParams({
    query: query.trim(),
    key: normalizedKey,
    limit: String(limit),
    indent: "false",
  });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), KG_TIMEOUT_MS);
  try {
    const res = await fetch(`${KG_ENDPOINT}?${params.toString()}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      console.warn(`[entity-worker] KG API ${res.status}`);
      return [];
    }
    const data = await res.json() as Record<string, unknown>;
    const items = (data.itemListElement as Record<string, unknown>[] | undefined) ?? [];
    return items
      .filter((el) => Boolean((el.result as Record<string, unknown>)?.["@id"]))
      .map((el) => {
        const r = el.result as Record<string, unknown>;
        return {
          kg_id: String(r["@id"] ?? ""),
          name: String(r.name ?? ""),
          types: Array.isArray(r["@type"]) ? r["@type"].map(String) : [],
          description: String(r.description ?? ""),
          detailed_description: String(
            (r.detailedDescription as Record<string, unknown> | undefined)?.articleBody ?? ""
          ),
          url: String((r.url as string | undefined) ?? ""),
          image_url: String(
            (r.image as Record<string, unknown> | undefined)?.contentUrl ?? ""
          ),
          result_score: Number((el as Record<string, unknown>).resultScore ?? 0),
        } satisfies KGEntity;
      });
  } catch (e: unknown) {
    if ((e as Error).name !== "AbortError") {
      console.warn("[entity-worker] KG lookup failed:", (e as Error).message);
    }
    return [];
  } finally { clearTimeout(t); }
}

function authoritySignal(entity: KGEntity | null): number {
  if (!entity) return 0;
  // Higher score if entity has known authoritative schema types
  const authTypes = new Set([
    "Organization", "Corporation", "SoftwareApplication", "Product",
    "Person", "Brand", "LocalBusiness", "WebSite",
  ]);
  const typeScore = entity.types.some(t => authTypes.has(t)) ? 0.4 : 0;
  const scoreNorm = Math.min(entity.result_score / 1000, 0.4);
  const descBonus = entity.detailed_description.length > 100 ? 0.2 : 0;
  return Math.min(typeScore + scoreNorm + descBonus, 1.0);
}

// ── Brand mention detection ───────────────────────────────────────────────────
function detectBrandMentions(
  brand: string,
  title: string,
  h1s: string[],
  description: string,
  entityHints: string[]
): BrandMention[] {
  const mentions: BrandMention[] = [];
  const nameLower = brand.toLowerCase();

  if (title.toLowerCase().includes(nameLower))
    mentions.push({ source: "title", text: brand, context: title.slice(0, 100) });

  for (const h of h1s) {
    if (h.toLowerCase().includes(nameLower))
      mentions.push({ source: "h1", text: brand, context: h.slice(0, 100) });
  }

  if (description.toLowerCase().includes(nameLower))
    mentions.push({ source: "description", text: brand, context: description.slice(0, 150) });

  for (const hint of entityHints) {
    if (hint.toLowerCase() === nameLower)
      mentions.push({ source: "body_hint", text: hint, context: hint });
  }

  return mentions;
}

// ── Core processing ────────────────────────────────────────────────────────────
async function processEvent(event: Record<string, unknown>): Promise<void> {
  const p = (event.payload as Record<string, unknown>) ?? {};
  const url = String(p.url ?? "");
  const userId = String(p.userId ?? "");
  const scanId = String(p.scanId ?? "");
  const tier = String(p.tier ?? "observer");

  if (!userId || !scanId) {
    console.warn("[entity-worker] missing userId/scanId, dropping");
    return;
  }

  const title = String(p.title ?? "");
  const h1s = (p.h1s as string[] | undefined) ?? [];
  const description = String(p.description ?? "");
  const entityHints = (p.entityHints as string[] | undefined) ?? [];
  const serpSignals = (p.serpSignals as Record<string, unknown> | null) ?? null;
  const kgApiKey = String((p.kgApiKey as string | undefined) || "").trim();

  // Derive brand name: prefer KP title from SERP, else page title first word
  const domain = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } })();
  const brandSeed = title.split(/[\s|–,]/)[0]?.trim() || domain;

  // Primary entity lookup + collision detection
  const [primaryResults, collisionResults] = await Promise.all([
    searchKG(brandSeed, 3, kgApiKey),
    searchKG(`${brandSeed} ${domain}`, 2, kgApiKey),
  ]);

  const primaryEntity = primaryResults[0] ?? null;

  // Collisions = results that share the name but differ in identity or domain
  const collisions = collisionResults.filter(
    (e) => e.kg_id !== primaryEntity?.kg_id && e.name.toLowerCase().includes(brandSeed.toLowerCase())
  );

  const resolvedEntity: ResolvedEntity = {
    name: primaryEntity?.name || brandSeed,
    kg_entity: primaryEntity,
    collisions,
    source: primaryEntity ? "kg_resolved" : "hint_only",
    authority_signal: authoritySignal(primaryEntity),
  };

  const brandMentions = detectBrandMentions(brandSeed, title, h1s, description, entityHints);

  // Build entity list for gap worker (primary + up to 4 hints resolved)
  const additionalHints = entityHints.slice(0, 4);
  const additionalEntities = await Promise.all(
    additionalHints.map(async (hint) => {
      const results = await searchKG(hint, 1, kgApiKey);
      return { name: hint, kg_entity: results[0] ?? null, source: "hint_only" as const };
    })
  );

  const payload = {
    url,
    userId,
    scanId,
    tier,
    primary_entity: resolvedEntity,
    additional_entities: additionalEntities,
    brand_mentions: brandMentions,
    authority_score: resolvedEntity.authority_signal,
    serp_knowledge_panel: serpSignals?.knowledge_panel ?? false,
    kg_available: kgApiKey.length > 0,
    resolvedAt: new Date().toISOString(),
  };

  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify({
    id: crypto.randomUUID(),
    job_id: event.job_id,
    type: "ENTITIES_RESOLVED",
    payload,
    ts: new Date().getTime(),
  }));

  console.log(
    `[entity-worker] ENTITIES_RESOLVED scanId=${scanId} entity="${resolvedEntity.name}" ` +
    `kgId=${primaryEntity?.kg_id ?? "none"} authority=${resolvedEntity.authority_signal.toFixed(2)} ` +
    `mentions=${brandMentions.length}`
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

  if (event.type !== "SCAN_DONE") { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }

  try {
    await processEvent(event);
    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId);
  } catch (e: unknown) {
    await handleDeliveryFailure(redis, {
      stream: STREAM_KEY, group: CONSUMER_GROUP, msgId,
      workerName: 'entity-worker',
      eventType: String(event.type ?? 'unknown'),
      rawPayload: fields[idx + 1] ?? '',
      error: (e as Error).message ?? String(e),
    });
  }
}

async function run(): Promise<never> {
  await ensureGroup();
  console.log(`[entity-worker] consumer=${CONSUMER_ID} kgAvailable=event-scoped`);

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
      else { console.error("[entity-worker] loop error:", msg); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
}

run().catch(err => { console.error("[entity-worker] fatal:", err); process.exit(1); });

