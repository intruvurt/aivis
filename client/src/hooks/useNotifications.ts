import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { API_URL } from '../config.js';
import { useAuthStore } from '../stores/authStore.js';
import { useSettingsStore } from '../stores/settingsStore.js';
import { apiFetch } from '../utils/api.js';
import usePageVisible from './usePageVisible.js';

const NOTIFICATIONS_SSE_ENABLED =
  (import.meta.env.VITE_NOTIFICATIONS_SSE_ENABLED as string | undefined) !== 'false';
const NOTIFICATIONS_SSE_CROSS_ORIGIN =
  (import.meta.env.VITE_NOTIFICATIONS_SSE_CROSS_ORIGIN as string | undefined) === 'true';
const NOTIFICATION_SYNC_EVENT = 'aivis:notifications:sync';

function isSyntheticBrowserRun(): boolean {
  if (typeof navigator === 'undefined') return false;

  const ua = String(navigator.userAgent || '');
  if (!ua) return false;

  if ((navigator as Navigator & { webdriver?: boolean }).webdriver) return true;

  return /HeadlessChrome|Lighthouse|GTmetrix|Pingdom|UptimeRobot|crawler|spider|bot/i.test(ua);
}

export type NotificationItem = {
  id: string;
  scope: 'user' | 'platform';
  event_type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
};

/** Resolve a navigation path for a notification based on its event_type and metadata. */
export function getNotificationDestination(item: NotificationItem): string | null {
  const m = item.metadata ?? {};
  const auditId = typeof m.auditId === 'string' ? m.auditId : undefined;
  const reportsPath = auditId
    ? `/app/reports?audit=${encodeURIComponent(auditId)}`
    : '/app/reports';

  switch (item.event_type) {
    case 'audit_completed':
    case 'scheduled_rescan_completed':
    case 'auto_score_fix_rescan_completed':
    case 'deploy_verification_completed':
    case 'agent_task_completed':
      return reportsPath;
    case 'scheduled_rescan_failed':
    case 'scheduled_rescan_skipped':
    case 'auto_score_fix_rescan_failed':
    case 'deploy_verification_failed':
      return '/app/settings';
    case 'auto_score_fix_rescan_scheduled':
      return reportsPath;
    case 'plan_upgraded':
    case 'plan_downgraded':
    case 'plan_canceled':
      return '/app/settings';
    case 'trial_started':
    case 'trial_converted':
    case 'trial_expired':
      return '/pricing';
    case 'credit_added':
    case 'credit_spent':
      return '/app/settings';
    case 'forensic_alert':
      return '/app/notifications';
    default:
      return null;
  }
}

type NotificationResponse = {
  success?: boolean;
  data?: {
    unreadCount?: number;
    notifications?: NotificationItem[];
  };
};

function isLikelyNetworkFailure(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : String(error || '');
  const value = message.toLowerCase();
  return (
    value.includes('failed to fetch') ||
    value.includes('network') ||
    value.includes('internet') ||
    value.includes('name_not_resolved') ||
    value.includes('unreachable') ||
    value.includes('timeout') ||
    value.includes('api_transient_outage') ||
    value.includes('api_unreachable')
  );
}

function parseTimestamp(input: string | undefined): number {
  if (!input) return 0;
  const value = new Date(input).getTime();
  return Number.isFinite(value) ? value : 0;
}

export default function useNotifications() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const browserNotificationsEnabled = useSettingsStore((s) => s.browserNotifications);
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const initializedRef = useRef(false);
  const latestSeenMsRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const sseSuppressedRef = useRef(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const networkFailureCountRef = useRef(0);
  const blockedUntilMsRef = useRef(0);
  const authBlockedUntilMsRef = useRef(0);
  const lastBlockedTokenRef = useRef<string | null>(null);
  // Consecutive 401/403 answers, across token changes. A refresh hands out a
  // new token, which used to lift the block at once; if the server still
  // rejects it, every refresh produced another 401 (the console storm seen on
  // 16 Dec). After a few in a row, wait before trying again.
  const consecutiveAuthFailuresRef = useRef(0);
  const authRetryNotBeforeMsRef = useRef(0);

  const playNotificationDing = useCallback(() => {
    try {
      const audioWindow = window as Window & {
        webkitAudioContext?: typeof AudioContext;
      };
      const AudioContextCtor = audioWindow.AudioContext || audioWindow.webkitAudioContext;
      if (!AudioContextCtor) return;
      const context = new AudioContextCtor();
      const oscillator = context.createOscillator();
      const gain = context.createGain();

      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, context.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(660, context.currentTime + 0.12);

      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.018, context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18);

      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(context.currentTime);
      oscillator.stop(context.currentTime + 0.2);
      oscillator.onended = () => {
        if (typeof context.close === 'function') context.close().catch(() => {});
      };
    } catch {
      // keep notification flow silent on audio failures
    }
  }, []);

  const lastFetchAtRef = useRef(0);

  const fetchNotifications = useCallback(async (): Promise<boolean> => {
    const nowMs = Date.now();

    if (blockedUntilMsRef.current > nowMs) {
      return false;
    }

    const activeToken = useAuthStore.getState().token ?? null;
    if (
      lastBlockedTokenRef.current &&
      lastBlockedTokenRef.current !== activeToken &&
      nowMs >= authRetryNotBeforeMsRef.current
    ) {
      authBlockedUntilMsRef.current = 0;
      lastBlockedTokenRef.current = null;
    }

    if (authBlockedUntilMsRef.current > nowMs) {
      return false;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      blockedUntilMsRef.current = nowMs + 30_000;
      return false;
    }

    // Minimum 8s gap between fetches to avoid spamming the server
    const now = nowMs;
    if (now - lastFetchAtRef.current < 8_000) return true;
    lastFetchAtRef.current = now;

    if (!isAuthenticated) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return true;
    }

    // Guard against hydrated-user / expired-token state where isAuthenticated=true but
    // token is null, apiFetch would send the request without an Authorization header,
    // producing 401 AUTH.MISSING_TOKEN noise on the server.
    if (!useAuthStore.getState().token) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return true;
    }

    setLoading(true);

    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await apiFetch('/api/features/notifications?limit=25', {
        method: 'GET',
        credentials: 'include',
      });

      if (!res.ok) {
        // Handle 503 Service Unavailable - notification subsystem degraded
        if (res.status === 503) {
          const degradedHeader = res.headers.get('X-System-Degraded');
          console.warn('[Notifications] Subsystem unavailable:', degradedHeader || 'notifications');
          // Don't clear existing notifications - keep showing stale data if available
          // Set a flag that notifications are temporarily unavailable
          setNotifications((prev) => prev); // Keep existing
          setUnreadCount((prev) => prev); // Keep existing
          setLoading(false);
          // Return false to indicate fetch failed but not to retry aggressively
          return false;
        }

        if (res.status === 401 || res.status === 403) {
          // Any auth failure is terminal for background polling. Notification
          // polling is non-critical, so do not force a global logout from this
          // path, but stop hammering the endpoint until the auth state changes.
          // Treating every 401/403 as a hard stop (not just specific codes)
          // prevents the retry storm seen when a stale/expired session returns
          // a generic 401 that previously fell through to an unbounded retry.
          // Block until the token changes (login/refresh). A 5-minute timeout
          // kept re-probing a session the server had already rejected.
          authBlockedUntilMsRef.current = Number.MAX_SAFE_INTEGER;
          lastBlockedTokenRef.current = useAuthStore.getState().token ?? null;
          consecutiveAuthFailuresRef.current += 1;
          // First rejection: a new token may retry at once. From the second
          // in a row: 1 min, 2 min, 4 min ... capped at 15 min.
          const failures = consecutiveAuthFailuresRef.current;
          authRetryNotBeforeMsRef.current =
            failures <= 1 ? 0 : Date.now() + Math.min(60_000 * 2 ** (failures - 2), 15 * 60_000);
          return false;
        }
        if (res.status >= 500 || res.status === 429 || res.status === 408) {
          const failures = Math.min(networkFailureCountRef.current + 1, 5);
          networkFailureCountRef.current = failures;
          blockedUntilMsRef.current =
            Date.now() + Math.min(10_000 * Math.pow(2, failures - 1), 120_000);
        }
        throw new Error(`Notification fetch failed (${res.status})`);
      }

      const payload = (await res.json().catch(() => ({}))) as NotificationResponse;
      const nextItems = Array.isArray(payload?.data?.notifications)
        ? payload.data!.notifications!
        : [];
      const nextUnread = Math.max(0, Number(payload?.data?.unreadCount || 0));

      if (initializedRef.current) {
        const newItems = nextItems.filter((item) => {
          const createdMs = parseTimestamp(item.created_at);
          return createdMs > latestSeenMsRef.current && !item.is_read;
        });

        if (newItems.length > 0 && soundEnabled) {
          playNotificationDing();
        }

        for (const item of newItems.slice(0, 2)) {
          toast(item.title || 'New notification', {
            icon: item.scope === 'platform' ? '📢' : '🔔',
          });

          if (
            browserNotificationsEnabled &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          ) {
            try {
              const browserNotice = new Notification(
                item.title || 'AiVIS Cite Ledger Notification',
                {
                  body: item.message || 'You have a new update.',
                  tag: `aivis-notification-${item.id}`,
                  silent: true,
                }
              );
              window.setTimeout(() => browserNotice.close(), 8000);
            } catch {
              // Browser may block notification construction
            }
          }
        }
      }

      const latestMs = nextItems.reduce(
        (max, item) => Math.max(max, parseTimestamp(item.created_at)),
        latestSeenMsRef.current
      );
      latestSeenMsRef.current = latestMs;
      initializedRef.current = true;
      networkFailureCountRef.current = 0;
      blockedUntilMsRef.current = 0;
      authBlockedUntilMsRef.current = 0;
      lastBlockedTokenRef.current = null;
      consecutiveAuthFailuresRef.current = 0;
      authRetryNotBeforeMsRef.current = 0;

      setNotifications(nextItems);
      setUnreadCount(nextUnread);
      return true;
    } catch (error) {
      if (isLikelyNetworkFailure(error)) {
        const failures = Math.min(networkFailureCountRef.current + 1, 5);
        networkFailureCountRef.current = failures;
        blockedUntilMsRef.current =
          Date.now() + Math.min(10_000 * Math.pow(2, failures - 1), 120_000);
      }
      // Silent fail for background polling.
      return false;
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, browserNotificationsEnabled, soundEnabled, playNotificationDing]);

  const markRead = useCallback(
    async (id: string) => {
      if (!id || !isAuthenticated) return;
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await apiFetch(`/api/features/notifications/${encodeURIComponent(id)}/read`, {
        method: 'POST',
        credentials: 'include',
      });

      if (!res.ok) return;

      setNotifications((prev) =>
        prev.map((item) => (item.id === id ? { ...item, is_read: true } : item))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      window.dispatchEvent(
        new CustomEvent(NOTIFICATION_SYNC_EVENT, {
          detail: { unreadCount: Math.max(0, unreadCount - 1) },
        })
      );
    },
    [isAuthenticated, unreadCount]
  );

  const markAllRead = useCallback(async () => {
    if (!isAuthenticated) return;
    const base = (API_URL || '').replace(/\/+$/, '');
    const res = await apiFetch('/api/features/notifications/read-all', {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) return;

    // Clear the list entirely so the dropdown empties after mark-all-read
    setNotifications([]);
    setUnreadCount(0);
    window.dispatchEvent(new CustomEvent(NOTIFICATION_SYNC_EVENT, { detail: { unreadCount: 0 } }));
  }, [isAuthenticated]);

  const dismissAll = useCallback(() => {
    setNotifications([]);
    setUnreadCount(0);
    window.dispatchEvent(new CustomEvent(NOTIFICATION_SYNC_EVENT, { detail: { unreadCount: 0 } }));
  }, []);

  useEffect(() => {
    const onSync = (event: Event) => {
      const custom = event as CustomEvent<{ unreadCount?: number }>;
      if (typeof custom.detail?.unreadCount === 'number') {
        setUnreadCount(Math.max(0, custom.detail.unreadCount));
      }
      void fetchNotifications();
    };

    window.addEventListener(NOTIFICATION_SYNC_EVENT, onSync);
    return () => window.removeEventListener(NOTIFICATION_SYNC_EVENT, onSync);
  }, [fetchNotifications]);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  const pageVisible = usePageVisible();

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const closeStream = useCallback(() => {
    clearReconnectTimer();
    setStreamConnected(false);
    try {
      eventSourceRef.current?.close();
    } catch {
      // ignore close errors
    }
    eventSourceRef.current = null;
  }, [clearReconnectTimer]);

  // SSE real-time connection - pushes from server when notifications are created
  useEffect(() => {
    if (!isAuthenticated || !pageVisible) {
      closeStream();
      return;
    }

    if (!NOTIFICATIONS_SSE_ENABLED || isSyntheticBrowserRun()) {
      sseSuppressedRef.current = true;
      closeStream();
      return;
    }

    const base = (API_URL || '').replace(/\/+$/, '');
    const isCrossOriginApi = (() => {
      try {
        const origin = new URL(base, window.location.origin).origin;
        return origin !== window.location.origin;
      } catch {
        return false;
      }
    })();

    if (isCrossOriginApi && !NOTIFICATIONS_SSE_CROSS_ORIGIN) {
      sseSuppressedRef.current = true;
      closeStream();
      return;
    }

    sseSuppressedRef.current = false;

    if (sseSuppressedRef.current) {
      closeStream();
      return;
    }

    const token = useAuthStore.getState().token;
    if (!token) {
      closeStream();
      return;
    }

    let disposed = false;

    const connect = () => {
      if (disposed) return;
      closeStream();
      const url = `${base}/api/features/notifications/stream?token=${encodeURIComponent(token)}`;

      let es: EventSource;
      try {
        es = new EventSource(url);
      } catch {
        reconnectTimerRef.current = setTimeout(connect, 15000);
        return;
      }

      eventSourceRef.current = es;

      es.addEventListener('connected', () => {
        setStreamConnected(true);
        reconnectAttemptRef.current = 0; // reset backoff on successful connect
        clearReconnectTimer();
      });

      es.addEventListener('notification', () => {
        void fetchNotifications();
      });

      es.onerror = () => {
        setStreamConnected(false);
        try {
          es.close();
        } catch {
          // ignore close errors
        }
        if (!disposed) {
          clearReconnectTimer();
          if (isCrossOriginApi && reconnectAttemptRef.current >= 1) {
            // QUIC/SSE transport failures can loop on some edge paths; fall back to polling.
            sseSuppressedRef.current = true;
            return;
          }
          // Exponential backoff: 15s → 30s → 60s → 120s (cap)
          const attempt = reconnectAttemptRef.current;
          const delay = Math.min(15_000 * Math.pow(2, attempt), 120_000);
          reconnectAttemptRef.current = attempt + 1;
          reconnectTimerRef.current = setTimeout(connect, delay);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      reconnectAttemptRef.current = 0;
      closeStream();
    };
  }, [isAuthenticated, pageVisible, fetchNotifications, closeStream, clearReconnectTimer]);

  // Fallback polling - only runs when SSE is NOT connected (avoids duplicate traffic)
  useEffect(() => {
    // Signed-out visitors never poll. A persisted-but-empty session has no token to send.
    if (!isAuthenticated || !useAuthStore.getState().token) return;
    if (!pageVisible) return;

    // SSE handles real-time when connected - skip polling entirely
    if (streamConnected) return;

    // If auth is currently blocked (e.g. a 401/403 was just received), do not
    // fire an immediate fetch here. The auth-blocked guard inside
    // fetchNotifications already short-circuits, but skipping the immediate
    // call avoids re-entering the retry loop on every identity change.
    if (authBlockedUntilMsRef.current > Date.now()) return;

    const basePollMs = 120_000; // 120s when SSE is down
    let pollMs = basePollMs;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    // Fetch once when tab becomes visible again.
    void fetchNotifications();

    const schedulePoll = () => {
      timerId = setTimeout(async () => {
        // Re-check: if SSE reconnected, stop polling
        if (streamConnected) return;
        // Stop polling while auth is blocked; the auth-state change effect
        // will resume once the token/session is refreshed.
        if (authBlockedUntilMsRef.current > Date.now()) return;
        try {
          const ok = await fetchNotifications();
          if (ok) {
            pollMs = 120_000;
          } else {
            pollMs = Math.min(pollMs * 2, 240_000);
          }
        } catch {
          pollMs = Math.min(pollMs * 2, 240_000);
        }
        schedulePoll();
      }, pollMs);
    };
    schedulePoll();

    return () => {
      if (timerId) clearTimeout(timerId);
    };
  }, [fetchNotifications, isAuthenticated, pageVisible, streamConnected]);

  // ── Browser tab title blinking when unread notifications exist ──
  const originalTitleRef = useRef(document.title);
  const blinkIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    // Capture the base title once (before any blinking modifies it)
    if (!blinkIntervalRef.current) {
      originalTitleRef.current = document.title;
    }

    const shouldBlink = unreadCount > 0 && !pageVisible;

    if (shouldBlink) {
      let show = true;
      blinkIntervalRef.current = setInterval(() => {
        document.title = show
          ? `(${unreadCount}) New notification, AiVIS Cite Ledger`
          : originalTitleRef.current;
        show = !show;
      }, 1200);
    } else {
      // Restore original title and stop blinking
      if (blinkIntervalRef.current) {
        clearInterval(blinkIntervalRef.current);
        blinkIntervalRef.current = null;
      }
      document.title = originalTitleRef.current;
    }

    return () => {
      if (blinkIntervalRef.current) {
        clearInterval(blinkIntervalRef.current);
        blinkIntervalRef.current = null;
      }
      document.title = originalTitleRef.current;
    };
  }, [unreadCount, pageVisible]);

  const recent = useMemo(() => notifications.slice(0, 6), [notifications]);

  return {
    notifications: recent,
    unreadCount,
    loading,
    refresh: fetchNotifications,
    markRead,
    markAllRead,
    dismissAll,
  };
}
