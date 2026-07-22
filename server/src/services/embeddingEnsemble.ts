import embedAll, { CitationEmbeddingSet, EmbeddingProvider } from '../../../shared/dist/services/embedAll.js';
import { MODEL_REGISTRY } from '../../../shared/dist/services/embedAll.js';

export interface EmbeddingConsensusResult {
    vectors: CitationEmbeddingSet;
    ecsScore: number; // 0..1
    consensusScore?: number; // alias for ecsScore
    modelScores: Record<string, number>; // per-model score against centroid (0..1)
    modelsUsed: string[]; // provider model names
    agreement: number; // 0..1, 1 == high agreement
    semanticAlignment: number; // mean similarity 0..1
}

function dot(a: number[], b: number[]) {
    const n = Math.min(a.length, b.length);
    let s = 0;
    for (let i = 0; i < n; i++) s += a[i] * b[i];
    return s;
}

function norm(a: number[]) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * a[i];
    return Math.sqrt(s) || 1e-12;
}

function cosine(a: number[], b: number[]) {
    return dot(a, b) / (norm(a) * norm(b));
}

function centroid(vectors: number[][]) {
    if (vectors.length === 0) return [];
    const L = Math.max(...vectors.map((v) => v.length));
    const c = new Array(L).fill(0);
    for (const v of vectors) {
        for (let i = 0; i < v.length; i++) c[i] += v[i];
    }
    for (let i = 0; i < c.length; i++) c[i] /= vectors.length;
    return c;
}

/** Compute ECS-style consensus from a map of vectors. */
export function computeECSFromVectors(vset: CitationEmbeddingSet): {
    ecsScore: number;
    modelScores: Record<string, number>;
    modelsUsed: string[];
    meanSimilarity: number;
    variance: number;
} {
    const entries = Object.entries(vset).filter(([, v]) => Array.isArray(v) && v.length > 0) as [string, number[]][];
    if (entries.length === 0) return { ecsScore: 0, modelScores: {}, modelsUsed: [], meanSimilarity: 0, variance: 0 };

    const vecs = entries.map(([, v]) => v as number[]);
    const c = centroid(vecs);
    const rawSims = entries.map(([k, v]) => ({ k, s: Math.max(-1, Math.min(1, cosine(v, c))) }));

    // map similarities from [-1,1] to [0,1]
    const sims01 = rawSims.map((r) => ({ k: r.k, s: (r.s + 1) / 2 }));
    const scores = sims01.map((s) => s.s);
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    const variance = scores.reduce((a, b) => a + (b - mean) * (b - mean), 0) / scores.length;

    // normalize variance to [0,1] — worst-case variance for values in [0,1] is 0.25
    const normVariance = Math.min(1, variance / 0.25);

    // ECS = meanSimilarity * (1 - normalizedVariance)
    let ecs = mean * (1 - normVariance);
    ecs = Math.max(0, Math.min(1, ecs));

    const modelScores: Record<string, number> = {};
    const modelsUsed: string[] = [];
    for (const s of sims01) {
        modelScores[s.k] = Math.max(0, Math.min(1, s.s));
        modelsUsed.push(String(MODEL_REGISTRY[s.k as EmbeddingProvider] ?? s.k));
    }

    return { ecsScore: ecs, modelScores, modelsUsed, meanSimilarity: mean, variance };
}

/**
 * Evaluate embedding consensus for a payload. Respects the feature flag
 * `EMBEDDING_ENSEMBLE_ENABLED` and returns a safe default when disabled
 * or when embeddings cannot be produced.
 */
export async function evaluateEmbeddingConsensus(payload: {
    query?: string;
    brandName?: string;
    url?: string;
    searchResults?: Array<{ url: string; title: string; snippet: string }>;
}): Promise<EmbeddingConsensusResult> {
    const enabled = process.env.EMBEDDING_ENSEMBLE_ENABLED === 'true';
    if (!enabled) {
        return { vectors: {}, ecsScore: 0, consensusScore: 0, modelScores: {}, modelsUsed: [], agreement: 0, semanticAlignment: 0 };
    }

    // Build a textual context for the embedding: prefer query + snippets
    const parts: string[] = [];
    if (payload.query) parts.push(payload.query);
    if (payload.brandName) parts.push(payload.brandName);
    if (payload.searchResults && payload.searchResults.length > 0) {
        for (let i = 0; i < Math.min(3, payload.searchResults.length); i++) {
            const s = payload.searchResults[i];
            parts.push(s.title || '');
            if (s.snippet) parts.push(s.snippet);
        }
    }
    const text = parts.filter(Boolean).join('\n\n') || payload.query || payload.brandName || '';

    try {
        const vectors = await embedAll(text);
        const ecsResult = computeECSFromVectors(vectors as CitationEmbeddingSet);

        const agreement = Math.max(0, 1 - Math.sqrt(ecsResult.variance));
        const semanticAlignment = ecsResult.meanSimilarity;

        const result: EmbeddingConsensusResult = {
            vectors: vectors as CitationEmbeddingSet,
            ecsScore: ecsResult.ecsScore,
            consensusScore: ecsResult.ecsScore,
            modelScores: ecsResult.modelScores,
            modelsUsed: ecsResult.modelsUsed,
            agreement,
            semanticAlignment,
        };

        // Emit Langfuse trace if configured (non-blocking)
        try {
            const tracePayload = {
                service: 'cite-ledger',
                provider: 'openrouter',
                api_key_alias: process.env.CITE_LEDGER_KEY ? 'CITE_LEDGER_KEY' : (process.env.OPENROUTER_API_KEY ? 'OPENROUTER_API_KEY' : null),
                model_list: result.modelsUsed,
                task: 'embedding_consensus',
                ecs: result.ecsScore,
                agreement: result.agreement,
            };
            await sendLangfuseTrace({ type: 'embedding_consensus', payload: tracePayload });
        } catch {
            // ignore tracing failures
        }

        return result;
    } catch (err) {
        // Non-blocking: return empty result on failures.
        return { vectors: {}, ecsScore: 0, consensusScore: 0, modelScores: {}, modelsUsed: [], agreement: 0, semanticAlignment: 0 };
    }
}

async function sendLangfuseTrace(trace: { type: string; payload: Record<string, any> }) {
    const key = process.env.LANGFUSE_API_KEY;
    const url = process.env.LANGFUSE_API_URL;
    if (!key || !url) return;
    try {
        await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify(trace),
        });
    } catch {
        // best-effort
    }
}

export default evaluateEmbeddingConsensus;
