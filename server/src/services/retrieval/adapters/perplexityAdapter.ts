import type { RetrievalAdapter } from '../interfaces.js';
import type { RetrievalSignal } from '../../../../../shared/dist/types/retrieval.js';
import OpenRouterClient from '../../providers/openrouterClient.js';

export class PerplexityAdapter implements RetrievalAdapter {
    provider = 'perplexity';
    client: OpenRouterClient;

    constructor(client?: OpenRouterClient) {
        this.client = client ?? new OpenRouterClient();
    }

    async probe(query: string, targetUrl: string, opts?: { timeoutMs?: number }): Promise<RetrievalSignal[]> {
        // Best-effort: if no API key configured, return empty set (fail-silent)
        if (!this.client.hasKey()) return [];
        const timeout = opts?.timeoutMs ?? 2500;
        try {
            const res = await this.client.post('chat/completions', { model: 'perplexity/sonar', messages: [{ role: 'user', content: query }] }, timeout);
            if (!res.ok) return [];
            const cited = (res.body?.citations ?? []) as string[];
            const now = Date.now();
            return (cited || []).slice(0, 5).map((u, i) => ({
                provider: this.provider,
                query,
                found: !!u,
                rank: i + 1,
                citedUrl: u,
                confidence: 0.8,
                latencyMs: Date.now() - now,
                metadata: { raw: u },
            }));
        } catch {
            return [];
        }
    }
}

export default PerplexityAdapter;
