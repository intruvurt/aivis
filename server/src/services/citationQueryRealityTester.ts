import { reasoningControlFor } from '../lib/reasoningBudget.js';
import axios from 'axios';
import { chatWithFallback, scoreAnswerPresence } from '../config/aiFallbacks.js';

/**
 * Citation Query Reality Tester
 *
 * End-to-end methodology:
 *
 * 1) Query generation without brand seeding
 *    `generateNicheQueries` asks a low-cost model for 3-5 natural queries a real
 *    person would use before selecting a brand. The prompt explicitly forbids
 *    naming brands. This tests discoverability, not recall.
 *
 * 2) Grounded multi-engine execution with structured citations
 *    Each query runs against web-grounded engines via OpenRouter. Citation
 *    evidence is read from `message.annotations` entries where
 *    `type === "url_citation"`, which is a stronger signal than regex-scanning
 *    prose.
 *
 * 3) Stochastic control via repeated runs
 *    Search ranking and model sampling are both stochastic. The default run plan
 *    (`queryCount=5`, `runsPerQuery=2`, `engines=5`) produces rates rather than
 *    one-shot pass/fail conclusions.
 *
 * 4) Miss diagnosis
 *    For uncited queries, `diagnoseUncitedQueries` compares the query against
 *    brand page chunks using embeddings.
 *    - low similarity: likely content-topicality gap
 *    - adequate similarity but competitors cited: likely structural/technical gap
 *
 * Interpretation caveat:
 * - These are directional proxies across comparable grounded LLM surfaces, not
 *   byte-identical replicas of ChatGPT Search or Google AI Overviews internals.
 *
 * Cost caveat:
 * - Default settings can be meaningful at scale; tune `queryCount` and
 *   `runsPerQuery` for iteration vs confidence.
 *
 * Threshold caveat:
 * - `contentGapThreshold` defaults to 0.35 as a starting heuristic and should be
 *   calibrated on known covered/uncovered query sets for your chunking/model mix.
 *
 * Example:
 * ```ts
 * const report = await runCitationTest({
 *   brand: 'Acme',
 *   brandAliases: ['Acme Co', 'AcmeCo'],
 *   domain: 'acme.com',
 *   category: 'project management software for small teams',
 * });
 *
 * const diagnosis = await diagnoseUncitedQueries(report, brandPageChunks);
 * ```
 */

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || '';
const OPENROUTER_CHAT_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export type CitationEngine = {
    id: string;
    model: string;
    plugins: Array<Record<string, unknown>>;
    note: string;
};

export const DEFAULT_CITATION_ENGINES: CitationEngine[] = [
    {
        id: 'perplexity-sonar',
        model: 'perplexity/sonar',
        plugins: [{ id: 'web' }],
        note: 'Same model family behind perplexity.ai default search - closest 1:1 proxy here.',
    },
    {
        id: 'gemini-native-search',
        model: 'google/gemini-3.8-flash',
        plugins: [{ id: 'web', engine: 'native' }],
        note: 'Google Search grounding - directional proxy for AI Overviews/AI Mode, not identical ranking.',
    },
    {
        id: 'gpt5mini-native-search',
        model: 'openai/gpt-5-mini',
        plugins: [{ id: 'web', engine: 'native' }],
        note: 'OpenAI native web search - proxy for ChatGPT search, not the exact same retrieval stack.',
    },
    {
        id: 'claude-sonnet-native-search',
        model: 'anthropic/claude-sonnet-4.5',
        plugins: [{ id: 'web', engine: 'native' }],
        note: 'Anthropic native web search grounding.',
    },
    {
        id: 'grok-native-search',
        model: 'x-ai/grok-4.3',
        plugins: [{ id: 'web', engine: 'native' }],
        note: 'xAI native web + X/Twitter search grounding.',
    },
];

export async function generateNicheQueries(
    category: string,
    context = '',
    count = 5,
): Promise<string[]> {
    const prompt = `You are simulating a real potential customer, not an AI, researching options before they've picked a brand.

Category: ${category}
${context ? `Additional context: ${context}\n` : ''}
Write ${count} natural-language search queries a real person would type into Google, ChatGPT, or Perplexity while researching this category - queries typed BEFORE they know which brand they want.

Rules:
- Do NOT name any specific brand, company, or product anywhere in any query.
- Vary intent across the set: include at least one "best/top X" query, one framed around a specific use case or audience (e.g. "for beginners", "for a small team", "under $X"), one comparison-style query comparing types/approaches (not named brands), and one buying-decision or recommendation question.
- Phrase them exactly as a real person types them - casual grammar is fine.
- Return ONLY valid JSON: {"queries": ["...", "...", ...]} with exactly ${count} items, nothing else.`;

    // Citation tests are Alignment+, so this runs on a paid chain (GPT-5 Mini
    // first). Without a tier, chatWithFallback defaults to the free-only
    // Observer policy.
    const { content } = await chatWithFallback('openai/gpt-5-mini', prompt, {
        tier: 'starter',
        temperature: 0.8,
        responseFormat: 'json_object',
        maxTokens: 500,
    });

    const parsed = parseJsonContent(content);
    const queries = parsed?.queries;
    if (!Array.isArray(queries) || queries.length === 0) {
        throw new Error('Query generation returned no usable queries');
    }

    return queries
        .map((item) => String(item || '').trim())
        .filter(Boolean)
        .slice(0, count);
}

type CitedSource = { url: string; domain: string; title?: string };
type RawCitationResponse = { content: string; citedSources: CitedSource[]; finishReason: string | null };

type OpenRouterAnnotation = {
    type?: string;
    url_citation?: {
        url?: string;
        title?: string;
    };
};

type OpenRouterMessage = {
    content?: string;
    annotations?: OpenRouterAnnotation[];
};

type OpenRouterChoice = {
    message?: OpenRouterMessage;
    finish_reason?: string | null;
};

type OpenRouterError = string | { message?: string };

type OpenRouterChatPayload = {
    choices?: OpenRouterChoice[];
    error?: OpenRouterError;
};

function normalizeDomain(domain: string): string {
    return domain.toLowerCase().replace(/^www\./, '');
}

function parseJsonContent(content: unknown): Record<string, unknown> {
    if (typeof content === 'string') {
        return JSON.parse(content) as Record<string, unknown>;
    }
    if (typeof content === 'object' && content !== null) {
        return content as Record<string, unknown>;
    }
    throw new Error('Expected JSON object content from model');
}

async function openrouterChatRaw(
    prompt: string,
    model: string,
    plugins: Array<Record<string, unknown>>,
    timeoutMs = 25_000,
): Promise<RawCitationResponse> {
    if (!OPENROUTER_API_KEY) {
        throw new Error('OpenRouter API key not configured (OPENROUTER_API_KEY)');
    }

    const requestBody: Record<string, unknown> = {
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        max_tokens: 1200,
        stream: false,
        plugins,
    };
    const reasoning = reasoningControlFor(String(model));
    if (reasoning) requestBody.reasoning = reasoning;

    const response = await axios.post<string | OpenRouterChatPayload>(OPENROUTER_CHAT_ENDPOINT, requestBody, {
        headers: {
            Authorization: `Bearer ${OPENROUTER_API_KEY}`,
            'HTTP-Referer': 'https://aivis.biz',
            'X-Title': 'AiVIS Cite Ledger - Citation Query Tester',
            'Content-Type': 'application/json',
        },
        timeout: timeoutMs,
        responseType: 'text',
    });

    const parsed: OpenRouterChatPayload =
        typeof response.data === 'string'
            ? (JSON.parse(response.data) as OpenRouterChatPayload)
            : response.data;

    if (parsed.error) {
        const message =
            typeof parsed.error === 'string'
                ? parsed.error
                : parsed.error?.message || JSON.stringify(parsed.error);
        throw new Error(`OpenRouter error: ${message}`);
    }

    const message = parsed.choices?.[0]?.message;
    const finishReason = parsed.choices?.[0]?.finish_reason ?? null;
    let content = message?.content || '';
    content = content.replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();

    const annotations = Array.isArray(message?.annotations) ? message.annotations : [];
    const citedSources: CitedSource[] = [];
    for (const annotation of annotations) {
        if (annotation?.type === 'url_citation' && annotation?.url_citation?.url) {
            try {
                const host = new URL(annotation.url_citation.url).hostname;
                citedSources.push({
                    url: annotation.url_citation.url,
                    domain: normalizeDomain(host),
                    title: annotation.url_citation.title,
                });
            } catch {
                // Skip malformed annotation URLs.
            }
        }
    }

    if (citedSources.length === 0) {
        const linkPattern = /\[([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\]\((https?:\/\/[^\s)]+)\)/g;
        let match: RegExpExecArray | null;
        while ((match = linkPattern.exec(content)) !== null) {
            try {
                const host = new URL(match[2]).hostname;
                citedSources.push({ url: match[2], domain: normalizeDomain(host) });
            } catch {
                // Skip malformed extracted links.
            }
        }
    }

    return { content, citedSources, finishReason };
}

function brandMentionedInText(text: string, brand: string, aliases: string[]): boolean {
    const names = [brand, ...aliases].map((name) => name.toLowerCase().trim()).filter(Boolean);
    const lower = text.toLowerCase();
    return names.some((name) => lower.includes(name));
}

export type QueryCitationResult = {
    query: string;
    engineId: string;
    runIndex: number;
    brandMentioned: boolean;
    brandCited: boolean;
    citationRank: number | null;
    citedDomains: string[];
    answerExcerpt: string;
};

export type CitationTestReport = {
    brand: string;
    domain: string;
    category: string;
    queries: string[];
    results: QueryCitationResult[];
    citationRateByQuery: { query: string; citedRuns: number; totalRuns: number; rate: number }[];
    overallCitationRate: number;
    topCompetitorDomains: { domain: string; count: number }[];
};

export async function runCitationTest(params: {
    brand: string;
    brandAliases?: string[];
    domain: string;
    category: string;
    context?: string;
    engines?: CitationEngine[];
    runsPerQuery?: number;
    queryCount?: number;
}): Promise<CitationTestReport> {
    const {
        brand,
        brandAliases = [],
        domain,
        category,
        context = '',
        engines = DEFAULT_CITATION_ENGINES,
        runsPerQuery = 2,
        queryCount = 5,
    } = params;

    const targetDomain = normalizeDomain(domain);
    const queries = await generateNicheQueries(category, context, queryCount);

    const results: QueryCitationResult[] = [];
    const competitorDomainCounts = new Map<string, number>();

    for (const query of queries) {
        for (const engine of engines) {
            for (let runIndex = 0; runIndex < runsPerQuery; runIndex += 1) {
                try {
                    const { content, citedSources } = await openrouterChatRaw(query, engine.model, engine.plugins);
                    const citedDomains = citedSources.map((source) => source.domain);
                    const brandCitedIdx = citedDomains.findIndex((value) => value === targetDomain);
                    const mentioned = brandMentionedInText(content, brand, brandAliases);

                    citedDomains.forEach((value) => {
                        if (value !== targetDomain) {
                            competitorDomainCounts.set(value, (competitorDomainCounts.get(value) || 0) + 1);
                        }
                    });

                    results.push({
                        query,
                        engineId: engine.id,
                        runIndex,
                        brandMentioned: mentioned,
                        brandCited: brandCitedIdx !== -1,
                        citationRank: brandCitedIdx === -1 ? null : brandCitedIdx + 1,
                        citedDomains,
                        answerExcerpt: content.slice(0, 400),
                    });
                } catch (error: unknown) {
                    const message = error instanceof Error ? error.message : String(error);
                    console.warn(`[CitationTest] ${engine.id} failed on "${query}": ${message}`);
                    results.push({
                        query,
                        engineId: engine.id,
                        runIndex,
                        brandMentioned: false,
                        brandCited: false,
                        citationRank: null,
                        citedDomains: [],
                        answerExcerpt: `[engine error: ${message || 'unknown'}]`,
                    });
                }
            }
        }
    }

    const citationRateByQuery = queries.map((query) => {
        const rows = results.filter((result) => result.query === query);
        const citedRuns = rows.filter((result) => result.brandCited).length;
        return {
            query,
            citedRuns,
            totalRuns: rows.length,
            rate: rows.length ? citedRuns / rows.length : 0,
        };
    });

    const totalCited = results.filter((result) => result.brandCited).length;
    const overallCitationRate = results.length ? totalCited / results.length : 0;

    const topCompetitorDomains = Array.from(competitorDomainCounts.entries())
        .map(([value, count]) => ({ domain: value, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);

    return {
        brand,
        domain: targetDomain,
        category,
        queries,
        results,
        citationRateByQuery,
        overallCitationRate,
        topCompetitorDomains,
    };
}

export type UncitedDiagnosis = {
    query: string;
    brandContentSimilarity: number;
    bestCompetitorDomain: string | null;
    likelyGapType: 'content-topicality' | 'structural-or-technical' | 'insufficient-data';
    note: string;
};

export async function diagnoseUncitedQueries(
    report: CitationTestReport,
    brandPageChunks: string[],
    contentGapThreshold = 0.35,
): Promise<UncitedDiagnosis[]> {
    const diagnoses: UncitedDiagnosis[] = [];

    for (const row of report.citationRateByQuery) {
        if (row.rate > 0) continue;

        try {
            const { bestScore } = await scoreAnswerPresence(row.query, brandPageChunks);

            const competitorRows = report.results.filter(
                (result) => result.query === row.query && result.citedDomains.length > 0,
            );
            const competitorTally = new Map<string, number>();
            competitorRows.forEach((result) => {
                result.citedDomains.forEach((value) => {
                    competitorTally.set(value, (competitorTally.get(value) || 0) + 1);
                });
            });
            const bestCompetitorDomain =
                Array.from(competitorTally.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

            let likelyGapType: UncitedDiagnosis['likelyGapType'];
            let note: string;

            if (bestScore < contentGapThreshold) {
                likelyGapType = 'content-topicality';
                note = `Best-matching page content only scored ${bestScore.toFixed(2)} similarity to this query - the page likely doesn't address this angle yet.`;
            } else if (bestCompetitorDomain) {
                likelyGapType = 'structural-or-technical';
                note = `Page content is topically relevant (${bestScore.toFixed(2)} similarity) but wasn't cited while ${bestCompetitorDomain} was - run the schema/crawlability/authority audit on this page next.`;
            } else {
                likelyGapType = 'insufficient-data';
                note = 'Content looks relevant but no competitor was consistently cited either - may just need more runs.';
            }

            diagnoses.push({
                query: row.query,
                brandContentSimilarity: bestScore,
                bestCompetitorDomain,
                likelyGapType,
                note,
            });
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            diagnoses.push({
                query: row.query,
                brandContentSimilarity: 0,
                bestCompetitorDomain: null,
                likelyGapType: 'insufficient-data',
                note: `Diagnosis failed: ${message}`,
            });
        }
    }

    return diagnoses;
}
