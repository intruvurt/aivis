/* Shared embedding helper: calls OpenRouter embeddings for multiple models
 * Exports types and `embedAll` which returns embeddings per model.
 * Uses global `fetch` available in Node 18+ runtime.
 */

export type EmbeddingProvider = 'gemini' | 'voyage' | 'nemotron' | 'openai';

export interface CitationEmbeddingSet {
    gemini?: number[];
    voyage?: number[];
    nemotron?: number[];
    openai?: number[];
}

const MODELS: Record<EmbeddingProvider, string> = {
    gemini: 'google/gemini-embedding-001',
    voyage: 'voyage-3-large',
    nemotron: 'nvidia/nemotron-embed-1b',
    openai: 'openai/text-embedding-3-large',
};

export const MODEL_REGISTRY = MODELS;

const DEFAULT_BASE = 'https://openrouter.ai/api/v1';

// Prefer a dedicated CITE_LEDGER_KEY for the cite-ledger pipeline. Fall back
// to OPENROUTER_API_KEY for general usage. Do not log secrets.
const KEY_ALIAS: string | null = process.env.CITE_LEDGER_KEY ? 'CITE_LEDGER_KEY' : process.env.OPENROUTER_API_KEY ? 'OPENROUTER_API_KEY' : null;
const ROUTER_KEY: string | null = process.env.CITE_LEDGER_KEY || process.env.OPENROUTER_API_KEY || null;

if (KEY_ALIAS) {
    // Log presence (no secret). Helpful during startup checks.
    // Keep message minimal and non-sensitive.
    // eslint-disable-next-line no-console
    console.log(`[embedAll] ${KEY_ALIAS} loaded`);
}

function getOpenRouterKey(): string | null {
    return ROUTER_KEY;
}

async function callEmbedding(model: string, input: string, baseUrl: string, key: string): Promise<number[]> {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/embeddings`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({ model, input }),
    });

    if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Embedding request failed: ${res.status} ${res.statusText} ${txt}`);
    }

    const payload = (await res.json()) as any;
    // Expecting OpenRouter-like response: { data: [ { embedding: number[] } ] }
    if (!payload?.data || !Array.isArray(payload.data) || !payload.data[0]?.embedding) {
        throw new Error('Unexpected embedding response shape');
    }

    return payload.data[0].embedding as number[];
}

/**
 * Request embeddings for all configured models in parallel. Uses Promise.allSettled
 * so a missing provider doesn't fail the whole pipeline.
 */
export async function embedAll(text: string): Promise<CitationEmbeddingSet> {
    const key = getOpenRouterKey();
    const baseUrl = process.env.OPENROUTER_API_URL || DEFAULT_BASE;
    if (!key) throw new Error('OPENROUTER_API_KEY not set');

    const tasks = Object.entries(MODELS).map(async ([name, model]) => {
        try {
            const emb = await callEmbedding(model, text, baseUrl, key);
            return { name: name as EmbeddingProvider, emb };
        } catch (err) {
            return { name: name as EmbeddingProvider, error: err instanceof Error ? err.message : String(err) };
        }
    });

    const settled = await Promise.all(tasks);
    const out: CitationEmbeddingSet = {};
    for (const r of settled) {
        if ((r as any).emb) {
            const { name, emb } = r as { name: EmbeddingProvider; emb: number[] };
            out[name] = emb;
        }
    }

    return out;
}

export default embedAll;
