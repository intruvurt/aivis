/**
 * Query Intelligence Synthesis — corpus-driven query generation.
 *
 * Replaces template-stem queries ("what is X", "best {h1} tools") with
 * queries synthesized from the audited page's ACTUAL corpus: headings, meta
 * description, body language, schema types, and locality. The goal is queries
 * phrased the way real users ask AI assistants in 2026 — niche-specific,
 * long-tail, intent-bearing — so citation probes test demand that exists.
 *
 * Truth contract:
 *  - One LLM synthesis call per audit (cheap, ~700 output tokens), then a
 *    DETERMINISTIC validation layer rejects malformed/generic/brand-leaking
 *    candidates. The model proposes; the validator disposes.
 *  - Every accepted query carries synthesis='corpus'. If the model is
 *    unavailable or yields fewer than MIN_VALID queries, we fall back to the
 *    deterministic template generator and label synthesis='template' — the
 *    UI must surface which generation path produced the rows. No silent mixing.
 *  - The exact prompt is hashed (sha256) and returned for reproducibility.
 */

import { extractJsonValue } from '../lib/jsonUtils.js';
import { getOpenRouterKey } from '../lib/openRouterChat.js';
import { createHash } from 'node:crypto';
import { callAIProvider, SIGNAL_AI1 } from './aiProviders.js';

// Mirrors the shapes in answerPresenceService.ts (kept structurally identical
// so the synthesizer can drop into STEP 2 without import cycles).
export interface SynthesisIdentity {
  primaryEntity: string;
  aliases: string[];
  domain: string;
  schemaTypes: string[];
  h1Texts: string[];
  repeatedPhrases: string[];
  addressLocality?: string;
  businessCategory: 'local_service' | 'software' | 'media' | 'ecommerce' | 'generic';
}

export interface SynthesisCorpus {
  metaDescription?: string;
  /** First ~1500 chars of visible body text */
  bodyExcerpt?: string;
  /** FAQ question strings found on the page, if any */
  faqQuestions?: string[];
}

export type SynthesizedIntent = 'direct' | 'intent' | 'comparative' | 'longtail' | 'category';

export interface SynthesizedQuery {
  text: string;
  intent: SynthesizedIntent;
  rationale: string;
  /** Which generation path produced this query */
  synthesis: 'corpus' | 'template';
}

export interface SynthesisOutcome {
  queries: SynthesizedQuery[];
  generation: 'corpus' | 'template';
  /** Present only for corpus generation */
  model?: string;
  prompt_hash?: string;
  /** Why template fallback happened, when it did */
  fallback_reason?: string;
}

/**
 * Disambiguation policy extracted from QueryContext — passed into synthesis so
 * the LLM prompt and post-generation validator both enforce the same brand-only rule.
 * Kept as a separate interface to avoid import cycles with answerPresenceService.ts.
 */
export interface SynthesisDisambiguationPolicy {
  allowBrandOnly: boolean;
  requireDomain: boolean;
  requireCategory: boolean;
  brandForDirect: string;
  brandForComparison: string;
  canonicalDomain: string;
  canonicalCategory: string;
}

const MIN_VALID = 6;
const MAX_QUERIES = 14;
const SYNTH_TIMEOUT_MS = 20_000;

// ── Deterministic validation ─────────────────────────────────────────────────

const BANNED_STEMS = [
  /^what is /i, // identity template stem — template path already covers it
  /^tell me about /i,
  /^who is /i,
];

// Marketing-phrase patterns that indicate a query was generated from slogans,
// not from genuine search intent. Matching ≥2 triggers rejection.
const MARKETING_STEMS: RegExp[] = [
  /\b(get started|try for free|sign up|start now|learn more|see how|discover how)\b/i,
  /\b(world.?class|industry.?leading|best.?in.?class|award.?winning|trusted by)\b/i,
  /\b(next.?gen|future.?proof|cutting.?edge|state.?of.?the.?art|game.?changer)\b/i,
  /\b(empower|supercharge|transform|revolutionize|reimagine|streamline your|level up|unlock your)\b/i,
  /\b(boost|drive|grow|scale|accelerate|maximize) (your |the )?(business|growth|revenue|results)\b/i,
  /\b(all.?in.?one|end.?to.?end|plug.?and.?play|zero config|no code required)\b/i,
  /\byour (workflow|team|business|brand)\b/i,
  /\b(helping you|built for|designed for) (teams?|businesses?|companies?)\b/i,
];

/**
 * Whole-word match. Substring matching made brand tokens like "cite" or
 * "domain" hit "citations" / "domains", rejecting nearly every model query.
 */
function hasWord(text: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
}

function normalizeQuery(q: string): string {
  return q
    .toLowerCase()
    .replace(/["'""''`]/g, '')
    .replace(/^\s*[\d.)-]+\s*/, '') // strip list numbering artifacts
    .replace(/[?.!]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function queryStem(q: string): string {
  // First five tokens form the dedupe stem
  return normalizeQuery(q).split(' ').slice(0, 5).join(' ');
}

/**
 * Deterministic acceptance rules. Returns null when valid, else the
 * rejection reason (kept for debuggability).
 */
export function rejectReason(
  raw: string,
  identity: SynthesisIdentity,
  seenStems: Set<string>,
): string | null {
  const q = normalizeQuery(raw);
  const words = q.split(' ').filter(Boolean);

  if (words.length < 4) return 'too_short';
  if (words.length > 16) return 'too_long';
  if (/https?:\/\//.test(q) || q.includes(identity.domain)) return 'contains_url';
  if (BANNED_STEMS.some((re) => re.test(q))) return 'template_stem';

  // Anti-overfit: reject queries that look like marketing slogans (≥2 patterns)
  const marketingHits = MARKETING_STEMS.filter((re) => re.test(q)).length;
  if (marketingHits >= 2) return 'marketing_slogan';

  // Brand fragments must not leak into category slots ("best {brand} tools"
  // tests nothing — the user already knows the brand).
  const brandTokens = identity.primaryEntity
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const categorySlot = /\b(best|top|leading|cheapest|fastest|good)\b/.test(q);
  if (categorySlot && brandTokens.some((t) => hasWord(q, t))) {
    return 'brand_in_category_slot';
  }

  const stem = queryStem(q);
  if (seenStems.has(stem)) return 'duplicate_stem';
  seenStems.add(stem);

  return null;
}

// ── Prompt construction ──────────────────────────────────────────────────────

function buildSynthesisPrompt(
  identity: SynthesisIdentity,
  corpus: SynthesisCorpus,
  policy?: SynthesisDisambiguationPolicy,
): string {
  const disambiguationBlock: string[] = [];
  if (policy && !policy.allowBrandOnly) {
    disambiguationBlock.push(
      `BRAND DISAMBIGUATION (HARD RULE): The brand name "${identity.primaryEntity}" is ambiguous — it collides with other unrelated entities. You MUST NOT generate bare brand queries such as "${identity.primaryEntity} reviews", "is ${identity.primaryEntity} legit", or "what is ${identity.primaryEntity}". Every query that references the brand MUST include either:`,
      `  • the domain qualifier "${policy.canonicalDomain}" (e.g. "${policy.brandForDirect} pricing")`,
      `  • or the category qualifier "${policy.canonicalCategory}" when present`,
      `For direct/reputation queries use the pre-qualified form: "${policy.brandForDirect}".`,
      `Violating this rule produces queries that resolve to the wrong entity. Any query with the bare brand name alone is forbidden.`,
      ``,
    );
  }

  const lines: string[] = [
    `You generate the queries a REAL person would type into ChatGPT, Perplexity, or Gemini in 2026 when they have the problem this business solves — WITHOUT knowing the business exists yet (except for 2-3 reputation queries that may use the brand name).`,
    ``,
    `Business: ${identity.primaryEntity}`,
    `Category: ${identity.businessCategory}`,
    identity.addressLocality ? `Location: ${identity.addressLocality}` : '',
    identity.schemaTypes.length ? `Schema types on page: ${identity.schemaTypes.slice(0, 6).join(', ')}` : '',
    // Body excerpt first — it contains what the product actually does, not marketing positioning
    corpus.bodyExcerpt ? `Body excerpt (most reliable for product category): ${corpus.bodyExcerpt.slice(0, 900)}` : '',
    corpus.metaDescription ? `Meta description: ${corpus.metaDescription.slice(0, 240)}` : '',
    corpus.faqQuestions?.length ? `FAQ questions on page: ${corpus.faqQuestions.slice(0, 5).join(' | ')}` : '',
    // H1s last — they are often marketing taglines, not product descriptors
    identity.h1Texts.length ? `Page headings (may be marketing copy — use body to verify): ${identity.h1Texts.slice(0, 5).join(' | ')}` : '',
    ``,
    ...disambiguationBlock,
    `CRITICAL: Determine what this product ACTUALLY DOES from the body excerpt, not from the H1 or meta tagline. If the H1 says "AI Marketing Platform" but the body describes "SEO tools", "backlink analysis", "keyword research", generate queries about SEO tools — not about AI marketing platforms.`,
    ``,
    `Produce exactly ${MAX_QUERIES} queries as ONE JSON object of the form {"queries": [ ... ]}. Each element of "queries":`,
    `{"text": "<the query, 5-14 words, natural phrasing, niche-specific>", "intent": "<one of: direct, intent, comparative, longtail>", "rationale": "<one short sentence: why a real user asks this>"}`,
    `Intent meanings: direct = names the brand (reputation/trust); intent = problem or buyer need, no brand; comparative = compares options or asks for alternatives; longtail = specific, multi-constraint need.`,
    ``,
    `Rules:`,
    `- Cover: recommendations, comparisons, buyer-intent, category leadership, definitions a buyer would ask, competitor discovery, research, product specifics${identity.addressLocality ? ', local discovery' : ''}.`,
    `- NEVER put the brand name inside "best/top/leading" queries.`,
    `- 2-3 queries MAY use the brand name (reputation/trust checks) — intent "direct".`,
    `- Long-tail and specific beats generic: "chiropractor that takes walk-ins and bills United in Gainesville" beats "best chiropractor".`,
    `- Queries must reflect the FUNCTIONAL category from body copy, not the H1 marketing tagline.`,
    `- Output ONLY the JSON object. No prose, no markdown fences.`,
  ];
  return lines.filter(Boolean).join('\n');
}

/**
 * Accepts {"queries": [...]}, a bare array, a single query object (some
 * json_object-mode models return one), or any of those wrapped in prose/fences.
 */
export function parseModelJson(raw: string): Array<{ text?: string; intent?: string; rationale?: string }> {
  const value = extractJsonValue<unknown>(raw);
  const asItems = (v: unknown): Array<{ text?: string; intent?: string; rationale?: string }> => {
    if (Array.isArray(v)) return v.filter((x) => x && typeof x === 'object');
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      for (const key of ['queries', 'items', 'results', 'data']) {
        if (Array.isArray(o[key])) return asItems(o[key]);
      }
      if (typeof o.text === 'string' || typeof o.query === 'string') return [o as { text?: string }];
    }
    return [];
  };
  return asItems(value).map((item) => {
    const o = item as Record<string, unknown>;
    return {
      text: typeof o.text === 'string' ? o.text : typeof o.query === 'string' ? o.query : undefined,
      intent: typeof o.intent === 'string' ? o.intent.trim().toLowerCase() : undefined,
      rationale: typeof o.rationale === 'string' ? o.rationale : undefined,
    };
  });
}

const VALID_INTENTS = new Set<SynthesizedIntent>(['direct', 'intent', 'comparative', 'longtail', 'category']);

// ── Main entry ───────────────────────────────────────────────────────────────

/**
 * Synthesize corpus-driven queries. Falls back to the provided template
 * generator (caller passes its own deterministic path) when the model is
 * unavailable or under-delivers — the outcome is ALWAYS labeled.
 */
export async function synthesizeQueriesFromCorpus(args: {
  identity: SynthesisIdentity;
  corpus: SynthesisCorpus;
  templateFallback: () => Array<{ text: string; intent: SynthesizedIntent; rationale: string }>;
  queryContext?: SynthesisDisambiguationPolicy;
}): Promise<SynthesisOutcome> {
  const { identity, corpus, templateFallback, queryContext } = args;

  const labelTemplates = (reason: string): SynthesisOutcome => ({
    queries: templateFallback().map((q) => ({ ...q, synthesis: 'template' as const })),
    generation: 'template',
    fallback_reason: reason,
  });

  const apiKey = getOpenRouterKey();
  if (!apiKey) return labelTemplates('no_api_key');
  if (String(process.env.AUDIT_QUERY_SYNTHESIS || 'true').trim().toLowerCase() === 'false') {
    return labelTemplates('disabled_by_env');
  }

  const prompt = buildSynthesisPrompt(identity, corpus, queryContext);
  const promptHash = createHash('sha256').update(prompt).digest('hex').slice(0, 16);

  let raw = '';
  try {
    raw = await callAIProvider({
      providerInput: SIGNAL_AI1,
      prompt,
      apiKey,
      opts: { temperature: 0.4, max_tokens: 2000, timeoutMs: SYNTH_TIMEOUT_MS, responseFormat: 'json_object' },
    });
  } catch (err) {
    return labelTemplates(
      `provider_error:${err instanceof Error ? err.message.slice(0, 80) : 'unknown'}`,
    );
  }

  const candidates = parseModelJson(raw);
  if (candidates.length === 0) return labelTemplates('unparseable_model_output');

  const seenStems = new Set<string>();
  const accepted: SynthesizedQuery[] = [];
  for (const c of candidates) {
    if (accepted.length >= MAX_QUERIES) break;
    const text = typeof c.text === 'string' ? normalizeQuery(c.text) : '';
    if (!text) continue;
    if (rejectReason(text, identity, seenStems) !== null) continue;

    // Hard brand-only guard: if the policy forbids bare brand queries, reject any
    // LLM-generated query that uses a brand token without the domain/category qualifier.
    if (queryContext && !queryContext.allowBrandOnly) {
      const brandTokens = identity.primaryEntity.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
      const hasBrandToken = brandTokens.some((t) => hasWord(text, t));
      const hasQualifier =
        text.includes(queryContext.canonicalDomain) ||
        (queryContext.canonicalCategory && text.includes(queryContext.canonicalCategory.toLowerCase()));
      if (hasBrandToken && !hasQualifier) continue;
    }

    const intent = VALID_INTENTS.has(c.intent as SynthesizedIntent)
      ? (c.intent as SynthesizedIntent)
      : 'longtail';
    accepted.push({
      text,
      intent,
      rationale:
        typeof c.rationale === 'string' && c.rationale.trim()
          ? c.rationale.trim().slice(0, 200)
          : 'Corpus-synthesized user query',
      synthesis: 'corpus',
    });
  }

  if (accepted.length < MIN_VALID) {
    return labelTemplates(`insufficient_valid:${accepted.length}`);
  }

  // Ensure at least one direct-intent query survives (identity probe).
  // BANNED_STEMS rejects "what is X" from corpus output, so a corpus-only set
  // may have no direct query. Patch with the first template direct if missing.
  if (!accepted.some((q) => q.intent === 'direct')) {
    const templateDirect = templateFallback().find((q) => q.intent === 'direct');
    if (templateDirect) {
      accepted.unshift({ ...templateDirect, synthesis: 'template' as const });
    }
  }

  return {
    queries: accepted,
    generation: 'corpus',
    model: SIGNAL_AI1.model,
    prompt_hash: promptHash,
  };
}
