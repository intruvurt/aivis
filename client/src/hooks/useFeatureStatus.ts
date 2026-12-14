import { useCallback, useEffect, useMemo, useState } from 'react';
import { API_URL } from '../config.js';
import { useAuthStore } from '../stores/authStore.js';
import { apiFetch } from '../utils/api.js';
import usePageVisible from './usePageVisible.js';

const FEATURE_STATUS_CACHE_TTL_MS = 60_000;
const FEATURE_STATUS_POLL_MS = 180_000;

let sharedFeatureStatusCache: FeatureStatusData | null = null;
let sharedFeatureStatusCacheAt = 0;
let sharedFeatureStatusInflight: Promise<FeatureStatusData> | null = null;

export interface FeatureStatusData {
  generatedAt?: string;
  tier?: string;
  capabilities?: {
    pagesPerScan?: number;
    competitors?: number;
    hasExports?: boolean;
    hasReportHistory?: boolean;
    hasApiAccess?: boolean;
    hasScheduledRescans?: boolean;
    hasShareableLink?: boolean;
    hasAutoFixPR?: boolean;
    hasPriorityQueue?: boolean;
  };
  usage?: {
    monthlyLimit?: number;
    usedThisMonth?: number;
    remainingThisMonth?: number;
    totalAuditsCompleted?: number;
    totalPagesAudited?: number;
  };
  credits?: {
    packCreditsRemaining?: number;
    referralCreditsEarnedTotal?: number;
  };
  trial?: {
    active?: boolean;
    endsAt?: string | null;
    daysRemaining?: number;
    used?: boolean;
  };
  features?: {
    notifications?: {
      unreadCount?: number;
    };
    scheduledRescans?: {
      available?: boolean;
      count?: number;
    };
    apiAccess?: {
      available?: boolean;
      keyCount?: number;
    };
    webhooks?: {
      available?: boolean;
      count?: number;
    };
  };
  milestones?: {
    unlocked?: { key: string; creditsAwarded: number; unlockedAt: string }[];
    next?: {
      key: string;
      label: string;
      description: string;
      creditReward: number;
      icon: string;
    }[];
    totalCreditsEarned?: number;
  };
  toolUsage?: Record<
    string,
    { used: number; freeAllowance: number; freeRemaining: number; creditCost: number }
  >;
  branding?: {
    available?: boolean;
    configured?: boolean;
    completeness?: number;
    missing?: string[];
    companyName?: string | null;
    logoUrl?: string | null;
    primaryColor?: string | null;
    accentColor?: string | null;
    websiteUrl?: string | null;
  };
}

interface FeatureStatusResponse {
  success?: boolean;
  data?: FeatureStatusData;
}

interface UseFeatureStatusOptions {
  enabled?: boolean;
}

const formatUpdatedTime = (input: string | undefined): string | null => {
  if (!input) return null;
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export default function useFeatureStatus(options: UseFeatureStatusOptions = {}) {
  const { enabled = true } = options;
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const token = useAuthStore((s) => s.token);
  const logout = useAuthStore((s) => s.logout);

  const [status, setStatus] = useState<FeatureStatusData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStatus = useCallback(
    async (forceRefresh = false): Promise<boolean> => {
      if (!enabled) {
        setStatus(null);
        setError(null);
        setLoading(false);
        return true;
      }

      if (!isAuthenticated || !token) {
        setStatus(null);
        setError(null);
        setLoading(false);
        return true;
      }

      const cacheAge = new Date().getTime() - sharedFeatureStatusCacheAt;
      if (!forceRefresh && sharedFeatureStatusCache && cacheAge < FEATURE_STATUS_CACHE_TTL_MS) {
        setStatus(sharedFeatureStatusCache);
        setError(null);
        setLoading(false);
        return true;
      }

      setLoading(true);
      setError(null);

      try {
        if (!sharedFeatureStatusInflight) {
          sharedFeatureStatusInflight = (async () => {
            const base = (API_URL || '').replace(/\/+$/, '');
            const res = await apiFetch(`${base}/api/features/status`, {
              method: 'GET',
              credentials: 'include',
            });

            if (!res.ok) {
              if (res.status === 401) {
                const payload = await res.json().catch(() => ({}) as { code?: string });
                const code = String(payload?.code || '').toUpperCase();
                if (code === 'TOKEN_EXPIRED' || code === 'INVALID_TOKEN' || code === 'NO_TOKEN') {
                  logout();
                  throw new Error('Session expired. Please sign in again.');
                }
              }
              throw new Error(`Feature status unavailable (${res.status})`);
            }

            const payload = (await res.json().catch(() => ({}))) as FeatureStatusResponse;
            const data = payload?.data ?? null;
            if (!data || typeof data !== 'object') {
              throw new Error('Invalid feature status response');
            }

            sharedFeatureStatusCache = data;
            sharedFeatureStatusCacheAt = new Date().getTime();
            return data;
          })().finally(() => {
            sharedFeatureStatusInflight = null;
          });
        }

        const data = await sharedFeatureStatusInflight;
        setStatus(data);
        return true;
      } catch (err: any) {
        setStatus(null);
        setError(err?.message || 'Failed to load feature status');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [enabled, isAuthenticated, token, logout]
  );

  useEffect(() => {
    if (!enabled) {
      setStatus(null);
      setError(null);
      setLoading(false);
      return;
    }
    void fetchStatus();
  }, [enabled, fetchStatus]);

  const pageVisible = usePageVisible();

  useEffect(() => {
    if (!enabled) return;
    if (!isAuthenticated) return;
    // Pause timer-based polling when the tab is hidden.
    if (!pageVisible) return;

    let pollMs = FEATURE_STATUS_POLL_MS;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    // Refresh once when tab becomes visible again.
    void fetchStatus(false);

    const schedulePoll = () => {
      timerId = setTimeout(async () => {
        try {
          const ok = await fetchStatus(true);
          if (ok) {
            pollMs = FEATURE_STATUS_POLL_MS; // reset on success
          } else {
            pollMs = Math.min(pollMs * 2, 300_000); // backoff on failure, max 5 min
          }
        } catch {
          pollMs = Math.min(pollMs * 2, 300_000); // backoff on failure, max 5 min
        }
        schedulePoll();
      }, pollMs);
    };
    schedulePoll();

    const onUsageUpdated = () => {
      void fetchStatus(true);
    };

    window.addEventListener('aivis-usage-updated', onUsageUpdated as EventListener);

    return () => {
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('aivis-usage-updated', onUsageUpdated as EventListener);
    };
  }, [enabled, fetchStatus, isAuthenticated, pageVisible]);

  const updatedAtLabel = useMemo(() => {
    return formatUpdatedTime(status?.generatedAt);
  }, [status?.generatedAt]);

  return {
    status,
    loading,
    error,
    updatedAtLabel,
    refresh: fetchStatus,
  };
}
