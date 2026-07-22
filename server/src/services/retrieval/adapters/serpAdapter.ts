import type { RetrievalAdapter } from '../interfaces.js';
import type { RetrievalSignal } from '../../../../../shared/dist/types/retrieval.js';
import { fetch as nodeFetch } from 'node-fetch';

export class SerpAdapter implements RetrievalAdapter {
    provider = 'serp';

    constructor() { }

    async probe(query: string, targetUrl: string): Promise<RetrievalSignal[]> {
        // Simple SERP adapter: uses no API key; attempts a lightweight fetch to a configured SERP proxy
        const serpUrl = process.env.SERP_PROXY_URL;
        if (!serpUrl) return [];
        try {
            const res = await nodeFetch(`${serpUrl.replace(/\/$/, '')}/search?q=${encodeURIComponent(query)}`, { timeout: 2500 } as any);
            if (!res.ok) return [];
            const body = await res.json();
            const urls: string[] = Array.isArray(body?.results) ? body.results.map((r: any) => r.url).filter(Boolean) : [];
            const now = Date.now();
            return urls.slice(0, 5).map((u, i) => ({ provider: this.provider, query, found: !!u, rank: i + 1, citedUrl: u, confidence: 0.6, latencyMs: Date.now() - now }));
        } catch {
            return [];
        }
    }
}

export default SerpAdapter;
