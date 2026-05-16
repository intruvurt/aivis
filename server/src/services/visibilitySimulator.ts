import crypto from 'node:crypto';
import { callAIProvider, PROVIDERS, FREE_PROVIDERS } from './aiProviders.js';
import type {
    DatasetEntry,
    VisibilitySimulationResult,
} from '../../../shared/types.js';

type QuerySimulationResult = {
    query: string;
    retrievalDecision: 'yes' | 'marginal' | 'no';
    confidencePercent: number;
    simulatedAnswer: string;
    subScores: {
        citationProbability: number;
        semanticUniqueness: number;
        entityAuthority: number;
        crossPageCoherence: number;
        structuredReadiness: number;
    };
    overallScore: number;
    recommendations: string[];
};

function firstProvider() {
    return PROVIDERS[0] || FREE_PROVIDERS[0];
}

function clampScore(value: number, min = 0, max = 100): number {
    if (!Number.isFinite(value)) return min;
    return Math.max(min, Math.min(max, value));
}

function safeJsonObject(raw: string): Record<string, unknown> | null {
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed as Record<string, unknown>
            : null;
    } catch {
        return null;
    }
}

function safeJsonArray(raw: string): unknown[] {
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        const match = raw.match(/\[[\s\S]*\]/);
        if (!match) return [];
        try {
            const parsed = JSON.parse(match[0]);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
}

async function generateSyntheticQueries(entry: DatasetEntry, graphSummary: string): Promise<string[]> {
    const provider = firstProvider();
    const prompt = [
        'You are AiVIS Cite Ledger Query Generator v2.',
        `Given entity: ${entry.title} | URL: ${entry.source_url} | Graph: ${graphSummary}`,
        'Generate 30 realistic user queries across 6 categories:',
        '1) Direct entity discovery',
        '2) Problem-solution intent',
        '3) Comparative alternatives',
        '4) Multi-hop cross-page questions',
        '5) Trust and authority validation',
        '6) Purchase/readiness intent',
        'Return strict JSON array of query strings and nothing else.',
    ].join('\n');

    const raw = await callAIProvider({
        provider: provider.provider,
        model: provider.model,
        apiKey: process.env.OPEN_ROUTER_API_KEY || '',
        prompt,
        opts: { max_tokens: 1200, responseFormat: 'json_object', timeoutMs: 20_000 },
    }).catch(() => '[]');

    const objectPayload = safeJsonObject(raw);
    const fromObject = Array.isArray(objectPayload?.queries) ? objectPayload?.queries as unknown[] : [];
    const fromRaw = safeJsonArray(raw);
    const candidates = (fromObject.length > 0 ? fromObject : fromRaw)
        .map((q) => String(q || '').trim())
        .filter(Boolean);

    return [...new Set(candidates)].slice(0, 30);
}

function parseQuerySimulation(raw: string, query: string): QuerySimulationResult {
    const parsed = safeJsonObject(raw) || {};

    const sub = (parsed.sub_scores && typeof parsed.sub_scores === 'object')
        ? parsed.sub_scores as Record<string, unknown>
        : {};

    const recs = Array.isArray(parsed.recommendations)
        ? parsed.recommendations.map((r) => String(r || '').trim()).filter(Boolean).slice(0, 3)
        : [];

    const decisionRaw = String(parsed.retrieval_decision || 'marginal').toLowerCase();
    const retrievalDecision: 'yes' | 'marginal' | 'no' =
        decisionRaw === 'yes' || decisionRaw === 'no' ? decisionRaw : 'marginal';

    return {
        query,
        retrievalDecision,
        confidencePercent: clampScore(Number(parsed.confidence_percent || 50)),
        simulatedAnswer: String(parsed.simulated_answer || '').slice(0, 1600),
        subScores: {
            citationProbability: clampScore(Number(sub.citation_probability || 0)),
            semanticUniqueness: clampScore(Number(sub.semantic_uniqueness || 0)),
            entityAuthority: clampScore(Number(sub.entity_authority || 0)),
            crossPageCoherence: clampScore(Number(sub.cross_page_coherence || 0)),
            structuredReadiness: clampScore(Number(sub.structured_readiness || 0)),
        },
        overallScore: clampScore(Number(parsed.overall_score || 0)),
        recommendations: recs,
    };
}

async function simulateSingleQuery(
    query: string,
    entry: DatasetEntry,
    graphSummary: string,
    cpernCoherenceScore: number,
): Promise<QuerySimulationResult> {
    const provider = firstProvider();

    const simulationPrompt = [
        'You are a 2026 frontier AI search engine simulator (ChatGPT + Perplexity + Grok hybrid).',
        `Target Content: ${entry.title} | ${entry.source_url}`,
        `Entity Graph Summary: ${graphSummary}`,
        `Reinforced Coherence: ${cpernCoherenceScore}`,
        `User Query: "${query}"`,
        'Return strict JSON with keys:',
        '{',
        '  "retrieval_decision": "yes|marginal|no",',
        '  "confidence_percent": 0-100,',
        '  "simulated_answer": "...",',
        '  "sub_scores": {',
        '    "citation_probability": 0-100,',
        '    "semantic_uniqueness": 0-100,',
        '    "entity_authority": 0-100,',
        '    "cross_page_coherence": 0-100,',
        '    "structured_readiness": 0-100',
        '  },',
        '  "overall_score": 0-100,',
        '  "recommendations": ["top 3 specific actions"]',
        '}',
    ].join('\n');

    const raw = await callAIProvider({
        provider: provider.provider,
        model: provider.model,
        apiKey: process.env.OPEN_ROUTER_API_KEY || '',
        prompt: simulationPrompt,
        opts: { max_tokens: 1000, responseFormat: 'json_object', timeoutMs: 25_000 },
    }).catch(() => '{}');

    return parseQuerySimulation(raw, query);
}

function aggregateVisibilityScore(
    entryId: string,
    sourceUrl: string,
    simulations: QuerySimulationResult[],
    cpernCoherenceScore: number,
): VisibilitySimulationResult {
    const simulationId = crypto.randomUUID();
    const count = Math.max(simulations.length, 1);
    const avg = (selector: (s: QuerySimulationResult) => number) =>
        Math.round((simulations.reduce((sum, s) => sum + selector(s), 0) / count) * 100) / 100;

    const averageOverallScore = avg((s) => s.overallScore);
    const weightedScore = Math.round((averageOverallScore * 0.8 + clampScore(cpernCoherenceScore) * 0.2) * 100) / 100;
    const subScores = {
        citationProbability: avg((s) => s.subScores.citationProbability),
        semanticUniqueness: avg((s) => s.subScores.semanticUniqueness),
        entityAuthority: avg((s) => s.subScores.entityAuthority),
        crossPageCoherence: avg((s) => s.subScores.crossPageCoherence),
        structuredReadiness: avg((s) => s.subScores.structuredReadiness),
    };

    const topGaps = [...simulations]
        .sort((a, b) => a.subScores.citationProbability - b.subScores.citationProbability)
        .slice(0, 5)
        .map((result) => {
            const enginesMissing = result.retrievalDecision === 'yes'
                ? []
                : result.retrievalDecision === 'marginal'
                    ? ['ddg_instant']
                    : ['ddg_web', 'bing_web', 'ddg_instant'];

            const priority: 'critical' | 'high' | 'medium' =
                result.subScores.citationProbability < 35 ? 'critical'
                    : result.subScores.citationProbability < 60 ? 'high'
                        : 'medium';

            return {
                query: result.query,
                citationRate: Math.round(result.subScores.citationProbability * 100) / 100,
                enginesMissing,
                priority,
            };
        });

    const recommendationActions = simulations
        .flatMap((s) => s.recommendations)
        .map((text) => text.trim())
        .filter(Boolean);

    const uniqueRecommendations = [...new Set(recommendationActions)].slice(0, 6);
    const recommendations = uniqueRecommendations.map((action) => ({
        action,
        targetSectionOrPage: sourceUrl || 'content',
        expectedLift: 3,
        rationale: 'Based on low citation probability in simulated retrieval outcomes.',
    }));

    const estimatedLift = Math.round((recommendations.reduce((sum, r) => sum + r.expectedLift, 0) || 0) * 100) / 100;

    return {
        simulationId,
        overallScore: clampScore(weightedScore),
        subScores,
        queryCount: simulations.length,
        topGaps,
        recommendations,
        estimatedLift,
        rawTrace: {
            entryId,
            cpernCoherenceScore,
            queryResults: simulations,
            traceHash: crypto
                .createHash('sha256')
                .update(JSON.stringify({ entryId, simulations, cpernCoherenceScore }), 'utf8')
                .digest('hex'),
        },
        simulatedAt: new Date().toISOString(),
    };
}

export async function runPrePublicationVisibilitySimulation(
    entry: DatasetEntry,
    graphSummary: string,
    cpernCoherenceScore: number,
): Promise<VisibilitySimulationResult> {
    const queries = await generateSyntheticQueries(entry, graphSummary);
    const boundedQueries = queries.slice(0, 25);

    const simulations = await Promise.all(
        boundedQueries.map((q) => simulateSingleQuery(q, entry, graphSummary, cpernCoherenceScore)),
    );

    return aggregateVisibilityScore(entry.id, entry.source_url, simulations, cpernCoherenceScore);
}

