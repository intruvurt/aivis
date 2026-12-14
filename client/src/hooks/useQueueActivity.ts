import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL } from '../config.js';
import { useAuthStore } from '../stores/authStore.js';
import { apiFetch } from '../utils/api.js';
import usePageVisible from './usePageVisible.js';

const POLL_MS = 15_000;

export interface QueueActivityQueue {
  queueName: string;
  healthy: boolean;
  heartbeatAt: string;
  started: number;
  completed: number;
  failed: number;
  retried: number;
  retryStorm: boolean;
  activeContext: { domain: string | null; auditId: string | null } | null;
}

export interface QueueActivityDepth {
  queueName: string;
  waiting: number;
  active: number;
  delayed: number;
  configured: boolean;
  capturedAt: string;
}

export interface QueueActivityEntry {
  id: string;
  type: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface QueueActivityData {
  generatedAt: string;
  summary: {
    activeWorkers: number;
    totalWorkers: number;
    inFlight: number;
    retryStormQueues: string[];
  };
  queues: QueueActivityQueue[];
  depth: QueueActivityDepth[];
  recentActivity: QueueActivityEntry[];
}

interface UseQueueActivityOptions {
  enabled?: boolean;
  pollMs?: number;
}

/**
 * Polls the user-facing queue + activity surface so the UI can show real-time
 * worker activity for the current workspace.
 */
export default function useQueueActivity(options: UseQueueActivityOptions = {}) {
  const { enabled = true, pollMs = POLL_MS } = options;
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const token = useAuthStore((s) => s.token);
  const pageVisible = usePageVisible();

  const [data, setData] = useState<QueueActivityData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchActivity = useCallback(async (): Promise<void> => {
    if (!enabled || !isAuthenticated || !token) {
      setData(null);
      return;
    }
    setLoading(true);
    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await apiFetch(`${base}/api/features/activity`, {
        method: 'GET',
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`Activity unavailable (${res.status})`);
      const payload = (await res.json().catch(() => ({}))) as { data?: QueueActivityData };
      setData(payload?.data ?? null);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load activity');
    } finally {
      setLoading(false);
    }
  }, [enabled, isAuthenticated, token]);

  useEffect(() => {
    if (!enabled || !isAuthenticated || !pageVisible) {
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }
    let cancelled = false;
    const loop = async () => {
      await fetchActivity();
      if (cancelled) return;
      timerRef.current = setTimeout(loop, pollMs);
    };
    void loop();
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [enabled, isAuthenticated, pageVisible, pollMs, fetchActivity]);

  return { data, loading, error, refresh: fetchActivity };
}
