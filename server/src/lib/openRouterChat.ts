/**
 * OpenRouter chat helper used wherever the server needs an OpenAI-, Anthropic-
 * or Perplexity-family model without holding that vendor's own API key.
 *
 * Every first-party integration (OPENAI_API_KEY, ANTHROPIC_API_KEY,
 * PERPLEXITY_API_KEY) is optional. When its key is missing, callers route the
 * same request through OpenRouter using the equivalent model slug below, so the
 * pipeline only depends on OPENROUTER_API_KEY.
 *
 * `webSearch: true` turns on OpenRouter's web plugin. The response then carries
 * real `url_citation` annotations, which are returned as `citedUrls`. That is
 * what makes citation probes evidence-backed rather than model recall.
 */
import { reasoningControlFor } from './reasoningBudget.js';
import { resolveLiveModelId } from '../config/retiredModels.js';
import { httpFetch } from './httpClient.js';

const OPENROUTER_CHAT_URL = `${(process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '')}/chat/completions`;

export function getOpenRouterKey(): string {
  return (process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '').trim();
}

export function hasOpenRouterKey(): boolean {
  return getOpenRouterKey().length > 0;
}

/** OpenRouter slugs that stand in for first-party vendor models. */
export const OPENROUTER_EQUIVALENTS = {
  /** ChatGPT-style answers (was gpt-4o-mini on api.openai.com). */
  openai: process.env.OPENROUTER_OPENAI_MODEL || 'openai/gpt-4o-mini',
  /** Claude answers (was claude-sonnet-4-5 on api.anthropic.com). */
  anthropic: process.env.OPENROUTER_ANTHROPIC_MODEL || 'anthropic/claude-sonnet-4.5',
  /** Perplexity answers with live web citations (was api.perplexity.ai). */
  perplexity: process.env.OPENROUTER_PERPLEXITY_MODEL || 'perplexity/sonar',
  /** Google AI answers. */
  google: process.env.OPENROUTER_GOOGLE_MODEL || 'google/gemini-3.8-flash',
} as const;

export interface OpenRouterChatOptions {
  model: string;
  prompt: string;
  system?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  /** Enable OpenRouter's web plugin and collect url_citation annotations. */
  webSearch?: boolean;
  /** Max web results the plugin may use (OpenRouter default is 5). */
  maxWebResults?: number;
  title?: string;
}

export interface OpenRouterChatResult {
  content: string;
  /** The model OpenRouter actually served (may differ for routed slugs). */
  model: string;
  /** Deduplicated source URLs from url_citation annotations and `citations`. */
  citedUrls: string[];
  /** url_citation annotations with title/snippet where the provider gave them. */
  sources: Array<{ url: string; title: string; snippet: string }>;
}

export async function openRouterChat(opts: OpenRouterChatOptions): Promise<OpenRouterChatResult> {
  const key = getOpenRouterKey();
  if (!key) throw new Error('OPENROUTER_API_KEY not configured');

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system });
  messages.push({ role: 'user', content: opts.prompt });

  const body: Record<string, unknown> = {
    model: resolveLiveModelId(opts.model),
    messages,
    max_tokens: opts.maxTokens ?? 600,
    temperature: opts.temperature ?? 0.2,
  };
  const reasoning = reasoningControlFor(String(body.model));
  if (reasoning) body.reasoning = reasoning;
  if (opts.webSearch) {
    body.plugins = [{ id: 'web', ...(opts.maxWebResults ? { max_results: opts.maxWebResults } : {}) }];
  }

  const timeoutMs = opts.timeoutMs ?? 30_000;
  try {
    const res = await httpFetch(OPENROUTER_CHAT_URL, {
      method: 'POST',
      timeoutMs,
      attempts: 1,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
        'HTTP-Referer': process.env.FRONTEND_URL || 'https://aivis.biz',
        'X-Title': opts.title || 'AiVIS Cite Ledger',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`OpenRouter ${opts.model} HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      model?: string;
      error?: { message?: string } | string;
      citations?: unknown;
      choices?: Array<{
        message?: {
          content?: string | null;
          annotations?: Array<{ type?: string; url_citation?: { url?: string } }>;
        };
      }>;
    };
    if (data.error) {
      const msg = typeof data.error === 'string' ? data.error : data.error.message;
      throw new Error(`OpenRouter ${opts.model} error: ${msg || 'unknown'}`);
    }
    const message = data.choices?.[0]?.message;
    const content = String(message?.content ?? '').trim();
    if (!content) throw new Error(`OpenRouter ${opts.model} returned empty content`);

    return { content, model: data.model || opts.model, citedUrls: extractCitedUrls(data), sources: extractSources(data) };
  } catch (err) {
    const msg = String((err as Error)?.message || err);
    if (/abort|timed? ?out/i.test(msg)) {
      throw new Error(`OpenRouter ${opts.model} timed out after ${timeoutMs}ms`);
    }
    throw err;
  }
}

/** Collect source URLs from both OpenRouter annotation styles. */
export function extractCitedUrls(data: unknown): string[] {
  const out = new Set<string>();
  const d = data as {
    citations?: unknown;
    choices?: Array<{ message?: { annotations?: Array<{ type?: string; url_citation?: { url?: string } }> } }>;
  };
  for (const ann of d?.choices?.[0]?.message?.annotations ?? []) {
    const url = ann?.url_citation?.url;
    if (ann?.type === 'url_citation' && typeof url === 'string' && /^https?:\/\//i.test(url)) out.add(url);
  }
  if (Array.isArray(d?.citations)) {
    for (const u of d.citations) if (typeof u === 'string' && /^https?:\/\//i.test(u)) out.add(u);
  }
  return [...out];
}

/** url_citation annotations as search-style results (title/snippet may be empty). */
export function extractSources(data: unknown): Array<{ url: string; title: string; snippet: string }> {
  const d = data as {
    choices?: Array<{ message?: { annotations?: Array<{ type?: string; url_citation?: { url?: string; title?: string; content?: string } }> } }>;
  };
  const seen = new Set<string>();
  const out: Array<{ url: string; title: string; snippet: string }> = [];
  for (const ann of d?.choices?.[0]?.message?.annotations ?? []) {
    const c = ann?.url_citation;
    if (ann?.type !== 'url_citation' || typeof c?.url !== 'string' || !/^https?:\/\//i.test(c.url) || seen.has(c.url)) continue;
    seen.add(c.url);
    out.push({ url: c.url, title: String(c.title || ''), snippet: String(c.content || '').slice(0, 500) });
  }
  return out;
}

/** True when any cited URL is on the given domain (or a subdomain of it). */
export function citesDomain(citedUrls: string[], domain: string): boolean {
  const target = domain.toLowerCase().replace(/^www\./, '');
  return citedUrls.some((u) => {
    try {
      const host = new URL(u).hostname.toLowerCase().replace(/^www\./, '');
      return host === target || host.endsWith(`.${target}`);
    } catch {
      return false;
    }
  });
}

/**
 * Whether a first-party vendor key (OPENAI_API_KEY, ANTHROPIC_API_KEY, ...)
 * should be used instead of OpenRouter. OpenRouter is preferred whenever it is
 * configured; set PREFER_DIRECT_AI_KEYS=true to go back to first-party calls.
 * Without OpenRouter, a configured vendor key is still used.
 */
export function useDirectVendorKey(key: string | undefined | null): boolean {
  if (!key || !String(key).trim()) return false;
  if (String(process.env.PREFER_DIRECT_AI_KEYS || '').toLowerCase() === 'true') return true;
  return !hasOpenRouterKey();
}
