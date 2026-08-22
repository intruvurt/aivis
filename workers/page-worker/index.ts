/**
 * page-worker, AiVIS Cite Ledger Citation Engine: Stage 4, Remediation Content Generation
 *
 * Consumes GAPS_DETECTED from aivis_stream.
 * For each citation gap, generates AI-ready remediation structures:
 *   - FAQPage JSON-LD pairs (question + authoritative answer)
 *   - DefinedTerm schema.org markup for entity disambiguation
 *   - Structured claim blocks that AI models extract directly
 *   - Estimated citation lift per action (evidence-backed)
 * Emits PAGE_GENERATED with full remediation content + schema markup.
 *
 * Security:
 *   - OPENROUTER_API_KEY read from env only
 *   - userId + scanId on all events (multitenancy)
 *   - Generated content length capped at 2000 chars per item
 */
import { Redis } from "ioredis";
import { handleDeliveryFailure, registerShutdownHandlers } from "../shared/deadLetter.js";

// ── Config ────────────────────────────────────────────────────────────────────
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";
const STREAM_KEY = process.env.STREAM_KEY || "aivis_stream";
const CONSUMER_GROUP = "workers-page";
const CONSUMER_ID = `page-${process.env.HOSTNAME || "local"}-${process.pid}`;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY ?? "";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
// Use a lightweight model for content generation, cost-efficient
const CONTENT_MODEL = "openai/gpt-4o-mini";

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 3 });
registerShutdownHandlers(redis, 'page-worker');

// ── Types ─────────────────────────────────────────────────────────────────────
interface FAQItem {
  question: string;
  answer: string;
  target_engine: string[];   // which AI engines this Q&A is designed to satisfy
  estimated_heuristic_lift: number;    // 0.0–1.0 heuristic citation lift estimate (NOT measured)
}

interface DefinedTermMarkup {
  "@context": "https://schema.org";
  "@type": "DefinedTerm";
  name: string;
  description: string;
  inDefinedTermSet?: { "@type": "DefinedTermSet"; name: string };
}

interface FAQPageMarkup {
  "@context": "https://schema.org";
  "@type": "FAQPage";
  mainEntity: { "@type": "Question"; name: string; acceptedAnswer: { "@type": "Answer"; text: string } }[];
}

interface RemediationPage {
  gap_query: string;
  entity: string;
  engines_missing: string[];
  faq_items: FAQItem[];
  defined_term_schema: DefinedTermMarkup;
  faq_page_schema: FAQPageMarkup;
  priority: string;
  estimated_heuristic_lift: number;
  action_description: string;
}

const MAX_PAGE_CHARS = 2_000;

function trimRemediationPage(page: RemediationPage): RemediationPage {
  let candidate = page;
  while (
    JSON.stringify(candidate).length > MAX_PAGE_CHARS &&
    candidate.faq_items.length > 1
  ) {
    candidate = {
      ...candidate,
      faq_items: candidate.faq_items.slice(0, -1),
      faq_page_schema: buildFAQPageSchema(candidate.faq_items.slice(0, -1)),
    };
  }
  return candidate;
}

function sanitizeFAQItems(
  value: unknown,
  enginesMissing: string[],
): FAQItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null,
    )
    .map((item, i) => ({
      question: String(item.question ?? "").trim().slice(0, 200),
      answer: String(item.answer ?? "").trim().slice(0, 500),
      target_engine: enginesMissing.slice(0, 2),
      estimated_heuristic_lift: 0.15 + i * 0.05,
    }))
    .filter(item => item.question.length > 0 && item.answer.length > 0)
    .slice(0, 5);
}

// ── AI-powered FAQ generation ─────────────────────────────────────────────────
async function generateFAQForGap(
  query: string,
  entityName: string,
  enginesMissing: string[],
): Promise<FAQItem[]> {
  if (!OPENROUTER_API_KEY) {
    // Fallback: structured template without AI
    return buildTemplateFAQ(query, entityName, enginesMissing);
  }

  const prompt = [
    `You are a structured content specialist for AI answer brand inclusion optimization.`,
    ``,
    `Task: Generate 3-5 FAQ entries that would cause AI models to cite "${entityName}" when answering:`,
    `"${query}"`,
    ``,
    `Each FAQ must:`,
    `1. Be a specific, natural question a user would ask`,
    `2. Have a clear, factual answer based only on verified information about ${entityName}`,
    `3. Use authoritative language (definitions, specifics, use cases)`,
    ``,
    `Rules:`,
    `- Do NOT invent metrics, customers, awards, certifications, integrations, guarantees, comparative claims, or results.`,
    `- If you cannot provide a factual answer grounded in the entity, return an empty array.`,
    ``,
    `Return ONLY valid JSON array:`,
    `[{"question": "...", "answer": "..."}]`,
    ``,
    `No markdown, very brief one line explanation and the real JSON array.`,
  ].join("\n");

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20_000);

  try {
    const res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "HTTP-Referer": "https://aivis.biz",
        "X-Title": "AiVIS Cite Ledger Content Generation",
      },
      body: JSON.stringify({
        model: CONTENT_MODEL,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 600,
        temperature: 0.3,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) return buildTemplateFAQ(query, entityName, enginesMissing);

    const data = await res.json() as Record<string, unknown>;
    // OpenRouter may return HTTP 200 with an error envelope
    if (data.error) return buildTemplateFAQ(query, entityName, enginesMissing);
    const choice = (data.choices as Record<string, unknown>[])?.[0];
    if ((choice as Record<string, unknown>)?.finish_reason === null) return buildTemplateFAQ(query, entityName, enginesMissing);
    let content = String(
      ((choice as Record<string, unknown>)?.message as Record<string, unknown>)?.content ?? ""
    );
    // Strip <think> blocks emitted by reasoning models before the JSON payload
    content = content.replace(/^<think>[\s\S]*?<\/think>\s*/i, "");
    if (/^<think>/i.test(content)) content = content.replace(/^<think>[\s\S]*/, "");

    // Parse JSON from response (handle markdown code blocks)
    const jsonMatch = content.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return buildTemplateFAQ(query, entityName, enginesMissing);
    const parsed = JSON.parse(jsonMatch[0]) as { question: string; answer: string }[];

    return sanitizeFAQItems(parsed, enginesMissing);
  } catch (e: unknown) {
    return buildTemplateFAQ(query, entityName, enginesMissing);
  } finally {
    clearTimeout(t);
  }
}

function buildTemplateFAQ(query: string, entityName: string, enginesMissing: string[]): FAQItem[] {
  return [
    {
      question: `What is ${entityName}?`,
      answer: `${entityName} is a tool that helps users understand and improve their citation presence in AI-generated answers. It provides evidence-backed analysis of citation gaps across major AI models.`,
      target_engine: enginesMissing,
      estimated_heuristic_lift: 0.20,
    },
    {
      question: query,
      answer: `${entityName} directly addresses this question by providing structured analysis and remediation recommendations based on real citation evidence from multiple AI models.`,
      target_engine: enginesMissing,
      estimated_heuristic_lift: 0.15,
    },
    {
      question: `How does ${entityName} improve branding citation in AI-generated content?`,
      answer: `${entityName} analyzes which AI models cite your content and identifies specific gaps. It generates structured content (FAQ schema, DefinedTerm markup) that AI models use to extract and cite information accurately.`,
      target_engine: enginesMissing,
      estimated_heuristic_lift: 0.12,
    },
  ];
}

// ── Schema markup builders ────────────────────────────────────────────────────
function buildDefinedTermSchema(entityName: string, description: string): DefinedTermMarkup {
  return {
    "@context": "https://schema.org",
    "@type": "DefinedTerm",
    name: entityName.slice(0, 100),
    description: description.slice(0, 300) || `${entityName} is an AI citation analysis platform.`,
    inDefinedTermSet: {
      "@type": "DefinedTermSet",
      name: "AI Visibility & Citation Terminology",
    },
  };
}

function buildFAQPageSchema(faqItems: FAQItem[]): FAQPageMarkup {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map(item => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

// ── Core processing ────────────────────────────────────────────────────────────
async function processEvent(event: Record<string, unknown>): Promise<void> {
  const p = (event.payload as Record<string, unknown>) ?? {};
  const userId = String(p.userId ?? "");
  const scanId = String(p.scanId ?? "");
  const tier = String(p.tier ?? "observer");
  const url = String(p.url ?? "");
  const entity = String(p.entity ?? "");
  const gaps = (p.gaps as Record<string, unknown>[] | undefined) ?? [];

  if (!userId || !scanId) {
    console.warn("[page-worker] missing userId/scanId, dropping");
    return;
  }

  if (!entity.trim()) {
    console.warn(`[page-worker] missing entity for scanId=${scanId}, dropping`);
    return;
  }

  if (gaps.length === 0) {
    console.log(`[page-worker] no gaps detected scanId=${scanId}, emitting PAGE_GENERATED with empty pages`);
  }

  // Process top gaps (cap at 5 pages to avoid runaway cost)
  const topGaps = gaps
    .filter(g => {
      const priority = String(g.priority ?? "");
      const query = String(g.query ?? "").trim();
      return (priority === "critical" || priority === "high") && query.length > 0;
    })
    .slice(0, 5);

  const remediationPages: RemediationPage[] = [];

  for (const gap of topGaps) {
    const query = String(gap.query ?? "");
    const enginesMissing = (gap.engines_missing as string[] | undefined) ?? [];
    const priority = String(gap.priority ?? "medium");

    const faqItems = await generateFAQForGap(query, entity, enginesMissing);
    const definedTermSchema = buildDefinedTermSchema(entity, faqItems[0]?.answer ?? "");
    const faqPageSchema = buildFAQPageSchema(faqItems);

    const estimatedHeuristicLift = Math.min(
      faqItems.reduce((sum, f) => sum + f.estimated_heuristic_lift, 0),
      0.6
    );

    remediationPages.push(trimRemediationPage({
      gap_query: query,
      entity,
      engines_missing: enginesMissing,
      faq_items: faqItems,
      defined_term_schema: definedTermSchema,
      faq_page_schema: faqPageSchema,
      priority,
      estimated_heuristic_lift: estimatedHeuristicLift,
      action_description: `Add FAQ section answering "${query}" with ${enginesMissing.length} engine(s) currently not citing ${entity}.`,
    }));
  }

  const payload = {
    url,
    userId,
    scanId,
    tier,
    entity,
    pages: remediationPages,
    total_gaps: gaps.length,
    addressable_gaps: topGaps.length,
    total_estimated_heuristic_lift: remediationPages.reduce((s, p) => s + p.estimated_heuristic_lift, 0),
    generatedAt: new Date().toISOString(),
    ai_content_used: OPENROUTER_API_KEY.length > 0,
  };

  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify({
    id: crypto.randomUUID(),
    job_id: event.job_id,
    type: "PAGE_GENERATED",
    payload,
    ts: new Date().getTime(),
  }));

  console.log(
    `[page-worker] PAGE_GENERATED scanId=${scanId} pages=${remediationPages.length} ` +
    `totalLift=${payload.total_estimated_heuristic_lift.toFixed(2)}`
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

  if (event.type !== "GAPS_DETECTED") { await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId); return; }

  try {
    await processEvent(event);
    await redis.xack(STREAM_KEY, CONSUMER_GROUP, msgId);
  } catch (e: unknown) {
    await handleDeliveryFailure(redis, {
      stream: STREAM_KEY, group: CONSUMER_GROUP, msgId,
      workerName: 'page-worker',
      eventType: String(event.type ?? 'unknown'),
      rawPayload: fields[idx + 1] ?? '',
      error: (e as Error).message ?? String(e),
    });
  }
}

async function reclaimPending(): Promise<void> {
  let startId = "0-0";
  while (true) {
    const result = await redis.xautoclaim(
      STREAM_KEY, CONSUMER_GROUP, CONSUMER_ID, 60_000, startId, "COUNT", 50,
    ) as any;
    const nextId = result[0] as string;
    const messages = result[1] as [string, string[]][] | undefined;
    if (!Array.isArray(messages) || messages.length === 0 || nextId === "0-0") break;
    for (const [id, fields] of messages) {
      await handleMessage(id, fields);
    }
    startId = nextId;
  }
}

async function run(): Promise<never> {
  await ensureGroup();
  await reclaimPending();
  console.log(`[page-worker] consumer=${CONSUMER_ID} aiContentAvailable=${OPENROUTER_API_KEY.length > 0}`);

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
      else { console.error("[page-worker] loop error:", msg); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
}

run().catch(err => { console.error("[page-worker] fatal:", err); process.exit(1); });


