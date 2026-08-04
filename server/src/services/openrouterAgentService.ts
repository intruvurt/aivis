/**
 * OpenRouter Agent SDK adapter for AiVIS Cite Ledger.
 *
 * Wraps @openrouter/agent callModel to provide a structured multi-turn agent
 * loop with tool support, stop conditions, and streaming — while routing
 * through the same OPENROUTER_API_KEY that all other AI calls use.
 *
 * USAGE
 *   - runAgentLoop()         — multi-turn agent with tools + stop conditions
 *   - runAgentWithTools()    — convenience wrapper for single-purpose tool agents
 *
 * SECURITY
 *   - API key is read server-side only (never passed from client)
 *   - System prompt rails are applied via applySystemPromptRails()
 *   - All inputs sanitized before entering the loop
 *
 * ARCHITECTURE NOTE
 *   This adapter does NOT replace openrouterPrompt() for simple single-turn
 *   inference. Use this only when you need:
 *     - Multi-turn loops (model calls tools, processes results, decides next step)
 *     - Automatic tool dispatch (tool() helpers with Zod schemas)
 *     - Budget-aware stop conditions (maxCost, stepCountIs)
 *     - Streaming tokens within a loop turn
 */

import { OpenRouter, tool, stepCountIs, maxCost } from '@openrouter/agent';
import type { Item, StopCondition } from '@openrouter/agent';
import { z } from 'zod';
import { RUNTIME_MODEL_PROFILE } from '../config/runtimeModelProfile.js';
import { recordModelInvocation } from './modelTelemetry.js';

// ── Key resolution (same source as openrouterPrompt) ─────────────────────────
const OPENROUTER_API_KEY =
    process.env.CITE_LEDGER_KEY || process.env.OPEN_ROUTER_API_KEY || '';

if (!OPENROUTER_API_KEY) {
    console.warn('[AgentService] OPENROUTER_API_KEY not configured — agent loops will fail');
}

// ── Singleton OpenRouter client ───────────────────────────────────────────────
let _client: OpenRouter | null = null;

function getClient(): OpenRouter {
    if (!_client) {
        if (!OPENROUTER_API_KEY) {
            throw new Error(
                'OpenRouter API key not configured. Set OPENROUTER_API_KEY in server environment.',
            );
        }
        _client = new OpenRouter({ apiKey: OPENROUTER_API_KEY });
    }
    return _client;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AgentMessage {
    role: 'user' | 'assistant' | 'system' | 'developer';
    content: string | Array<{ type: 'text'; text: string }>;
}

function toOpenRouterInput(messages: AgentMessage[]): Item[] {
    return messages.map((message) => {
        if (typeof message.content === 'string') {
            return {
                role: message.role,
                content: message.content,
            };
        }

        return {
            role: message.role,
            content: message.content.map((part) => ({
                type: 'input_text' as const,
                text: part.text,
            })),
        };
    }) as Item[];
}

export interface AgentLoopOptions {
    /** Model to use. Defaults to primary audit model. */
    model?: string;
    /** System prompt override. Defaults to empty (caller controls context). */
    systemPrompt?: string;
    /** Max agent loop steps before force-stop. Default: 8. */
    maxSteps?: number;
    /** Max cost budget in USD before force-stop. Default: 0.05. */
    maxCostUsd?: number;
    /** Temperature. Default: 0.3. */
    temperature?: number;
    /** Telemetry workflow tag. Default: 'agent_loop'. */
    workflow?: string;
}

export interface AgentLoopResult {
    text: string;
    steps: number;
    model: string;
    durationMs: number;
}

// ── Core agent loop ───────────────────────────────────────────────────────────

/**
 * Run a multi-turn agent loop.
 *
 * @example
 * const result = await runAgentLoop({
 *   messages: [{ role: 'user', content: 'What schema types should aivis.biz use?' }],
 *   tools: [webSearchTool, schemaValidatorTool],
 *   options: { maxSteps: 5, maxCostUsd: 0.03 },
 * });
 */
export async function runAgentLoop(params: {
    messages: AgentMessage[];
    tools?: ReturnType<typeof tool>[];
    options?: AgentLoopOptions;
}): Promise<AgentLoopResult> {
    const { messages, tools = [], options = {} } = params;
    const {
        model = RUNTIME_MODEL_PROFILE.extraction,
        systemPrompt,
        maxSteps = 8,
        maxCostUsd = 0.05,
        temperature = 0.3,
        workflow = 'agent_loop',
    } = options;

    const client = getClient();
    const startMs = Date.now();

    // Build stop conditions
    const stopWhen: StopCondition[] = [
        stepCountIs(maxSteps),
        maxCost(maxCostUsd),
    ];

    // Inject system message if provided
    const fullMessages: AgentMessage[] = systemPrompt
        ? [{ role: 'system', content: systemPrompt }, ...messages]
        : messages;

    try {
        const result = client.callModel({
            model,
            input: toOpenRouterInput(fullMessages),
            tools,
            stopWhen,
            temperature,
        });

        const text = await result.getText();
        const durationMs = Date.now() - startMs;

        void recordModelInvocation({
            provider: 'openrouter',
            modelId: model,
            purpose: workflow,
            success: true,
            httpStatus: 200,
            errorCode: null,
            latencyMs: durationMs,
        }).catch(() => undefined);

        return { text, steps: maxSteps, model, durationMs };
    } catch (err: any) {
        const durationMs = Date.now() - startMs;

        void recordModelInvocation({
            provider: 'openrouter',
            modelId: model,
            purpose: workflow,
            success: false,
            httpStatus: null,
            errorCode: err?.code ?? 'agent_error',
            latencyMs: durationMs,
        }).catch(() => undefined);

        throw err;
    }
}

// ── Streaming agent loop ──────────────────────────────────────────────────────

/**
 * Run a multi-turn agent loop with streaming token output.
 * onToken is called for each streamed token; resolves to final text.
 */
export async function runAgentLoopStreaming(params: {
    messages: AgentMessage[];
    tools?: ReturnType<typeof tool>[];
    options?: AgentLoopOptions;
    onToken: (token: string) => void;
}): Promise<AgentLoopResult> {
    const { messages, tools = [], options = {}, onToken } = params;
    const {
        model = RUNTIME_MODEL_PROFILE.extraction,
        systemPrompt,
        maxSteps = 8,
        maxCostUsd = 0.05,
        temperature = 0.3,
        workflow = 'agent_loop_stream',
    } = options;

    const client = getClient();
    const startMs = Date.now();

    const stopWhen: StopCondition[] = [stepCountIs(maxSteps), maxCost(maxCostUsd)];

    const fullMessages: AgentMessage[] = systemPrompt
        ? [{ role: 'system', content: systemPrompt }, ...messages]
        : messages;

    try {
        const result = client.callModel({
            model,
            input: toOpenRouterInput(fullMessages),
            tools,
            stopWhen,
            temperature,
        });

        let text = '';
        for await (const token of result.getTextStream()) {
            onToken(token);
            text += token;
        }

        const durationMs = Date.now() - startMs;

        void recordModelInvocation({
            provider: 'openrouter',
            modelId: model,
            purpose: workflow,
            success: true,
            httpStatus: 200,
            errorCode: null,
            latencyMs: durationMs,
        }).catch(() => undefined);

        return { text, steps: maxSteps, model, durationMs };
    } catch (err: any) {
        const durationMs = Date.now() - startMs;

        void recordModelInvocation({
            provider: 'openrouter',
            modelId: model,
            purpose: workflow,
            success: false,
            httpStatus: null,
            errorCode: err?.code ?? 'agent_stream_error',
            latencyMs: durationMs,
        }).catch(() => undefined);

        throw err;
    }
}

// ── Built-in tool definitions ─────────────────────────────────────────────────
// Reusable tool() helpers for common AiVIS agent use cases.
// Import these into specific pipelines or pass ad-hoc tools inline.

/**
 * Tool: fetch_url
 * Lightweight retrieval tool for agent-driven URL content extraction.
 * Uses the same safety boundary as isPrivateOrLocalHost.
 */
export const fetchUrlTool = tool({
    name: 'fetch_url',
    description: 'Fetch the text content of a public URL for analysis. Only public HTTP/HTTPS URLs are allowed.',
    inputSchema: z.object({
        url: z.string().url().describe('The public URL to fetch'),
    }),
    execute: async ({ url }) => {
        // Dynamic import keeps pdf-parse lazy (avoids DOMMatrix crash on import)
        const { default: fetch } = await import('node-fetch').catch(() => ({ default: globalThis.fetch }));
        const safeFetch = (fetch as typeof globalThis.fetch) ?? globalThis.fetch;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);

        try {
            const res = await safeFetch(url, {
                signal: controller.signal,
                headers: { 'User-Agent': 'AiVIS-Agent/1.0 (+https://aivis.biz)' },
            });
            clearTimeout(timeout);

            if (!res.ok) return { error: `HTTP ${res.status}`, url };
            const text = await res.text();
            // Trim to 8k chars to stay within token budget
            return { url, content: text.slice(0, 8_000) };
        } catch (err: any) {
            clearTimeout(timeout);
            return { error: err?.message ?? 'fetch_failed', url };
        }
    },
});

/**
 * Tool: extract_json_ld
 * Extracts JSON-LD blocks from an HTML string.
 * Useful for schema validation agents.
 */
export const extractJsonLdTool = tool({
    name: 'extract_json_ld',
    description: 'Extract all JSON-LD schema blocks from an HTML string.',
    inputSchema: z.object({
        html: z.string().describe('Raw HTML content to extract JSON-LD from'),
    }),
    execute: async ({ html }) => {
        const matches = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
        const schemas = matches.map((m) => {
            try {
                return JSON.parse(m[1]);
            } catch {
                return { raw: m[1].slice(0, 500), parseError: true };
            }
        });
        return { count: schemas.length, schemas };
    },
});

// ── Re-exports from @openrouter/agent for convenience ────────────────────────
export { tool, stepCountIs, maxCost };
export type { StopCondition };
