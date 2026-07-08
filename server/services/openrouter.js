import { callAIProvider } from "./aiProviders.js";
function buildPrompt(url, scraped) {
    return `You are an AI visibility analyst.\nReturn strictly valid JSON for an AnalysisResponse object.\n\nURL: ${url}\n\nScraped data:\n${JSON.stringify(scraped ?? {}, null, 2)}`;
}
export async function geminiFreeViaOpenRouter(prompt, apiKey, opts = {}) {
    const timeoutMs = opts.timeoutMs ?? 25000;
    const maxAttempts = opts.maxAttempts ?? 2;
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const output = await callAIProvider({
                provider: "openrouter",
                model: "google/gemma-4-31b-it:free",
                prompt,
                apiKey,
                endpoint: "https://openrouter.ai/api/v1/chat/completions",
                timeoutMs,
            });
            if (typeof output === "string" && output.trim()) {
                return output;
            }
            throw new Error("OpenRouter returned empty content");
        }
        catch (err) {
            lastError = err;
            if (attempt < maxAttempts) {
                await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
            }
        }
    }
    const lastErrorMessage = lastError instanceof Error
        ? lastError.message
        : typeof lastError === 'string'
            ? lastError
            : 'unknown';
    throw new Error(`OpenRouter request failed: ${lastErrorMessage}`);
}
export async function analyzeUrlWithOpenRouter(url, scraped, apiKey) {
    const raw = await geminiFreeViaOpenRouter(buildPrompt(url, scraped), apiKey, {
        maxAttempts: 2,
        timeoutMs: 22000,
    });
    const parsed = JSON.parse(raw);
    return parsed;
}
export async function analyzeUrlWithPipeline(url, scraped, apiKey) {
    return analyzeUrlWithOpenRouter(url, scraped, apiKey);
}
