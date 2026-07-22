import type { RetrievalAdapter } from '../interfaces.js';
import type { RetrievalSignal } from '../../../../../shared/dist/types/retrieval.js';
import OpenRouterClient from '../../providers/openrouterClient.js';

export class OpenAIAdapter implements RetrievalAdapter {
    provider = 'openai';
    client: OpenRouterClient;

    constructor(client?: OpenRouterClient) {
        this.client = client ?? new OpenRouterClient('https://api.openai.com/v1');
    }

    async probe(query: string, targetUrl: string, opts?: { timeoutMs?: number }): Promise<RetrievalSignal[]> {
        // For now, rely on OPENAI_API_KEY presence via CITE_LEDGER_KEY fallback in client
        if (!this.client.hasKey()) return [];
        const timeout = opts?.timeoutMs ?? 2500;
        try {
            // Try OpenAI Responses web_search via OpenRouter proxy if available
            const res = await this.client.post('responses', { model: 'gpt-4o-search-preview', input: query }, timeout);
            if (!res.ok) return [];
            // Parse simple url citations if present
            const body = res.body as any;
            const cited: string[] = [];
            for (const blk of body?.output ?? []) {
                for (const part of blk?.content ?? []) {
                    for (const ann of part?.annotations ?? []) {
                        if (ann?.type === 'url_citation' && ann.url) cited.push(ann.url);
                    }
                }
            }
            const now = Date.now();
            return (cited || []).slice(0, 5).map((u, i) => ({
                provider: this.provider,
                query,
                found: !!u,
                rank: i + 1,
                citedUrl: u,
                confidence: 0.75,
                latencyMs: Date.now() - now,
                metadata: { raw: u },
            }));
        } catch {
            return [];
        }
    }
}

export default OpenAIAdapter;
