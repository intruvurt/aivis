/**
 * Reasoning models on OpenRouter count their hidden reasoning tokens against
 * max_tokens. When reasoning uses the whole budget, Chat Completions returns
 * finish_reason "length" with empty content, and the tokens are still billed.
 * openai/gpt-5-mini did this repeatedly in audit probes at 700 max_tokens
 * (aivis.biz, 15 Dec 2026), and z-ai/glm-5.2 once.
 *
 * Our calls ask for short answers or JSON, so these models get a low reasoning
 * effort (about 20% of the output limit, per OpenRouter's reasoning-tokens
 * guide), which leaves the rest of max_tokens for the answer.
 */
const REASONING_MODEL_PATTERNS: RegExp[] = [
  /^openai\/gpt-5/i,
  /^openai\/o\d/i,
  /^z-ai\/glm-/i,
];

export function isReasoningModel(model: string): boolean {
  const id = String(model || '').trim();
  return REASONING_MODEL_PATTERNS.some((re) => re.test(id));
}

/** Request field to add for this model, or null when none is needed. */
export function reasoningControlFor(model: string): { effort: 'low' } | null {
  return isReasoningModel(model) ? { effort: 'low' } : null;
}
