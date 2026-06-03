import axios from 'axios';
import { openrouterPrompt } from '../config/aiProviders.js';
import { sanitizeInput } from '../utils/sanitize.js';
import { safeJsonParse } from '../lib/jsonUtils.js';
import { isSafeExternalUrl } from '../middleware/securityMiddleware.js';

export type PromptEnrichment = {
    discoveredQueries: string[];
    competitorPages: string[];
    citationPatterns: string[];
};

const DEFAULT_MODEL = process.env.OPENROUTER_WEB_SEARCH_MODEL || 'google/gemini-2.5-flash';

// Validate plugin ID at module load , must be a safe identifier string.
// OpenRouter's legacy plugin path uses 'web-search'; the newer server tool ID is 'openrouter:web_search'.
const _rawPluginId = process.env.OPENROUTER_WEB_SEARCH_PLUGIN_ID || 'web-search';
if (!_rawPluginId || !/^[\w:.-]+$/.test(_rawPluginId)) {
    console.warn(`[WebSearchEnrichment] Invalid OPENROUTER_WEB_SEARCH_PLUGIN_ID value "${_rawPluginId}" , enrichment calls will likely fail`);
}
const WEB_SEARCH_PLUGIN_ID = _rawPluginId;

const WEB_SEARCH_MAX_RESULTS = Math.min(
    8,
    Math.max(5, Number(process.env.OPENROUTER_WEB_SEARCH_MAX_RESULTS || 6)),
);

// Enrichment-only prompt: this output is never used as deterministic scoring truth.
// Anti-hallucination constraints are mandatory , only use URLs confirmed in actual search results.
const DEFAULT_SEARCH_PROMPT = [
    'Return top pages that are being cited or ranked for the query.',
    'Prioritize pages that:',
    '- contain structured answers (definitions, steps, FAQ)',
    '- appear in AI-generated answers or featured snippets',
    '- clearly define the topic in the first 100 words',
    '',
    'Return only high-signal pages. Ignore directories, forums, and thin content.',
    '',
    'ANTI-HALLUCINATION CONSTRAINTS (mandatory):',
    '- Only return URLs that appear in the actual search results provided to you.',
    '- Do not invent, guess, or fabricate any URL from memory or training data.',
    '- If a claim is not supported by the search results, explicitly omit it.',
    '- Do not cite any URL that does not appear in the search results.',
].join('\n');

const ENRICHMENT_SCHEMA = {
    name: 'PromptEnrichment',
    schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
            discoveredQueries: {
                type: 'array',
                items: { type: 'string' },
                minItems: 0,
                maxItems: 20,
            },
            competitorPages: {
                type: 'array',
                items: { type: 'string' },
                minItems: 0,
                maxItems: 10,
            },
            citationPatterns: {
                type: 'array',
                items: { type: 'string' },
                minItems: 0,
                maxItems: 10,
            },
        },
        required: ['discoveredQueries', 'competitorPages', 'citationPatterns'],
    },
} as const;

/**
 * Pass 1 schema , retrieval only. The model returns raw URLs + snippets found in
 * actual search results. This intermediate result becomes the grounding context for
 * pass 2, preventing pass 2 from inventing sources from training memory.
 */
const RETRIEVAL_SCHEMA = {
    name: 'WebSearchRetrieval',
    schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
            retrievedPages: {
                type: 'array',
                items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        url: { type: 'string' },
                        snippet: { type: 'string' },
                    },
                    required: ['url', 'snippet'],
                },
                minItems: 0,
                maxItems: 10,
            },
            searchQueries: {
                type: 'array',
                items: { type: 'string' },
                minItems: 0,
                maxItems: 8,
            },
        },
        required: ['retrievedPages', 'searchQueries'],
    },
} as const;

type RetrievalResult = {
    retrievedPages: Array<{ url: string; snippet: string }>;
    searchQueries: string[];
};

/**
 * Source verification layer: HEAD-fetch each candidate URL to confirm it returns
 * HTTP 2xx. Catches hallucinated page paths on real domains (e.g. "openai.com/fake-page").
 * - All URLs pass isSafeExternalUrl() first (SSRF guard).
 * - Per-URL timeout: 2.5 s. Runs in parallel so total wall-time ≈ 2.5 s max.
 * - Falls back to the unverified list on network error so enrichment is never blocked.
 */
async function verifyCompetitorPages(urls: string[]): Promise<string[]> {
    const safeUrls = urls.filter((u) => isSafeExternalUrl(u));
    if (safeUrls.length === 0) return [];
    const results = await Promise.allSettled(
        safeUrls.map(async (url) => {
            const res = await axios.head(url, {
                timeout: 2_500,
                maxRedirects: 3,
                // Never throw on non-2xx , we want to inspect the status ourselves.
                validateStatus: () => true,
            });
            return res.status >= 200 && res.status < 300 ? url : null;
        }),
    );
    return results
        .filter((r): r is PromiseFulfilledResult<string | null> => r.status === 'fulfilled')
        .map((r) => r.value)
        .filter((u): u is string => u !== null);
}

export async function enrichPromptIntelligenceWithWebSearch(args: {
    brandName: string;
    url: string;
    topics: string[];
    count: number;
}): Promise<PromptEnrichment | null> {
    const enabled = process.env.OPENROUTER_WEB_SEARCH_ENABLED === '1';
    const apiKey = process.env.OPEN_ROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY;
    if (!enabled || !apiKey) return null;

    // Sanitize all user-supplied values before prompt injection.
    const safeBrand = sanitizeInput(args.brandName, 120);
    const safeUrl = sanitizeInput(args.url, 300);
    const topicList = args.topics
        .filter(Boolean)
        .slice(0, 8)
        .map((t) => sanitizeInput(t, 80))
        .join(', ');
    const queryCount = Math.max(5, Math.min(20, args.count));

    // ── PASS 1: RETRIEVAL ─────────────────────────────────────────────────────
    // Web-search plugin enabled. Model returns raw retrieved URLs + snippets only.
    // Temperature 0.1 minimises invention. Anti-hallucination constraints in both
    // prompt and search_prompt force the model to anchor output in actual results.
    const retrievalPrompt = [
        `Search for pages currently cited or ranked for queries about: """${safeBrand}"""`,
        `Target URL for context: """${safeUrl}"""`,
        `Topics: """${topicList || 'none'}"""`,
        '',
        'CONSTRAINTS (mandatory):',
        '- Only return URLs that appeared in the actual search results provided to you.',
        '- Do not invent, guess, or fabricate any URL from memory or training data.',
        '- If you cannot find a result for a query, return an empty array for that result.',
        '- Include a snippet (1–2 sentences) per page copied verbatim from the actual result text.',
    ].join('\n');

    let retrievalResult: RetrievalResult | null = null;
    try {
        const pass1Content = await openrouterPrompt(
            retrievalPrompt,
            {},
            0,
            DEFAULT_MODEL,
            600,
            'You are a web retrieval engine. Return only what you actually find in search results. Do not fabricate URLs or snippets.',
            0.1,
            'json_schema',
            9_000,
            undefined,
            RETRIEVAL_SCHEMA,
            [
                {
                    id: WEB_SEARCH_PLUGIN_ID,
                    max_results: WEB_SEARCH_MAX_RESULTS,
                    search_prompt: DEFAULT_SEARCH_PROMPT,
                    prevent_overrides: true,
                },
            ],
        );
        const pass1Parse = safeJsonParse<RetrievalResult>(String(pass1Content || '{}'));
        if (!pass1Parse.ok) {
            const parseError = 'error' in pass1Parse ? pass1Parse.error : 'unknown parse error';
            console.warn('[WebSearchEnrichment] Pass 1 (retrieval) parse failed:', parseError);
        } else {
            retrievalResult = pass1Parse.value;
        }
    } catch (err: any) {
        console.warn('[WebSearchEnrichment] Pass 1 (retrieval) failed (non-fatal):', err?.message || err);
    }

    // ── PASS 2: SYNTHESIS ─────────────────────────────────────────────────────
    // Reasoning-only pass , NO web-search plugin. The model must synthesise
    // exclusively from the context retrieved in pass 1. This prevents the model
    // from fabricating citations it "remembers" from training data.
    const retrievedContext = retrievalResult && (retrievalResult.retrievedPages || []).length > 0
        ? [
              'Retrieved pages (from live search , use ONLY these as sources):',
              ...(retrievalResult.retrievedPages).map(
                  (p, i) => `[${i + 1}] URL: ${p.url}\n    Snippet: ${p.snippet}`,
              ),
              '',
              `Search queries used: ${(retrievalResult.searchQueries || []).join('; ')}`,
          ].join('\n')
        : '(No pages were retrieved in the search pass. Return empty arrays for competitorPages.)';

    const synthesisPrompt = [
        'You are a citation synthesis engine.',
        `Brand: """${safeBrand}"""`,
        `URL: """${safeUrl}"""`,
        `Topics: """${topicList || 'none'}"""`,
        `Return up to ${queryCount} discoveredQueries.`,
        '',
        retrievedContext,
        '',
        'SYNTHESIS CONSTRAINTS (mandatory):',
        '- Only include URLs in competitorPages that appear verbatim in the Retrieved pages list above.',
        '- Do not cite any URL that does not appear in the retrieved results.',
        '- discoveredQueries must be practical, AI-answer-oriented query variants for the brand/topics.',
        '- citationPatterns must describe structural content patterns (e.g. "definition-first answer", "step-by-step guide") , not URLs.',
        '- If a claim is not supported by the retrieved results, omit it entirely.',
    ].join('\n');

    try {
        const pass2Content = await openrouterPrompt(
            synthesisPrompt,
            {},
            0,
            DEFAULT_MODEL,
            900,
            // Grounding system prompt: forbids new searches and training-memory citations.
            [
                'You are a citation synthesis engine grounded strictly in the provided retrieved results.',
                'Ground all claims in the provided search results only.',
                'Do not search the web. Do not use training knowledge to invent URLs.',
                'If a claim is not supported by the retrieved results, explicitly omit it.',
                'Do not cite any URL that does not appear in the retrieved results provided.',
            ].join('\n'),
            0.1,
            'json_schema',
            10_000,
            undefined,
            ENRICHMENT_SCHEMA,
            [], // NO plugins , reasoning-only pass
        );

        const parseResult = safeJsonParse<PromptEnrichment>(String(pass2Content || '{}'));
        if (!parseResult.ok) {
            const errorResult = parseResult as { ok: false; error: string };
            console.warn('[WebSearchEnrichment] Pass 2 (synthesis) parse failed:', errorResult.error);
            return null;
        }
        const parsed = parseResult.value;

        const rawCompetitorPages = Array.isArray(parsed.competitorPages)
            ? parsed.competitorPages.map((q) => String(q).trim()).filter(Boolean)
            : [];

        // ── SOURCE VERIFICATION LAYER ─────────────────────────────────────────
        // HEAD-fetch each candidate to confirm it returns HTTP 2xx.
        // Catches hallucinated page paths on real domains ("openai.com/invented-path").
        // Falls back to unverified list on network error , enrichment is never blocked.
        const verifiedPages = rawCompetitorPages.length > 0
            ? await verifyCompetitorPages(rawCompetitorPages).catch((err: any) => {
                console.warn('[WebSearchEnrichment] URL verification failed (non-fatal):', err?.message);
                return rawCompetitorPages;
            })
            : [];

        const verifiedCount = verifiedPages.length;
        const droppedCount = rawCompetitorPages.length - verifiedCount;

        const result: PromptEnrichment = {
            discoveredQueries: Array.isArray(parsed.discoveredQueries)
                ? parsed.discoveredQueries.map((q) => String(q).trim()).filter(Boolean)
                : [],
            competitorPages: verifiedPages,
            citationPatterns: Array.isArray(parsed.citationPatterns)
                ? parsed.citationPatterns.map((q) => String(q).trim()).filter(Boolean)
                : [],
        };

        console.log(
            `[WebSearchEnrichment] enrichment complete: discoveredQueries=${result.discoveredQueries.length}` +
            ` competitorPages=${result.competitorPages.length} (verified=${verifiedCount} dropped=${droppedCount})` +
            ` citationPatterns=${result.citationPatterns.length}` +
            ` maxResults=${WEB_SEARCH_MAX_RESULTS}`,
        );
        return result;
    } catch (err: any) {
        console.warn('[WebSearchEnrichment] Pass 2 (synthesis) failed:', err?.message || err);
        return null;
    }
}
