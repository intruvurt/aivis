/**
 * LangSmith tracing — SDK-backed, replaces the raw-HTTP stub.
 *
 * With LANGCHAIN_API_KEY set, every wrapped call appears in the LangSmith
 * dashboard with full run hierarchy, token counts, latency, and error details.
 * Without the key this is a silent no-op — no code path changes.
 *
 * Env vars (Railway):
 *   LANGCHAIN_API_KEY   – LangSmith API key (starts with ls__)
 *   LANGCHAIN_PROJECT   – project name in LangSmith dashboard (default: aivis)
 *   LANGCHAIN_ENDPOINT  – custom endpoint (default: https://api.smith.langchain.com)
 *   LANGCHAIN_TRACING_V2 – set to 'true' to enable SDK tracing
 */

import { Client as LangSmithClient } from 'langsmith';
import { traceable } from 'langsmith/traceable';

const LANGSMITH_KEY = process.env.LANGCHAIN_API_KEY || process.env.LANG_CHAIN_KEY || '';
const LANGSMITH_ENDPOINT = (process.env.LANGCHAIN_ENDPOINT || process.env.LANGSMITH_ENDPOINT || 'https://api.smith.langchain.com').replace(/\/+$/, '');
const LANGSMITH_PROJECT = process.env.LANGCHAIN_PROJECT || 'aivis';

export const langsmithEnabled = Boolean(LANGSMITH_KEY);

// Set env vars so the LangChain SDK auto-configures (traceable uses these)
if (langsmithEnabled) {
  process.env.LANGCHAIN_TRACING_V2 = 'true';
  process.env.LANGCHAIN_API_KEY = LANGSMITH_KEY;
  process.env.LANGCHAIN_ENDPOINT = LANGSMITH_ENDPOINT;
  process.env.LANGCHAIN_PROJECT = LANGSMITH_PROJECT;
}

let _client: LangSmithClient | null = null;

export function getLangSmithClient(): LangSmithClient | null {
  if (!langsmithEnabled) return null;
  if (!_client) {
    _client = new LangSmithClient({ apiKey: LANGSMITH_KEY, apiUrl: LANGSMITH_ENDPOINT });
  }
  return _client;
}

// ── Legacy interface — keep for backwards compat with callers ─────────────────

export interface LangSmithRun {
  name: string;
  runType?: 'chain' | 'llm' | 'tool' | 'retriever';
  inputs: unknown;
  outputs?: unknown;
  error?: string;
  startMs?: number;
  endMs?: number;
  extra?: Record<string, unknown>;
}

/**
 * Legacy manual run posting — kept for callers that pre-date the traceable wrapper.
 * For new code use `withLangSmithTrace` or the `traceable` decorator directly.
 */
export async function traceLangSmithRun(run: LangSmithRun): Promise<void> {
  if (!langsmithEnabled) return;
  try {
    const client = getLangSmithClient();
    if (!client) return;
    const start = new Date(run.startMs ?? Date.now()).toISOString();
    const end = new Date(run.endMs ?? Date.now()).toISOString();
    await (client as any).createRun?.({
      name: run.name,
      run_type: run.runType ?? 'chain',
      start_time: start,
      end_time: end,
      inputs: run.inputs ?? {},
      outputs: run.error ? undefined : (run.outputs ?? {}),
      error: run.error || undefined,
      project_name: LANGSMITH_PROJECT,
      extra: run.extra,
    }).catch(() => undefined);
  } catch {
    /* tracing is best-effort — never propagate */
  }
}

/**
 * Wrap any async function with LangSmith tracing via the official `traceable`
 * decorator. When LANGCHAIN_API_KEY is not set this is a transparent passthrough.
 *
 * Usage:
 *   const result = await withLangSmithTrace('audit:score', { url }, () => scoreAudit(url));
 */
export async function withLangSmithTrace<T>(
  name: string,
  metadata: Record<string, unknown>,
  fn: () => Promise<T>,
  runType: 'chain' | 'llm' | 'tool' | 'retriever' = 'chain',
): Promise<T> {
  if (!langsmithEnabled) return fn();

  const wrapped = traceable(
    async (input: Record<string, unknown>) => {
      void input; // consumed by traceable for input logging
      return fn();
    },
    {
      name,
      run_type: runType,
      project_name: LANGSMITH_PROJECT,
      metadata,
    } as any,
  );

  return wrapped(metadata) as Promise<T>;
}

/** Re-export traceable for direct use in services */
export { traceable };
