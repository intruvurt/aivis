import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL } from '../config.js';
import { useAuthStore } from '../stores/authStore.js';

export interface CrawlProgress {
  job_id: string;
  total: number;
  completed: number;
  failed: number;
  skipped: number;
  running: number;
  pending: number;
  percent: number;
  eta_seconds: number | null;
  avg_score: number | null;
  lowest_scoring: Array<{ url: string; score: number }>;
  top_issues: Array<{ rule: string; count: number }>;
}

interface UseCrawlProgressOptions {
  pollFallbackMs?: number;
  onComplete?: (progress: CrawlProgress) => void;
  onError?: (error: Error) => void;
}

export function useCrawlProgress(jobId: string | null, options: UseCrawlProgressOptions = {}) {
  const [progress, setProgress] = useState<CrawlProgress | null>(null);
  const [connected, setConnected] = useState(false);
  const [done, setDone] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { pollFallbackMs = 3000, onComplete, onError } = options;

  const cleanup = useCallback(() => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  const fetchSnapshot = useCallback(async () => {
    if (!jobId) return;

    try {
      const token = useAuthStore.getState().token;
      const res = await fetch(`${API_URL}/api/site-crawl/${jobId}/progress`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;

      const data = (await res.json()) as CrawlProgress;
      setProgress(data);

      if (data.pending === 0 && data.running === 0 && data.total > 0) {
        setDone(true);
        cleanup();
        onComplete?.(data);
      }
    } catch (err: any) {
      onError?.(
        err instanceof Error ? err : new Error(String(err?.message || 'Snapshot fetch failed'))
      );
    }
  }, [cleanup, jobId, onComplete, onError]);

  useEffect(() => {
    if (!jobId) return;

    setDone(false);
    setProgress(null);
    cleanup();

    if (typeof EventSource !== 'undefined') {
      const es = new EventSource(`${API_URL}/api/site-crawl/${jobId}/stream`, {
        withCredentials: false,
      });
      eventSourceRef.current = es;

      es.onopen = () => setConnected(true);

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as CrawlProgress;
          setProgress(data);
        } catch {
          // ignore malformed events
        }
      };

      es.addEventListener('done', async () => {
        setDone(true);
        await fetchSnapshot();
        cleanup();
      });

      es.onerror = () => {
        setConnected(false);
        cleanup();
        pollRef.current = setInterval(fetchSnapshot, pollFallbackMs);
        void fetchSnapshot();
      };
    } else {
      pollRef.current = setInterval(fetchSnapshot, pollFallbackMs);
      void fetchSnapshot();
    }

    return cleanup;
  }, [cleanup, fetchSnapshot, jobId, pollFallbackMs]);

  return { progress, connected, done };
}
