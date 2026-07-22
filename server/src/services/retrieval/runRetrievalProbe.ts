import type { RetrievalAdapter } from './interfaces.js';
import { PerplexityAdapter } from './adapters/perplexityAdapter.js';
import { OpenAIAdapter } from './adapters/openaiAdapter.js';
import { GeminiAdapter } from './adapters/geminiAdapter.js';
import { ExaAdapter } from './adapters/exaAdapter.js';
import { YouAdapter } from './adapters/youAdapter.js';
import { SerpAdapter } from './adapters/serpAdapter.js';
import type { RetrievalSignal, RetrievalGap } from '../../../../shared/dist/types/retrieval.js';

export interface RunProbeOptions {
    timeoutMs?: number; // overall timeout for the probe aggregator
    providers?: string[]; // optional subset of providers
}

const DEFAULT_PROVIDERS = ['perplexity', 'openai', 'gemini', 'exa', 'you', 'serp'];

function createDefaultAdapters(): RetrievalAdapter[] {
    return [new PerplexityAdapter(), new OpenAIAdapter(), new GeminiAdapter(), new ExaAdapter(), new YouAdapter(), new SerpAdapter()];
}

async function probeWithTimeout(adapter: RetrievalAdapter, query: string, targetUrl: string, timeoutMs: number): Promise<RetrievalSignal[]> {
    try {
        const p = adapter.probe(query, targetUrl, { timeoutMs });
        const timeout = new Promise<RetrievalSignal[]>((res) => setTimeout(() => res([]), timeoutMs + 50));
        return await Promise.race([p, timeout]);
    } catch {
        return [];
    }
}

export async function runRetrievalProbe(query: string, targetUrl: string, opts?: RunProbeOptions, adapters?: RetrievalAdapter[]): Promise<{ signals: RetrievalSignal[]; gap: RetrievalGap }> {
    // Feature gate: disable live external probes by default in environments
    // unless explicitly enabled via env var. This prevents unexpected provider
    // calls during CI or in low-trust environments.
    const enabled = (process.env.RETRIEVAL_PROBE_ENABLED || 'false').toLowerCase() === 'true';
    if (!enabled) {
        return {
            signals: [],
            gap: {
                citationFound: false,
                retrievalFound: false,
                gapType: 'retrieval_missing',
            },
        };
    }

    const timeoutMs = opts?.timeoutMs ?? 3000;
    const providers = opts?.providers ?? DEFAULT_PROVIDERS;
    const usedAdapters = adapters ?? createDefaultAdapters();

    // Filter adapters by provider list
    const selected = usedAdapters.filter((a) => providers.includes(a.provider));

    const tasks = selected.map((a) => probeWithTimeout(a, query, targetUrl, Math.max(500, Math.floor(timeoutMs / 2))));

    const settled = await Promise.all(tasks);
    const signals = settled.flat();

    const retrievalFound = signals.some((s) => s.found === true);
    const citationFound = false; // caller must compare with actual citation result

    const gap: RetrievalGap = {
        citationFound,
        retrievalFound,
        gapType: citationFound && retrievalFound ? 'agreement' : retrievalFound ? 'citation_missing' : 'retrieval_missing',
    };

    return { signals, gap };
}

export default runRetrievalProbe;
