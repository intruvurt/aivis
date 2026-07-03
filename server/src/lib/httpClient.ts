import type { RequestInit, Response } from 'node-fetch';
import fetch from 'node-fetch';

export type HttpClientOptions = RequestInit & {
    timeoutMs?: number;
    attempts?: number;
    initialDelayMs?: number;
    maxDelayMs?: number;
    jitterFactor?: number; // 0..1
};

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function httpFetch(url: string, opts: HttpClientOptions = {}): Promise<Response> {
    const attempts = Math.max(1, Math.floor(opts.attempts || 3));
    const timeoutMs = typeof opts.timeoutMs === 'number' ? Math.max(1000, opts.timeoutMs) : 15000;
    const initialDelayMs = Math.max(100, opts.initialDelayMs || 300);
    const maxDelayMs = Math.max(initialDelayMs, opts.maxDelayMs || 5000);
    const jitterFactor = Math.max(0, Math.min(1, opts.jitterFactor ?? 0.15));

    let attempt = 0;
    let lastErr: any = null;

    while (attempt < attempts) {
        attempt++;
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), timeoutMs);
        try {
            const merged = { ...(opts || {}), signal: ac.signal } as RequestInit;
            const res = await fetch(url, merged as any);
            clearTimeout(timer);
            return res;
        } catch (err: any) {
            clearTimeout(timer);
            lastErr = err;
            const isAbort = err && (err.name === 'AbortError' || /aborted|timeout|timed out/i.test(String(err.message || '')));
            // If last attempt, break and rethrow
            if (attempt >= attempts) break;
            // Exponential backoff with jitter
            const base = Math.min(maxDelayMs, initialDelayMs * Math.pow(2, attempt - 1));
            const jitter = base * jitterFactor * Math.random();
            const delay = Math.round(base + jitter);
            // If abort due to timeout, try again after delay; otherwise also retry for network errors
            console.warn(`[httpFetch] attempt ${attempt} failed${isAbort ? ' (timeout)' : ''} for ${url}: ${String(err?.message || err)} — retrying in ${delay}ms`);
            await sleep(delay);
            continue;
        }
    }

    // All attempts failed
    const err = new Error(`httpFetch failed for ${url}: ${String(lastErr?.message || lastErr)}`);
    // @ts-ignore attach original
    err.original = lastErr;
    throw err;
}

export default httpFetch;
