import { runRetrievalProbe } from '../src/services/retrieval/runRetrievalProbe.js';

async function run(enabled: boolean) {
    process.env.RETRIEVAL_PROBE_ENABLED = enabled ? 'true' : 'false';
    console.log('RETRIEVAL_PROBE_ENABLED=', process.env.RETRIEVAL_PROBE_ENABLED);

    const mockAdapter = {
        provider: 'mock',
        probe: async (q: string, url: string, opts?: { timeoutMs?: number }) => [
            { provider: 'mock', query: q, found: true, rank: 1, citedUrl: 'https://example.com', confidence: 0.9, latencyMs: 5 },
        ],
    };

    try {
        const { signals, gap } = await runRetrievalProbe('test query', 'https://aivis.biz', { timeoutMs: 1000 }, [mockAdapter]);
        console.log('signals.length=', signals.length);
        console.log('gap=', gap);
    } catch (err) {
        console.error('error running probe:', err);
        process.exitCode = 2;
    }
}

(async function main() {
    console.log('--- running with disabled gate ---');
    await run(false);
    console.log('--- running with enabled gate ---');
    await run(true);
})();
