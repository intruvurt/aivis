import { useEffect, useRef, useState } from 'react';

type HealthEndpoint = 'api' | 'analyze' | 'workers';

export interface EndpointStatus<T = any> {
    ok: boolean;
    status?: string;
    timestamp?: string;
    data?: T;
    error?: string | null;
}

export interface SystemStatus {
    api: EndpointStatus;
    analyze: EndpointStatus;
    workers: EndpointStatus;
    lastUpdated?: string;
}

async function fetchJson(path: string, retries = 2, backoff = 300) {
    let attempt = 0;
    while (attempt <= retries) {
        try {
            const res = await fetch(path, { cache: 'no-store' });
            const text = await res.text();
            try {
                return { ok: res.ok, data: text ? JSON.parse(text) : null, status: res.status };
            } catch (e) {
                return { ok: res.ok, data: text, status: res.status };
            }
        } catch (err: any) {
            attempt++;
            if (attempt > retries) return { ok: false, data: null, status: 0, error: String(err?.message || err) };
            // jittered backoff
            const wait = backoff * Math.pow(2, attempt) + Math.floor(Math.random() * 100);
            // eslint-disable-next-line no-await-in-loop
            await new Promise((r) => setTimeout(r, wait));
        }
    }
    return { ok: false, data: null, status: 0, error: 'unknown' };
}

export function useSystemStatus(pollInterval = 15000) {
    const [state, setState] = useState<SystemStatus>({
        api: { ok: false },
        analyze: { ok: false },
        workers: { ok: false },
        lastUpdated: undefined,
    });

    const timer = useRef<number | null>(null);

    async function pollOnce() {
        try {
            const [apiRes, analyzeRes, workersRes] = await Promise.all([
                fetchJson('/api/health'),
                fetchJson('/api/health/analyze'),
                fetchJson('/api/health/workers'),
            ]);

            setState({
                api: { ok: !!apiRes.ok, data: apiRes.data, status: String(apiRes.status), timestamp: new Date().toISOString() },
                analyze: { ok: !!analyzeRes.ok, data: analyzeRes.data, status: String(analyzeRes.status), timestamp: new Date().toISOString() },
                workers: { ok: !!workersRes.ok, data: workersRes.data, status: String(workersRes.status), timestamp: new Date().toISOString() },
                lastUpdated: new Date().toISOString(),
            });
        } catch (err: any) {
            setState((s) => ({
                ...s,
                lastUpdated: new Date().toISOString(),
                api: { ...s.api, error: String(err?.message || err) },
            }));
        }
    }

    useEffect(() => {
        pollOnce();
        timer.current = window.setInterval(pollOnce, pollInterval);
        return () => {
            if (timer.current) window.clearInterval(timer.current);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pollInterval]);

    return state;
}

export default useSystemStatus;
