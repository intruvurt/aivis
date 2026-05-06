import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Filter,
  RefreshCw,
  CheckCheck,
  Settings2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { API_URL } from '../config';
import AppPageFrame from '../components/AppPageFrame';
import { useAuthStore } from '../stores/authStore';
import { usePageMeta } from '../hooks/usePageMeta';
import { getNotificationDestination } from '../hooks/useNotifications';
import NotificationPreferencesPanel from '../components/NotificationPreferencesPanel';
import { getSupabaseClient, isSupabaseConfigured } from '../utils/supabase';

type NotificationItem = {
  id: string;
  scope: 'user' | 'platform';
  event_type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
};

type ScopeFilter = 'all' | 'account' | 'platform';

type ForensicAlert = {
  alert_id: string;
  scan_id: string | null;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  trigger_type: 'SCORE_DRIFT' | 'CITATION_LOSS' | 'SCHEMA_INVALIDATION';
  payload: {
    module: string;
    previous_score: number;
    new_score: number;
    diff_reason: string;
    citation_probability_delta_estimate: number;
  };
  status: 'UNREAD' | 'ACKNOWLEDGED' | 'RESOLVED';
  created_at: string;
};

type RemediationQueueItem = {
  id: string;
  alert_id: string;
  queue_status: 'OPEN' | 'DONE';
  suggested_action: string;
  route_hint: string | null;
  metadata?: Record<string, unknown> | null;
};

const NOTIFICATION_SYNC_EVENT = 'aivis:notifications:sync';

const FORENSIC_ALERT_EXPLANATIONS: Record<string, { purpose: string; nextAction: string }> = {
  SCORE_DRIFT: {
    purpose: 'This tracks sudden score movement so you can catch structural regressions early.',
    nextAction: 'Review the diff reason, then run Score Fix to restore lost points.',
  },
  CITATION_LOSS: {
    purpose: 'This warns when your entity disappears from prompts where it previously appeared.',
    nextAction: 'Open Prompt Intelligence and compare coverage before applying remediation.',
  },
  SCHEMA_INVALIDATION: {
    purpose: 'This signals that machine-readable schema is missing, broken, or no longer trusted.',
    nextAction: 'Patch schema first, then re-run an audit to confirm extraction recovery.',
  },
};

function explainNotificationEvent(eventType: string): string {
  const value = String(eventType || '').toLowerCase();
  if (value.includes('credit')) {
    return 'This is for billing and credit tracking so you understand usage changes.';
  }
  if (value.includes('scan') || value.includes('audit')) {
    return 'This is for scan lifecycle updates so you know when new evidence is ready.';
  }
  if (value.includes('team') || value.includes('invite') || value.includes('workspace')) {
    return 'This is for account and workspace management so access changes are visible.';
  }
  if (value.includes('alert') || value.includes('citation') || value.includes('schema')) {
    return 'This is for visibility risk monitoring so you can respond before citation decay spreads.';
  }
  return 'This is for platform activity tracking so you can quickly decide whether action is needed.';
}

export default function NotificationsPage() {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [creditOnly, setCreditOnly] = useState(false);
  const [working, setWorking] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [alerts, setAlerts] = useState<ForensicAlert[]>([]);
  const [queue, setQueue] = useState<RemediationQueueItem[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [alertsError, setAlertsError] = useState<string | null>(null);

  usePageMeta({
    title: 'Notifications',
    description:
      'Track account and platform notifications, scheduled events, and credit activity in one place.',
    path: '/notifications',
    ogTitle: 'AiVIS.biz Notifications',
  });

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await fetch(`${base}/api/features/notifications?limit=120`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
      });

      if (!res.ok) {
        throw new Error(`Unable to load notifications (${res.status})`);
      }

      const payload = (await res.json().catch(() => ({}))) as {
        data?: { notifications?: NotificationItem[]; unreadCount?: number };
      };

      const nextItems = Array.isArray(payload?.data?.notifications)
        ? payload.data!.notifications!
        : [];
      const nextUnread = Math.max(0, Number(payload?.data?.unreadCount || 0));

      setNotifications(nextItems);
      setUnreadCount(nextUnread);
    } catch (err: any) {
      setError(err?.message || 'Failed to load notifications');
      setNotifications([]);
      setUnreadCount(0);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, token]);

  const fetchAlertCenter = useCallback(async () => {
    if (!isAuthenticated) {
      setAlerts([]);
      setQueue([]);
      setAlertsLoading(false);
      return;
    }

    setAlertsLoading(true);
    setAlertsError(null);

    try {
      const base = (API_URL || '').replace(/\/+$/, '');

      const [alertsRes, queueRes] = await Promise.all([
        fetch(`${base}/api/features/alerts?limit=80&status=ALL`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: 'include',
        }),
        fetch(`${base}/api/features/alerts/remediation-queue?status=OPEN&limit=80`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: 'include',
        }),
      ]);

      if (!alertsRes.ok) {
        throw new Error(`Unable to load alerts (${alertsRes.status})`);
      }
      if (!queueRes.ok) {
        throw new Error(`Unable to load remediation queue (${queueRes.status})`);
      }

      const alertsPayload = (await alertsRes.json().catch(() => ({}))) as {
        data?: { alerts?: ForensicAlert[] };
      };
      const queuePayload = (await queueRes.json().catch(() => ({}))) as {
        data?: { queue?: RemediationQueueItem[] };
      };

      setAlerts(Array.isArray(alertsPayload?.data?.alerts) ? alertsPayload.data!.alerts! : []);
      setQueue(Array.isArray(queuePayload?.data?.queue) ? queuePayload.data!.queue! : []);
    } catch (err: any) {
      setAlertsError(err?.message || 'Failed to load alert center');
      setAlerts([]);
      setQueue([]);
    } finally {
      setAlertsLoading(false);
    }
  }, [isAuthenticated, token]);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    void fetchAlertCenter();
  }, [fetchAlertCenter]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (!isSupabaseConfigured) return;

    let channel: ReturnType<ReturnType<typeof getSupabaseClient>['channel']> | null = null;
    try {
      const client = getSupabaseClient();
      channel = client
        .channel('alerts-center')
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'forensic_alerts' },
          () => {
            void fetchAlertCenter();
          }
        )
        .subscribe();
    } catch {
      channel = null;
    }

    return () => {
      if (channel) {
        try {
          getSupabaseClient().removeChannel(channel);
        } catch {
          // no-op
        }
      }
    };
  }, [isAuthenticated, fetchAlertCenter]);

  const updateAlertStatus = useCallback(
    async (alertId: string, action: 'acknowledge' | 'resolve') => {
      if (!isAuthenticated) return;

      try {
        const base = (API_URL || '').replace(/\/+$/, '');
        const res = await fetch(
          `${base}/api/features/alerts/${encodeURIComponent(alertId)}/${action}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            credentials: 'include',
          }
        );

        if (!res.ok) return;
        await fetchAlertCenter();
      } catch {
        // no-op
      }
    },
    [isAuthenticated, token, fetchAlertCenter]
  );

  const markRead = useCallback(
    async (id: string) => {
      if (!id || !isAuthenticated) return;
      try {
        const base = (API_URL || '').replace(/\/+$/, '');
        const res = await fetch(
          `${base}/api/features/notifications/${encodeURIComponent(id)}/read`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            credentials: 'include',
          }
        );

        if (!res.ok) return;

        setNotifications((prev) =>
          prev.map((entry) => (entry.id === id ? { ...entry, is_read: true } : entry))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
        window.dispatchEvent(new CustomEvent(NOTIFICATION_SYNC_EVENT));
      } catch {
        // no-op
      }
    },
    [isAuthenticated, token]
  );

  const markAllRead = useCallback(async () => {
    if (!isAuthenticated) return;
    setWorking(true);
    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await fetch(`${base}/api/features/notifications/read-all`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
      });

      if (!res.ok) return;

      setNotifications((prev) => prev.map((entry) => ({ ...entry, is_read: true })));
      setUnreadCount(0);
      window.dispatchEvent(
        new CustomEvent(NOTIFICATION_SYNC_EVENT, { detail: { unreadCount: 0 } })
      );
    } finally {
      setWorking(false);
    }
  }, [isAuthenticated, token]);

  const filteredItems = useMemo(() => {
    return notifications.filter((item) => {
      if (scopeFilter === 'account' && item.scope !== 'user') return false;
      if (scopeFilter === 'platform' && item.scope !== 'platform') return false;
      if (creditOnly && !String(item.event_type || '').includes('credit')) return false;
      return true;
    });
  }, [notifications, scopeFilter, creditOnly]);

  useEffect(() => {
    const titleBase = 'Notifications - AiVIS.biz';
    document.title = unreadCount > 0 ? `(${unreadCount}) ${titleBase}` : titleBase;
    return () => {
      document.title = titleBase;
    };
  }, [unreadCount]);

  return (
    <AppPageFrame
      icon={<Bell className="h-5 w-5 text-blue-400" />}
      title="Notifications"
      subtitle="Monitor background jobs, scheduled events, credit activity, and delivery status without losing context in the app shell."
      maxWidthClass="max-w-6xl"
      actions={
        <>
          <button
            type="button"
            onClick={() => setShowPrefs((p) => !p)}
            className="rounded-full p-2 transition-colors hover:bg-white/8"
            aria-label="Notification settings"
          >
            <Settings2 className="h-4.5 w-4.5 text-white/55" />
          </button>
          <div className="text-xs px-3 py-1 rounded-full border border-white/10 bg-charcoal-light text-white/75">
            {unreadCount} unread
          </div>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-300/20 bg-amber-500/5 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Alert Center</h3>
              <p className="text-xs text-white/60 mt-1">
                Forensic alerts explain what changed, why it matters, and what action to take next.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void fetchAlertCenter();
              }}
              className="px-3 py-1.5 rounded-lg text-xs border border-white/10 bg-charcoal-light text-white/75 hover:text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh alerts
            </button>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-red-300/30 bg-red-500/10 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-red-200/80">Critical</p>
              <p className="text-xl font-semibold text-white">
                {alerts.filter((a) => a.severity === 'CRITICAL' && a.status !== 'RESOLVED').length}
              </p>
            </div>
            <div className="rounded-lg border border-amber-300/30 bg-amber-500/10 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-amber-200/80">Warning</p>
              <p className="text-xl font-semibold text-white">
                {alerts.filter((a) => a.severity === 'WARNING' && a.status !== 'RESOLVED').length}
              </p>
            </div>
            <div className="rounded-lg border border-cyan-300/30 bg-cyan-500/10 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-cyan-200/80">
                Remediation Queue
              </p>
              <p className="text-xl font-semibold text-white">
                {queue.filter((q) => q.queue_status === 'OPEN').length}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-white/10 bg-charcoal p-2">
            {alertsLoading ? (
              <p className="px-4 py-8 text-sm text-white/60">Loading forensic alerts…</p>
            ) : alertsError ? (
              <p className="px-4 py-8 text-sm text-red-300">{alertsError}</p>
            ) : alerts.length === 0 ? (
              <p className="px-4 py-8 text-sm text-white/60">No forensic alerts yet.</p>
            ) : (
              <div className="space-y-2">
                {alerts.map((alert) => {
                  const ts = new Date(alert.created_at);
                  const createdLabel = Number.isNaN(ts.getTime())
                    ? 'Unknown time'
                    : ts.toLocaleString();
                  const payload = alert.payload || {
                    module: 'Unknown',
                    previous_score: 0,
                    new_score: 0,
                    diff_reason: '',
                    citation_probability_delta_estimate: 0,
                  };
                  const explainer =
                    FORENSIC_ALERT_EXPLANATIONS[alert.trigger_type] || {
                      purpose: 'This alert marks a visibility change that may reduce citation probability.',
                      nextAction: 'Review details and route to Score Fix if impact is meaningful.',
                    };

                  return (
                    <div
                      key={alert.alert_id}
                      className="rounded-xl border border-white/10 bg-charcoal-light/30 px-4 py-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-white">
                          {alert.trigger_type.replace(/_/g, ' ')} • {payload.module}
                        </p>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-full border ${
                              alert.severity === 'CRITICAL'
                                ? 'border-red-300/40 text-red-200'
                                : alert.severity === 'WARNING'
                                  ? 'border-amber-300/40 text-amber-200'
                                  : 'border-cyan-300/40 text-cyan-200'
                            }`}
                          >
                            {alert.severity}
                          </span>
                          <span className="px-2 py-0.5 rounded-full border border-white/20 text-white/70">
                            {alert.status}
                          </span>
                        </div>
                      </div>
                      <p className="text-sm text-white/80 mt-1">{payload.diff_reason}</p>
                      <div className="mt-2 rounded-lg border border-white/10 bg-charcoal px-3 py-2">
                        <p className="text-[11px] text-white/75">
                          <span className="font-semibold text-white/90">What this is for:</span>{' '}
                          {explainer.purpose}
                        </p>
                        <p className="text-[11px] text-white/60 mt-1">
                          <span className="font-semibold text-white/80">What to do next:</span>{' '}
                          {explainer.nextAction}
                        </p>
                      </div>
                      <p className="text-xs text-white/55 mt-1">
                        Score {payload.previous_score.toFixed(1)} {'->'}{' '}
                        {payload.new_score.toFixed(1)} • Estimated citation probability impact{' '}
                        {payload.citation_probability_delta_estimate.toFixed(1)}%
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {alert.status === 'UNREAD' && (
                          <button
                            type="button"
                            onClick={() => {
                              void updateAlertStatus(alert.alert_id, 'acknowledge');
                            }}
                            className="px-2.5 py-1 rounded-md border border-cyan-300/40 bg-cyan-500/10 text-cyan-100 text-xs"
                          >
                            Acknowledge
                          </button>
                        )}
                        {alert.status !== 'RESOLVED' && (
                          <button
                            type="button"
                            onClick={() => {
                              void updateAlertStatus(alert.alert_id, 'resolve');
                            }}
                            className="px-2.5 py-1 rounded-md border border-emerald-300/40 bg-emerald-500/10 text-emerald-100 text-xs"
                          >
                            Mark resolved
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            navigate(`/app/score-fix?alert=${encodeURIComponent(alert.alert_id)}`);
                          }}
                          className="px-2.5 py-1 rounded-md border border-amber-300/40 bg-amber-500/10 text-amber-100 text-xs"
                        >
                          Apply Recommended Fix
                        </button>
                        <p className="text-[11px] text-white/45 ml-auto">{createdLabel}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {queue.length > 0 && (
            <div className="mt-4 rounded-xl border border-white/10 bg-charcoal p-3">
              <p className="text-xs font-semibold text-white/80 mb-2">Remediation Queue</p>
              <div className="space-y-2">
                {queue.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-white/10 bg-charcoal-light/30 px-3 py-2"
                  >
                    <p className="text-xs text-white/90">{item.suggested_action}</p>
                    <div className="mt-2 flex justify-between items-center">
                      <span className="text-[11px] text-white/50">Status: {item.queue_status}</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigate(`/app/score-fix?alert=${encodeURIComponent(item.alert_id)}`);
                        }}
                        className="text-[11px] px-2 py-1 rounded border border-cyan-300/30 text-cyan-200 bg-cyan-500/10"
                      >
                        Open fix flow
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── Notification Preferences (collapsible) ──────────────── */}
        {showPrefs && (
          <div className="rounded-xl border border-white/10 bg-charcoal p-5">
            <button
              type="button"
              onClick={() => setShowPrefs(false)}
              className="mb-4 flex items-center gap-2 text-xs text-white/55 hover:text-white transition-colors"
            >
              <ChevronUp className="w-3.5 h-3.5" /> Hide notification settings
            </button>
            <NotificationPreferencesPanel />
          </div>
        )}

        <div className="rounded-xl border border-white/10 bg-charcoal p-4 flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 text-xs text-white/70 mr-2">
            <Filter className="w-3.5 h-3.5" /> Filters
          </div>

          <button
            type="button"
            onClick={() => setScopeFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
              scopeFilter === 'all'
                ? 'border-cyan-300/40 bg-cyan-500/10 text-cyan-100'
                : 'border-white/10 bg-charcoal-light text-white/70 hover:text-white'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setScopeFilter('account')}
            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
              scopeFilter === 'account'
                ? 'border-cyan-300/40 bg-cyan-500/10 text-cyan-100'
                : 'border-white/10 bg-charcoal-light text-white/70 hover:text-white'
            }`}
          >
            Account
          </button>
          <button
            type="button"
            onClick={() => setScopeFilter('platform')}
            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
              scopeFilter === 'platform'
                ? 'border-cyan-300/40 bg-cyan-500/10 text-cyan-100'
                : 'border-white/10 bg-charcoal-light text-white/70 hover:text-white'
            }`}
          >
            Platform
          </button>
          <button
            type="button"
            onClick={() => setCreditOnly((prev) => !prev)}
            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
              creditOnly
                ? 'border-amber-300/40 bg-amber-500/10 text-amber-100'
                : 'border-white/10 bg-charcoal-light text-white/70 hover:text-white'
            }`}
          >
            Credit activity only
          </button>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchNotifications()}
              className="px-3 py-1.5 rounded-lg text-xs border border-white/10 bg-charcoal-light text-white/75 hover:text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button
              type="button"
              disabled={working || unreadCount <= 0}
              onClick={() => void markAllRead()}
              className="px-3 py-1.5 rounded-lg text-xs border border-white/10 bg-charcoal-light text-white/75 hover:text-white inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <CheckCheck className="w-3.5 h-3.5" /> Mark all read
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-charcoal p-2">
          {loading ? (
            <p className="px-4 py-8 text-sm text-white/60">Loading notifications…</p>
          ) : error ? (
            <p className="px-4 py-8 text-sm text-red-300">{error}</p>
          ) : filteredItems.length === 0 ? (
            <p className="px-4 py-8 text-sm text-white/60">No notifications for this filter yet.</p>
          ) : (
            <div className="space-y-2">
              {filteredItems.map((item) => {
                const ts = new Date(item.created_at);
                const createdLabel = Number.isNaN(ts.getTime())
                  ? 'Unknown time'
                  : ts.toLocaleString();

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      void markRead(item.id);
                      const dest = getNotificationDestination(item);
                      if (dest) navigate(dest);
                    }}
                    className={`w-full text-left rounded-xl border px-4 py-3 transition-colors ${
                      item.is_read
                        ? 'border-white/10 bg-charcoal-light/35 text-white/80 hover:bg-charcoal-light/50'
                        : 'border-cyan-300/30 bg-cyan-500/10 text-white hover:bg-cyan-500/15'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 justify-between">
                      <p className="text-sm font-semibold">{item.title}</p>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded-full border ${item.scope === 'platform' ? 'border-violet-300/40 text-violet-200' : 'border-white/20 text-white/70'}`}
                        >
                          {item.scope === 'platform' ? 'Platform' : 'Account'}
                        </span>
                        {!item.is_read && <span className="text-cyan-200">Unread</span>}
                      </div>
                    </div>

                    <p className="text-sm text-white/80 mt-1">{item.message}</p>
                    <p className="mt-1 text-xs text-white/60">
                      <span className="font-semibold text-white/80">What this is for:</span>{' '}
                      {explainNotificationEvent(item.event_type)}
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <p className="text-xs text-white/50">
                        {createdLabel} • {item.event_type}
                      </p>
                      {getNotificationDestination(item) && (
                        <span className="text-[10px] text-cyan-300/70">View →</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AppPageFrame>
  );
}
