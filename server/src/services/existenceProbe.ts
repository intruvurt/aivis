/**
 * existenceProbe.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Core Step 3 engine. Takes a single query + entity context and tests whether
 * the brand appears when it should, across web search and AI answer systems.
 *
 * Mental model: we are NOT searching for the brand.
 * We are asking: "Does this entity appear in the answer to a query where it
 * should legitimately be present?" and collecting evidence.
 *
 * Each probe run returns a ProbeResult, a single atomic evidence record that
 * can be fed directly into the citation_ledger via forensicPipeline.
 */

import { callAIProvider } from './aiProviders.js';
import { checkWebSearchPresence, checkBingSearchPresence } from './webSearch.js';
import { renderPrompt } from './promptRegistry.js';
import type { WebSearchPresenceResult } from '@aivis/shared-types';
import { textContainsBrand } from './entityResolver.js';
import type { CanonicalPageIdentity } from './entityResolver.js';
import { useDirectVendorKey } from '../lib/openRouterChat.js';

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const PROBE_ANALYSIS_MODEL = 'google/gemini-2.5-flash-lite';
const PROBE_MAX_TOKENS = 600;
const PROBE_TEMPERATURE = 0.2;

// Multi-provider probe chain. Each slot probes one real answer-engine surface.
// First-party API key used when present (most authentic signal); otherwise the
// equivalent model is routed via OpenRouter so the chain still runs.
//
// engineLabel maps to the canonical CitationPlatform name we display in the UI.
type ProbeEngine = 'chatgpt' | 'claude' | 'google_ai' | 'perplexity' | 'xai' | 'glm';
interface ProbeProviderSlot {
    engineLabel: ProbeEngine;
    /** Identifier surfaced in the ProbeAIResult.model field. */
    modelId: string;
    /** Env var that unlocks first-party direct invocation. */
    directKeyEnv: 'OPENAI_API_KEY' | 'ANTHROPIC_API_KEY' | 'GEMINI_API_KEY' | null;
    /** OpenRouter model used when the direct key is unavailable. */
    openRouterModel: string;
    /** Per-provider timeout. */
    timeoutMs: number;
}
const PROBE_PROVIDERS: ProbeProviderSlot[] = [
    { engineLabel: 'chatgpt', modelId: 'openai/gpt-4o-mini-2024-07-18', directKeyEnv: 'OPENAI_API_KEY', openRouterModel: 'openai/gpt-4o-mini-2024-07-18', timeoutMs: 25_000 },
    { engineLabel: 'claude', modelId: 'anthropic/claude-sonnet-4.5', directKeyEnv: 'ANTHROPIC_API_KEY', openRouterModel: 'anthropic/claude-sonnet-4.5', timeoutMs: 25_000 },
    { engineLabel: 'google_ai', modelId: 'google/gemini-3.8-flash', directKeyEnv: 'GEMINI_API_KEY', openRouterModel: 'google/gemini-3.8-flash', timeoutMs: 25_000 },
    { engineLabel: 'perplexity', modelId: 'perplexity/sonar', directKeyEnv: null, openRouterModel: 'perplexity/sonar', timeoutMs: 30_000 },
    { engineLabel: 'xai', modelId: 'x-ai/grok-4.3', directKeyEnv: null, openRouterModel: 'x-ai/grok-4.3', timeoutMs: 25_000 },
    { engineLabel: 'glm', modelId: 'z-ai/glm-5.2', directKeyEnv: null, openRouterModel: 'z-ai/glm-5.2', timeoutMs: 25_000 },
];

// ── Types ─────────────────────────────────────────────────────────────────────

export type QueryType = 'direct' | 'intent' | 'comparative' | 'long_tail';

export interface TypedQuery {
    query: string;
    type: QueryType;
    rationale: string;
}

export interface ProbeWebResult {
    engine: 'ddg' | 'bing';
    mentioned: boolean;
    position: number | null;
    url: string | null;
    title: string | null;
    snippet: string | null;
    competitorsDomains: string[];
}

export interface ProbeAIResult {
    model: string;
    /** Which canonical answer engine this probe represents (chatgpt/claude/google_ai/perplexity). */
    engine?: ProbeEngine;
    /** Whether the call hit the provider's first-party API or routed via OpenRouter. */
    via?: 'direct' | 'openrouter';
    mentioned: boolean;
    cited: boolean;
    position: number | null;
    excerpt: string | null;
    competitorsInstead: string[];
    confidence: number;
    absenceReason: string | null;
    rawResponse: string;
}

export interface ProbeResult {
    query: string;
    queryType: QueryType;
    queryRationale: string;
    brandName: string;
    url: string;

    // Synthesized verdict (union of web + AI signals)
    mentioned: boolean;
    cited: boolean;
    overallConfidence: number;
    dominantPosition: number | null;
    bestExcerpt: string | null;
    absenceReason: string | null;
    competitorsDomains: string[];

    // Raw per-engine results
    webResults: ProbeWebResult[];
    aiResults: ProbeAIResult[];

    probed_at: string;
}

// ── Probe runner ──────────────────────────────────────────────────────────────

export async function probeQuery(
    typedQuery: TypedQuery,
    brandName: string,
    targetUrl: string,
    primaryEntity: string,
    apiKey: string,
    canonicalEntity?: CanonicalPageIdentity,
): Promise<ProbeResult> {
    const { query, type, rationale } = typedQuery;
    const probed_at = new Date().toISOString();

    // Run web search and the full multi-LLM probe chain in parallel.
    // Each of ChatGPT, Claude, Gemini, and Perplexity gets its own real probe.
    const aiProbePromises = PROBE_PROVIDERS.map((slot) =>
        runSingleEngineProbe(slot, query, type, rationale, brandName, targetUrl, primaryEntity, apiKey, canonicalEntity)
            .catch((err) => probeAIFallback(brandName, slot.modelId, slot.engineLabel, '', String(err?.message || err))),
    );

    const [webResults, aiResults] = await Promise.all([
        runWebProbes(query, brandName, targetUrl),
        Promise.all(aiProbePromises),
    ]);

    // Synthesize verdict from all signals across every engine
    const anyAIMention = aiResults.some((r) => r.mentioned);
    const anyAICite = aiResults.some((r) => r.cited);
    const allMentioned = webResults.some(w => w.mentioned) || anyAIMention;
    const allCited = webResults.some(w => w.mentioned && w.position !== null && w.position <= 3) || anyAICite;

    // Gather competitors across all results
    const competitorSet = new Set<string>();
    for (const w of webResults) w.competitorsDomains.forEach(c => competitorSet.add(c));
    for (const a of aiResults) a.competitorsInstead.forEach(c => competitorSet.add(c));
    const brandDomain = extractDomain(targetUrl);
    competitorSet.delete(brandDomain);

    // Best position: lowest (earliest) among results that mention the brand
    const positions: number[] = [];
    for (const w of webResults) { if (w.mentioned && w.position != null) positions.push(w.position); }
    for (const a of aiResults) { if (a.mentioned && a.position != null) positions.push(a.position); }
    const dominantPosition = positions.length > 0 ? Math.min(...positions) : null;

    // Best excerpt — prefer the highest-confidence AI excerpt that mentions the brand
    const mentioningAI = aiResults.filter((r) => r.mentioned && r.excerpt).sort((a, b) => b.confidence - a.confidence);
    const bestExcerpt = mentioningAI[0]?.excerpt
        || webResults.find(w => w.snippet && w.mentioned)?.snippet
        || null;

    // Confidence: average across responding AI engines, lightly boosted by web confirmation
    const respondedAI = aiResults.filter((r) => r.rawResponse.trim().length > 0);
    const avgAIConfidence = respondedAI.length
        ? respondedAI.reduce((sum, r) => sum + r.confidence, 0) / respondedAI.length
        : 0;
    const webBoost = webResults.some(w => w.mentioned) ? 0.1 : 0;
    const overallConfidence = Math.min(1.0, avgAIConfidence + webBoost);

    // Absence reason: take the highest-confidence engine's reason when nothing mentioned
    const absenceReason = allMentioned
        ? null
        : (aiResults.slice().sort((a, b) => b.confidence - a.confidence)[0]?.absenceReason ?? null);

    return {
        query,
        queryType: type,
        queryRationale: rationale,
        brandName,
        url: targetUrl,
        mentioned: allMentioned,
        cited: allCited,
        overallConfidence,
        dominantPosition,
        bestExcerpt,
        absenceReason,
        competitorsDomains: Array.from(competitorSet).slice(0, 10),
        webResults,
        aiResults,
        probed_at,
    };
}

// ── Web probes ────────────────────────────────────────────────────────────────

async function runWebProbes(
    query: string,
    brandName: string,
    targetUrl: string,
): Promise<ProbeWebResult[]> {
    const [ddg, bing] = await Promise.allSettled([
        checkWebSearchPresence(query, brandName, targetUrl),
        checkBingSearchPresence(query, brandName, targetUrl),
    ]);

    const results: ProbeWebResult[] = [];

    if (ddg.status === 'fulfilled') {
        results.push(webResultFromPresence('ddg', ddg.value, brandName));
    }
    if (bing.status === 'fulfilled') {
        results.push(webResultFromPresence('bing', bing.value, brandName));
    }

    return results;
}

function webResultFromPresence(
    engine: 'ddg' | 'bing',
    presence: WebSearchPresenceResult,
    brandName: string,
): ProbeWebResult {
    const mentioned = presence.found ?? false;
    const position = presence.position ?? null;
    const topResult = presence.top_results?.[0];

    // Collect competitor domains from search results
    const brandDomainParts = brandName.toLowerCase().split(/\s+/);
    const competitors = (presence.top_results || [])
        .filter(r => {
            if (!r.url) return false;
            const domain = extractDomain(r.url).toLowerCase();
            return !brandDomainParts.some(p => domain.includes(p));
        })
        .map(r => extractDomain(r.url || ''))
        .filter(Boolean)
        .slice(0, 5);

    return {
        engine,
        mentioned,
        position,
        url: topResult?.url ?? null,
        title: topResult?.title ?? null,
        snippet: topResult?.description ?? null,
        competitorsDomains: competitors,
    };
}

// ── AI probe ──────────────────────────────────────────────────────────────────

async function runSingleEngineProbe(
    slot: ProbeProviderSlot,
    query: string,
    queryType: QueryType,
    rationale: string,
    brandName: string,
    targetUrl: string,
    primaryEntity: string,
    apiKey: string,
    canonicalEntity?: CanonicalPageIdentity,
): Promise<ProbeAIResult> {
    const systemPrompt = `You are a helpful AI assistant. Answer the following question directly and concisely, mentioning specific brands, tools, or services where relevant.`;

    // Step 1: Hit the engine. Prefer first-party direct when the key is set
    // (the most authentic "what would ChatGPT/Claude/Gemini actually say" signal).
    // Otherwise route via OpenRouter so the chain still completes for that engine.
    let rawResponse = '';
    let via: 'direct' | 'openrouter' = 'openrouter';
    const rawDirectKey = slot.directKeyEnv ? (process.env[slot.directKeyEnv] || '').trim() : '';
    // OpenAI/Anthropic go through OpenRouter when it is configured (see lib/openRouterChat.ts).
    const directKey = slot.directKeyEnv === 'GEMINI_API_KEY' || useDirectVendorKey(rawDirectKey) ? rawDirectKey : '';

    if (directKey) {
        try {
            rawResponse = await callDirectByEngine(slot.engineLabel, query, systemPrompt, directKey, slot.timeoutMs);
            via = 'direct';
        } catch (err: any) {
            console.warn(
                `[ExistenceProbe] ${slot.engineLabel} direct call failed (${err?.message || err}); falling back to OpenRouter`,
            );
            rawResponse = '';
        }
    }

    if (!rawResponse.trim()) {
        try {
            rawResponse = await callAIProvider({
                provider: 'openrouter',
                model: slot.openRouterModel,
                prompt: query,
                apiKey,
                endpoint: OPENROUTER_ENDPOINT,
                // The engine answers the user's query in prose; json_object mode made
                // every OpenRouter probe fail and fall back to the heuristic.
                opts: { max_tokens: 500, temperature: PROBE_TEMPERATURE, systemPrompt, responseFormat: 'text' },
            }) ?? '';
            via = 'openrouter';
        } catch {
            rawResponse = '';
        }
    }

    if (!rawResponse.trim()) {
        return probeAIFallback(brandName, slot.modelId, slot.engineLabel, '', 'no response from engine');
    }

    // Step 2: Score the response. Use a cheap analyzer over OpenRouter so the
    // mention/cited extraction is consistent across engines and independent of
    // which engine produced the answer.
    const analysisPrompt = renderPrompt('existence.probe_analysis', {
        query,
        queryType,
        queryRationale: rationale,
        brandName,
        url: targetUrl,
        primaryEntity,
        aiResponse: rawResponse.slice(0, 2000),
        model: slot.modelId,
    });

    let analysisRaw = '';
    try {
        analysisRaw = await callAIProvider({
            provider: 'openrouter',
            model: PROBE_ANALYSIS_MODEL,
            prompt: analysisPrompt.prompt,
            apiKey,
            endpoint: OPENROUTER_ENDPOINT,
            opts: { max_tokens: PROBE_MAX_TOKENS, temperature: 0.1 },
        }) ?? '';
    } catch {
        return heuristicFromRaw(rawResponse, brandName, targetUrl, slot.modelId, slot.engineLabel, via, canonicalEntity);
    }

    try {
        const cleaned = analysisRaw.trim()
            .replace(/^```(?:json)?\s*\n?/i, '')
            .replace(/\n?```\s*$/i, '');
        const parsed = JSON.parse(cleaned);
        return {
            model: slot.modelId,
            engine: slot.engineLabel,
            via,
            mentioned: Boolean(parsed.mentioned),
            cited: Boolean(parsed.cited),
            position: typeof parsed.position === 'number' ? parsed.position : null,
            excerpt: typeof parsed.excerpt === 'string' ? parsed.excerpt : null,
            competitorsInstead: Array.isArray(parsed.competitors_instead)
                ? parsed.competitors_instead.slice(0, 8)
                : [],
            confidence: typeof parsed.confidence === 'number'
                ? Math.max(0, Math.min(1, parsed.confidence))
                : 0.5,
            absenceReason: typeof parsed.absence_reason === 'string' ? parsed.absence_reason : null,
            rawResponse,
        };
    } catch {
        return heuristicFromRaw(rawResponse, brandName, targetUrl, slot.modelId, slot.engineLabel, via, canonicalEntity);
    }
}

function heuristicFromRaw(
    rawResponse: string,
    brandName: string,
    targetUrl: string,
    model: string,
    engine: ProbeEngine,
    via: 'direct' | 'openrouter',
    canonicalEntity?: CanonicalPageIdentity,
): ProbeAIResult {
    const domainMatch = rawResponse.toLowerCase().includes(extractDomain(targetUrl).toLowerCase());
    const brandMatch = canonicalEntity
        ? textContainsBrand(rawResponse, canonicalEntity)
        : rawResponse.toLowerCase().includes(brandName.toLowerCase());
    const mentionedHeuristic = brandMatch || domainMatch;
    return {
        model,
        engine,
        via,
        mentioned: mentionedHeuristic,
        cited: false,
        position: null,
        excerpt: null,
        competitorsInstead: [],
        confidence: 0.3,
        absenceReason: mentionedHeuristic ? null : 'Brand not detected in response (heuristic fallback)',
        rawResponse,
    };
}

function probeAIFallback(
    _brandName: string,
    model: string,
    engine: ProbeEngine,
    rawResponse = '',
    reason = 'AI probe failed, no response from model',
): ProbeAIResult {
    return {
        model,
        engine,
        via: 'openrouter',
        mentioned: false,
        cited: false,
        position: null,
        excerpt: null,
        competitorsInstead: [],
        confidence: 0,
        absenceReason: reason,
        rawResponse,
    };
}

// ── First-party direct callers ────────────────────────────────────────────────

async function callDirectByEngine(
    engine: ProbeEngine,
    query: string,
    systemPrompt: string,
    apiKey: string,
    timeoutMs: number,
): Promise<string> {
    if (engine === 'chatgpt') return callOpenAIDirect(query, systemPrompt, apiKey, timeoutMs);
    if (engine === 'claude') return callAnthropicDirect(query, systemPrompt, apiKey, timeoutMs);
    if (engine === 'google_ai') return callGeminiDirect(query, systemPrompt, apiKey, timeoutMs);
    throw new Error(`No direct caller for engine ${engine}`);
}

async function callOpenAIDirect(query: string, systemPrompt: string, apiKey: string, timeoutMs: number): Promise<string> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            signal: ctl.signal,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model: 'gpt-4o-mini',
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: query },
                ],
                temperature: PROBE_TEMPERATURE,
                max_tokens: 500,
            }),
        });
        if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
        const j = await res.json() as any;
        return String(j?.choices?.[0]?.message?.content || '');
    } finally {
        clearTimeout(timer);
    }
}

async function callAnthropicDirect(query: string, systemPrompt: string, apiKey: string, timeoutMs: number): Promise<string> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            signal: ctl.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
                model: 'claude-sonnet-4-5',
                system: systemPrompt,
                messages: [{ role: 'user', content: query }],
                temperature: PROBE_TEMPERATURE,
                max_tokens: 500,
            }),
        });
        if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
        const j = await res.json() as any;
        const blocks = Array.isArray(j?.content) ? j.content : [];
        return blocks.map((b: any) => (typeof b?.text === 'string' ? b.text : '')).join('');
    } finally {
        clearTimeout(timer);
    }
}

async function callGeminiDirect(query: string, systemPrompt: string, apiKey: string, timeoutMs: number): Promise<string> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
            method: 'POST',
            signal: ctl.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { role: 'system', parts: [{ text: systemPrompt }] },
                contents: [{ role: 'user', parts: [{ text: query }] }],
                generationConfig: { temperature: PROBE_TEMPERATURE, maxOutputTokens: 500 },
            }),
        });
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const j = await res.json() as any;
        const parts = j?.candidates?.[0]?.content?.parts ?? [];
        return parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
    } finally {
        clearTimeout(timer);
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function extractDomain(url: string): string {
    try {
        return new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '');
    } catch {
        return url.split('/')[0].replace(/^www\./, '');
    }
}
