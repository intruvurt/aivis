import type { RetrievalAdapter } from '../interfaces.js';
import type { RetrievalSignal } from '@aivis/shared-types/types/retrieval.js';
import { openRouterChat, hasOpenRouterKey, OPENROUTER_EQUIVALENTS } from '../../../lib/openRouterChat.js';

/**
 * ChatGPT-family retrieval probe. Runs the OpenAI model through OpenRouter with
 * the web plugin and reports the url_citation sources it returned. (It used to
 * post the OpenRouter key to api.openai.com, which always failed.)
 */
export class OpenAIAdapter implements RetrievalAdapter {
    provider = 'openai';

    async probe(query: string, targetUrl: string, opts?: { timeoutMs?: number }): Promise<RetrievalSignal[]> {
        if (!hasOpenRouterKey()) return [];
        const started = Date.now();
        try {
            const r = await openRouterChat({
                model: OPENROUTER_EQUIVALENTS.openai,
                prompt: query,
                maxTokens: 400,
                timeoutMs: opts?.timeoutMs ?? 2500,
                webSearch: true,
                title: 'AiVIS Retrieval Probe',
            });
            const latencyMs = Date.now() - started;
            return r.citedUrls.slice(0, 5).map((u, i) => ({
                provider: this.provider,
                query,
                found: true,
                rank: i + 1,
                citedUrl: u,
                confidence: 0.75,
                latencyMs,
                metadata: { raw: u, model: r.model, targetUrl },
            }));
        } catch {
            return [];
        }
    }
}

export default OpenAIAdapter;
