/**
 * retiredModels.ts — OpenRouter model IDs that no longer exist, and what to
 * send instead.
 *
 * Checked against the public catalog (GET https://openrouter.ai/api/v1/models,
 * 470 models) on 15 Dec 2026. Every ID below was referenced by this codebase and
 * was missing from that catalog, so each request to it failed (404 / "no
 * endpoints") and the caller fell through its chain or to a template fallback.
 * For example the citation query generator's four free fallbacks were all
 * retired, so a single Claude Sonnet hiccup dropped straight to templates.
 *
 * Rules for replacements:
 *   - A `:free` model maps to a free model that is still listed, so cost does
 *     not change silently.
 *   - A paid model maps to the closest listed successor from the same vendor.
 *   - A replacement must never itself be retired (enforced by a unit test).
 *
 * Call sites still name models explicitly. resolveLiveModelId() is applied at
 * the two OpenRouter senders (config/aiProviders.ts openrouterPrompt and
 * lib/openRouterChat.ts), so a stale ID anywhere upstream is corrected once,
 * with a single warning per ID.
 */

export const RETIRED_MODEL_REPLACEMENTS: Readonly<Record<string, string>> = {
  // Anthropic
  'anthropic/claude-3-sonnet': 'anthropic/claude-sonnet-4.5',
  'anthropic/claude-3.5-sonnet': 'anthropic/claude-sonnet-4.5',
  'anthropic/claude-sonnet-4': 'anthropic/claude-sonnet-4.5',
  'anthropic/claude-3.5-haiku': 'openai/gpt-4o-mini',
  // DeepSeek
  'deepseek/deepseek-chat-v3-0324:free': 'google/gemma-4-31b-it:free',
  'deepseek/deepseek-r1': 'deepseek/deepseek-v4-pro',
  'deepseek/deepseek-r1:free': 'google/gemma-4-31b-it:free',
  'deepseek/deepseek-v3.2-speciale': 'deepseek/deepseek-v3.2',
  // Google
  'google/gemini-2.0-flash-001': 'google/gemini-3.1-flash-lite',
  'google/gemini-2.0-flash-exp': 'google/gemini-3.1-flash-lite',
  'google/gemini-2.5-flash': 'google/gemini-3.5-flash',
  'google/gemini-2.5-flash:free': 'google/gemma-4-31b-it:free',
  'google/gemini-2.5-pro': 'google/gemini-3.1-pro-preview',
  'google/gemma-2-27b-it:free': 'google/gemma-4-31b-it:free',
  'google/gemma-3-27b-it:free': 'google/gemma-4-31b-it:free',
  // Meta
  'meta-llama/llama-3.1-70b-instruct:free': 'google/gemma-4-31b-it:free',
  'meta-llama/llama-3.1-8b-instruct:free': 'google/gemma-4-26b-a4b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free': 'google/gemma-4-31b-it:free',
  'meta-llama/llama-4-scout:free': 'google/gemma-4-26b-a4b-it:free',
  // Microsoft / Mistral / Qwen / MiniMax / NVIDIA / Cohere / Moonshot
  'microsoft/phi-3.5-mini-instruct:free': 'google/gemma-4-26b-a4b-it:free',
  'mistralai/mistral-nemo:free': 'google/gemma-4-26b-a4b-it:free',
  'mistralai/mistral-small-3.1-24b-instruct:free': 'google/gemma-4-26b-a4b-it:free',
  'mistralai/mistral-small-3.2-24b-instruct-2506': 'mistralai/mistral-small-3.2-24b-instruct',
  'mistralai/mistral-small-latest': 'mistralai/mistral-small-3.2-24b-instruct',
  'mistralai/mistral-large': 'mistralai/mistral-small-3.2-24b-instruct',
  'mistralai/mistral-medium-3.1': 'mistralai/mistral-small-3.2-24b-instruct',
  'qwen/qwen-2.5-72b-instruct:free': 'google/gemma-4-31b-it:free',
  'qwen/qwen3-32b:free': 'google/gemma-4-31b-it:free',
  'qwen/qwen3-235b-a22b': 'qwen/qwen3.6-plus',
  'minimax/minimax-m2.5:free': 'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-super-120b-a12b:free': 'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-nano-30b-a3b:free': 'google/gemma-4-26b-a4b-it:free',
  'cohere/north-mini-code': 'openai/gpt-4o-mini',
  'cohere/north-mini-code:free': 'google/gemma-4-26b-a4b-it:free',
  'moonshotai/kimi-k2-thinking': 'z-ai/glm-5',
  // OpenAI
  'openai/gpt-4-turbo': 'openai/gpt-4.1',
  'openai/gpt-5-codex': 'openai/gpt-5.1',
  'openai/gpt-5.3-chat': 'openai/gpt-5.2',
  'openai/gpt-oss-120b:free': 'google/gemma-4-31b-it:free',
  // Perplexity
  'perplexity/sonar-reasoning': 'perplexity/sonar-pro',
  // xAI
  'x-ai/grok-3': 'x-ai/grok-4.3',
  'x-ai/grok-3-mini': 'x-ai/grok-4.3',
  'x-ai/grok-4': 'x-ai/grok-4.3',
  'x-ai/grok-4-fast': 'x-ai/grok-4.3',
  'x-ai/grok-4.1-fast': 'x-ai/grok-4.3',
};

const warned = new Set<string>();

/** The model ID to actually send: the replacement when `model` is retired. */
export function resolveLiveModelId(model: string): string {
  const id = String(model || '').trim();
  const replacement = RETIRED_MODEL_REPLACEMENTS[id];
  if (!replacement) return id;
  if (!warned.has(id)) {
    warned.add(id);
    console.warn(`[Models] ${id} is retired on OpenRouter; sending ${replacement} instead`);
  }
  return replacement;
}

export function isRetiredModelId(model: string): boolean {
  return Object.prototype.hasOwnProperty.call(RETIRED_MODEL_REPLACEMENTS, String(model || '').trim());
}
