import axios from 'axios';
import { openrouterPrompt } from './aiProviders.js';

// Model fallback and embedding configuration.
// Companion module to aiProviders.ts.

export const MODEL_COST_WEIGHTS: Record<string, number> = {
  'google/gemini-2.5-flash': 0.98,
  'anthropic/claude-sonnet-4.5': 1.05,
  'perplexity/sonar': 0.9,
  'deepseek/deepseek-v4-flash': 0.78,
  'openai/gpt-5-mini': 1.0,
  'x-ai/grok-4': 0.75,
};

export const MODEL_FALLBACK_CHAINS: Record<string, string[]> = {
  'google/gemini-2.5-flash': [
    'google/gemini-2.5-flash',
    'google/gemini-3.1-flash-lite',
    'google/gemini-3.5-flash',
    'google/gemini-2.0-flash-001',
  ],
  'anthropic/claude-sonnet-4.5': [
    'anthropic/claude-sonnet-4.5',
    'anthropic/claude-sonnet-4.6',
    'anthropic/claude-sonnet-5',
    'anthropic/claude-sonnet-4.5',
  ],
  'perplexity/sonar': [
    'perplexity/sonar',
    'perplexity/sonar-pro',
    'perplexity/sonar-reasoning',
    'perplexity/sonar-deep-research',
  ],
  'deepseek/deepseek-v4-flash': [
    'deepseek/deepseek-v4-flash',
    'deepseek/deepseek-v3.2',
    'deepseek/deepseek-v3.2-speciale',
    'deepseek/deepseek-v4-pro',
  ],
  'openai/gpt-5-mini': [
    'openai/gpt-5-mini',
    'openai/gpt-5.4-mini',
    'openai/gpt-5-nano',
    'openai/gpt-4.1-mini',
  ],
  'x-ai/grok-4': [
    'x-ai/grok-4',
    'x-ai/grok-4-fast',
    'x-ai/grok-4.1-fast',
    'x-ai/grok-4.3',
  ],
};

export const EMBEDDING_FALLBACK_CHAIN: string[] = [
  'openai/text-embedding-3-small',
  'google/gemini-embedding-001',
  'qwen/qwen3-embedding-8b',
  'openai/text-embedding-3-large',
];

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || '';
const OPENROUTER_EMBEDDINGS_ENDPOINT = 'https://openrouter.ai/api/v1/embeddings';

export type FallbackAttempt = { model: string; error: string };

type ChatFallbackOptions = {
  maxTokens?: number;
  systemPrompt?: string;
  temperature?: number;
  responseFormat?: 'json_object' | 'text' | 'json_schema';
  timeoutMs?: number;
  responseSchema?: unknown;
};

export async function chatWithFallback(
  chainKey: keyof typeof MODEL_FALLBACK_CHAINS,
  promptText: string,
  opts: ChatFallbackOptions = {},
): Promise<{ content: unknown; modelUsed: string; attempts: FallbackAttempt[] }> {
  const chain = MODEL_FALLBACK_CHAINS[chainKey];
  if (!chain || chain.length === 0) {
    throw new Error(`No fallback chain configured for "${String(chainKey)}"`);
  }

  const attempts: FallbackAttempt[] = [];

  for (const model of chain) {
    try {
      const content = await openrouterPrompt(
        promptText,
        undefined,
        0,
        model,
        opts.maxTokens ?? 1500,
        opts.systemPrompt,
        opts.temperature,
        opts.responseFormat ?? 'json_object',
        opts.timeoutMs,
        undefined,
        opts.responseSchema,
      );
      if (attempts.length > 0) {
        console.warn(
          `[Fallback] "${String(chainKey)}" recovered on "${model}" after ${attempts.length} failure(s)`,
        );
      }
      return { content, modelUsed: model, attempts };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[Fallback] "${String(chainKey)}": model "${model}" failed - ${message}`);
      attempts.push({ model, error: message });
    }
  }

  throw new Error(
    `All models in fallback chain "${String(chainKey)}" failed: ${attempts
      .map((a) => `${a.model} (${a.error})`)
      .join(' | ')}`,
  );
}

type OpenRouterEmbeddingItem = {
  embedding?: number[];
};

type OpenRouterEmbeddingResponse = {
  data?: OpenRouterEmbeddingItem[];
};

export async function openrouterEmbed(
  input: string | string[],
  model: string = EMBEDDING_FALLBACK_CHAIN[0],
  dimensions?: number,
  timeoutMs = 20_000,
): Promise<number[][]> {
  if (!OPENROUTER_API_KEY) {
    throw new Error('OpenRouter API key not configured (OPENROUTER_API_KEY)');
  }

  const body: Record<string, unknown> = { model, input };
  if (dimensions) body.dimensions = dimensions;

  const response = await axios.post<OpenRouterEmbeddingResponse>(OPENROUTER_EMBEDDINGS_ENDPOINT, body, {
    headers: {
      Authorization: `Bearer ${OPENROUTER_API_KEY}`,
      'HTTP-Referer': 'https://aivis.biz',
      'X-Title': 'AiVIS Cite Ledger',
      'Content-Type': 'application/json',
    },
    timeout: timeoutMs,
  });

  const vectors = (response.data?.data || [])
    .map((item) => item.embedding)
    .filter((vector): vector is number[] => Array.isArray(vector));

  if (!Array.isArray(vectors) || vectors.length === 0) {
    throw new Error(`OpenRouter embeddings response missing data[].embedding for model "${model}"`);
  }
  return vectors;
}

export async function embedWithFallback(
  input: string | string[],
  dimensions?: number,
): Promise<{ vectors: number[][]; modelUsed: string; attempts: FallbackAttempt[] }> {
  const attempts: FallbackAttempt[] = [];

  for (const model of EMBEDDING_FALLBACK_CHAIN) {
    try {
      const vectors = await openrouterEmbed(input, model, dimensions);
      if (attempts.length > 0) {
        console.warn(
          `[Embedding Fallback] recovered on "${model}" after ${attempts.length} failure(s)`,
        );
      }
      return { vectors, modelUsed: model, attempts };
    } catch (err: unknown) {
      const message =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message?: unknown }).message)
          : String(err);
      console.warn(`[Embedding Fallback] model "${model}" failed - ${message}`);
      attempts.push({ model, error: message });
    }
  }

  throw new Error(`All embedding models failed: ${attempts.map((a) => `${a.model} (${a.error})`).join(' | ')}`);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Embedding dimension mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function scoreAnswerPresence(
  answerText: string,
  pageChunks: string[],
): Promise<{ bestChunkIndex: number; bestScore: number; scores: number[]; modelUsed: string }> {
  if (pageChunks.length === 0) {
    throw new Error('scoreAnswerPresence requires at least one page chunk');
  }

  // Embed answer + chunks in one model call so vectors are comparable.
  const { vectors, modelUsed } = await embedWithFallback([answerText, ...pageChunks]);
  const [answerVec, ...chunkVecs] = vectors;

  const scores = chunkVecs.map((v) => cosineSimilarity(answerVec, v));
  let bestChunkIndex = 0;
  let bestScore = -Infinity;
  scores.forEach((score, index) => {
    if (score > bestScore) {
      bestScore = score;
      bestChunkIndex = index;
    }
  });

  return { bestChunkIndex, bestScore, scores, modelUsed };
}
