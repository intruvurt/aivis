import { createHash } from 'crypto';
import httpFetch from '../lib/httpClient.js';
import { EMBEDDING_FALLBACK_CHAIN } from '../config/aiFallbacks.js';
import { useDirectVendorKey } from '../lib/openRouterChat.js';

export interface EmbeddingResult {
    embedding: number[];
    model: string;
    provider: 'openai' | 'openrouter' | 'local-fallback';
    dimensions: number;
    fromFallback?: boolean;
}

// Direct OpenAI embeddings only when OpenRouter is not configured (or
// PREFER_DIRECT_AI_KEYS=true); OpenRouter serves openai/text-embedding-3-small.
const OPENAI_KEY = useDirectVendorKey(process.env.OPENAI_API_KEY) ? (process.env.OPENAI_API_KEY || '') : '';
const OPENROUTER_KEY = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';

const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const OPENROUTER_BASE_URL = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');

// text-embedding-3-small is the current default on all OpenAI projects; ada-002 is legacy and
// may be blocked on project-scoped keys. Mistral on OpenRouter satisfies no-training data policies.
const OPENAI_EMBEDDING_MODEL = process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';
const OPENROUTER_EMBEDDING_MODEL = process.env.OPENROUTER_EMBEDDING_MODEL || EMBEDDING_FALLBACK_CHAIN[0] || 'openai/text-embedding-3-small';
const OPENROUTER_EMBEDDING_FALLBACK_MODELS = [
    OPENROUTER_EMBEDDING_MODEL,
    ...EMBEDDING_FALLBACK_CHAIN.filter((model) => model !== OPENROUTER_EMBEDDING_MODEL),
];
const OPENAI_MODEL_DENIED_BACKOFF_MS = 15 * 60_000;

let openAiEmbeddingDisabledUntil = 0;

function isOpenAiModelAccessDenied(error: unknown): boolean {
    const message = String((error as Error)?.message || '').toLowerCase();
    return message.includes('model_not_found') ||
        (message.includes('does not have access to model') && message.includes('embedding'));
}

function isFiniteVector(value: unknown): value is number[] {
    return Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'number' && Number.isFinite(item));
}

function buildFallbackEmbedding(text: string, dimensions = 1536): number[] {
    const tokens = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const vector = new Array<number>(dimensions).fill(0);
    if (tokens.length === 0) return vector;

    for (const token of tokens) {
        const digest = createHash('sha256').update(token).digest();
        for (let i = 0; i < digest.length; i += 1) {
            const bucket = digest[i] % dimensions;
            const signedSignal = digest[(i + 11) % digest.length] % 2 === 0 ? 1 : -1;
            vector[bucket] += signedSignal * ((digest[i] / 255) + 0.1);
        }
    }

    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    if (norm <= 1e-9) return vector;
    return vector.map((value) => Number((value / norm).toFixed(6)));
}

async function embedViaOpenAI(text: string): Promise<EmbeddingResult> {
    const response = await httpFetch(`${OPENAI_BASE_URL}/embeddings`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${OPENAI_KEY}`,
        },
        body: JSON.stringify({
            model: OPENAI_EMBEDDING_MODEL,
            input: text,
        }),
        timeoutMs: 20_000,
        attempts: 2,
    } as any);

    if (!response.ok) {
        const message = await response.text().catch(() => 'Failed to read error body');
        throw new Error(`OpenAI embeddings failed (${response.status}): ${message.slice(0, 240)}`);
    }

    const json = await response.json() as { data?: Array<{ embedding?: unknown }>; model?: string };
    const embedding = json?.data?.[0]?.embedding;
    if (!isFiniteVector(embedding)) {
        throw new Error('OpenAI embeddings response did not include a valid embedding vector');
    }

    return {
        embedding,
        model: String(json.model || OPENAI_EMBEDDING_MODEL),
        provider: 'openai',
        dimensions: embedding.length,
    };
}

async function embedViaOpenRouter(text: string): Promise<EmbeddingResult> {
    const errors: string[] = [];

    for (const model of OPENROUTER_EMBEDDING_FALLBACK_MODELS) {
        const response = await httpFetch(`${OPENROUTER_BASE_URL}/embeddings`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENROUTER_KEY}`,
                'HTTP-Referer': process.env.FRONTEND_URL || 'https://aivis.biz',
                'X-Title': 'AiVIS Cite Ledger EntityOS',
            },
            body: JSON.stringify({
                model,
                input: text,
                // Prefer Azure (ZDR-compliant); fall back to first-party OpenAI if Azure is unavailable.
                provider: { order: ['Azure', 'OpenAI'], allow_fallbacks: true },
            }),
            timeoutMs: 20_000,
            attempts: 2,
        } as any);

        if (!response.ok) {
            const message = await response.text().catch(() => 'Failed to read error body');
            errors.push(`${model}: (${response.status}) ${message.slice(0, 140)}`);
            continue;
        }

        const json = await response.json() as { data?: Array<{ embedding?: unknown }>; model?: string };
        const embedding = json?.data?.[0]?.embedding;
        if (!isFiniteVector(embedding)) {
            errors.push(`${model}: response missing valid embedding vector`);
            continue;
        }

        if (model !== OPENROUTER_EMBEDDING_MODEL) {
            console.warn(`[EmbeddingService] OpenRouter embedding fallback engaged: ${OPENROUTER_EMBEDDING_MODEL} -> ${model}`);
        }

        return {
            embedding,
            model: String(json.model || model),
            provider: 'openrouter',
            dimensions: embedding.length,
            fromFallback: model !== OPENROUTER_EMBEDDING_MODEL,
        };
    }

    throw new Error(`OpenRouter embeddings failed across fallback chain: ${errors.join(' | ')}`);
}

/**
 * Primary embedding API used by Entity OS.
 * Preference order:
 * 1) OPENROUTER_API_KEY (or OPENAI_API_KEY when OpenRouter is absent / PREFER_DIRECT_AI_KEYS=true)
 * 2) OPENROUTER_API_KEY
 * 3) deterministic fallback embedding (keeps pipeline online)
 */
export async function embedText(text: string): Promise<EmbeddingResult> {
    const trimmed = String(text || '').trim();
    if (!trimmed) {
        return {
            embedding: buildFallbackEmbedding('empty-text'),
            model: 'local-hash-v1',
            provider: 'local-fallback',
            dimensions: 1536,
            fromFallback: true,
        };
    }

    if (OPENAI_KEY && Date.now() >= openAiEmbeddingDisabledUntil) {
        try {
            return await embedViaOpenAI(trimmed);
        } catch (err) {
            if (isOpenAiModelAccessDenied(err)) {
                openAiEmbeddingDisabledUntil = Date.now() + OPENAI_MODEL_DENIED_BACKOFF_MS;
                console.warn('[EmbeddingService] OpenAI embedding model access denied; temporarily disabling direct OpenAI embedding attempts for 15 minutes.');
            }
            console.warn('[EmbeddingService] OpenAI embedding failed, attempting fallback provider:', (err as Error).message);
        }
    }

    if (OPENROUTER_KEY) {
        try {
            return await embedViaOpenRouter(trimmed);
        } catch (err) {
            console.warn('[EmbeddingService] OpenRouter embedding failed, using local fallback:', (err as Error).message);
        }
    }

    return {
        embedding: buildFallbackEmbedding(trimmed),
        model: 'local-hash-v1',
        provider: 'local-fallback',
        dimensions: 1536,
        fromFallback: true,
    };
}

