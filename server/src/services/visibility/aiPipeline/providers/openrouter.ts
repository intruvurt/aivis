import type { LLMProvider, LLMRequest, LLMResponse } from './types.js';

const DEFAULT_TIMEOUT = 10_000;
const OPENROUTER_URL = process.env.OPENROUTER_URL || 'https://api.openrouter.ai/v1/chat/completions';
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || process.env.OPENROUTER_KEY;

function timeoutPromise(ms: number) {
    return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));
}

export class OpenRouterProvider implements LLMProvider {
    providerName = 'openrouter';

    async complete(req: LLMRequest): Promise<LLMResponse> {
        if (!OPENROUTER_API_KEY) {
            // No API key in test/dev - fall back to a deterministic simulator
            const text = `Simulated OpenRouter response (no API key) for prompt: ${req.prompt}`;
            return { text, json: { simulated: true }, model: { provider: 'openrouter', model: req.model || 'simulated-model-1' } };
        }

        const payload: any = {
            model: req.model || 'gpt-4o-mini',
            messages: [{ role: 'user', content: req.prompt }],
            max_tokens: req.maxTokens || 1024,
            temperature: typeof req.temperature === 'number' ? req.temperature : 0.0,
        };

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);

        try {
            const res = await Promise.race([
                fetch(OPENROUTER_URL, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
                    },
                    body: JSON.stringify(payload),
                    signal: controller.signal,
                }),
                timeoutPromise(DEFAULT_TIMEOUT),
            ]) as Response;

            clearTimeout(timeout as any);

            if (!res.ok) {
                const text = await res.text().catch(() => '<no body>');
                throw new Error(`OpenRouter error ${res.status}: ${text}`);
            }

            const json = await res.json();
            // Attempt to extract text from known OpenRouter/GPT-like shape
            const content = json?.choices?.[0]?.message?.content || json?.choices?.[0]?.text || JSON.stringify(json);
            const modelId = json?.model || payload.model;

            return { text: String(content), json, model: { provider: 'openrouter', model: String(modelId) } };
        } finally {
            clearTimeout(timeout as any);
        }
    }
}

export default OpenRouterProvider;
