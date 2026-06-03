/**
 * LangSmith tracing , single shared sink for the two LangChain keys.
 *
 * Railway provides two keys (LANGCHAIN_API_KEY and the legacy LANG_CHAIN_KEY);
 * either enables tracing. This module is the one place that reads them so every
 * caller (the central model path in aiProviders, GraphRAG community
 * summarization, etc.) traces through the same code.
 *
 * Best-effort and fire-and-forget: a missing key is a silent no-op, and a
 * tracing failure never propagates into inference or the audit pipeline.
 */

const LANGSMITH_KEY = process.env.LANGCHAIN_API_KEY || process.env.LANG_CHAIN_KEY || '';
const LANGSMITH_ENDPOINT = (process.env.LANGSMITH_ENDPOINT || 'https://api.smith.langchain.com').replace(/\/+$/, '');
const LANGSMITH_PROJECT = process.env.LANGCHAIN_PROJECT || 'aivis';

export const langsmithEnabled = Boolean(LANGSMITH_KEY);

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
 * Post a single run to LangSmith. Returns immediately if no key is configured.
 * Never throws.
 */
export async function traceLangSmithRun(run: LangSmithRun): Promise<void> {
  if (!LANGSMITH_KEY) return;
  try {
    const start = new Date(run.startMs ?? Date.now()).toISOString();
    const end = new Date(run.endMs ?? Date.now()).toISOString();
    await fetch(`${LANGSMITH_ENDPOINT}/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': LANGSMITH_KEY },
      body: JSON.stringify({
        name: run.name,
        run_type: run.runType || 'chain',
        start_time: start,
        end_time: end,
        inputs: run.inputs ?? {},
        outputs: run.error ? undefined : run.outputs,
        error: run.error || undefined,
        session_name: LANGSMITH_PROJECT,
        extra: run.extra || undefined,
      }),
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  } catch {
    /* tracing is best-effort */
  }
}
