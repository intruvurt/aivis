import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, PauseCircle, PlayCircle } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { API_URL } from '../config.js';
import { useAuthStore } from '../stores/authStore.js';
import { apiFetch } from '../utils/api.js';

type ActiveMonitors = {
  scheduledRescans: number;
  competitors: number;
  citationJobs: number;
  brandIntegrity: number;
  projectAutoScans: number;
};

type MonitoringState = {
  paused: boolean;
  pausedAt: string | null;
  activeMonitors: ActiveMonitors;
};

const MONITOR_LABELS: Array<[keyof ActiveMonitors, string]> = [
  ['scheduledRescans', 'Scheduled rescans'],
  ['competitors', 'Competitor tracking'],
  ['citationJobs', 'Scheduled citation checks'],
  ['brandIntegrity', 'Brand Check monitoring'],
  ['projectAutoScans', 'Project auto-scans'],
];

/**
 * One switch that stops every background re-score on the account. Nothing is
 * deleted and each monitor keeps its own setting, so resuming brings back
 * exactly what was on before.
 */
export default function MonitoringPausePanel() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [state, setState] = useState<MonitoringState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const base = (API_URL || '').replace(/\/+$/, '');

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const res = await apiFetch(`${base}/api/features/monitoring/pause`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      if (!res.ok) throw new Error('load failed');
      const payload = await res.json();
      setState(payload?.data ?? null);
    } catch {
      setState(null);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, base]);

  useEffect(() => {
    void load();
  }, [load]);

  const setPaused = async (paused: boolean) => {
    setSaving(true);
    try {
      const res = await apiFetch(`${base}/api/features/monitoring/pause`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ paused }),
      });
      if (!res.ok) throw new Error('save failed');
      const payload = await res.json();
      setState(payload?.data ?? null);
      toast.success(paused ? 'All monitoring paused' : 'Monitoring resumed');
    } catch {
      toast.error(paused ? 'Could not pause monitoring' : 'Could not resume monitoring');
    } finally {
      setSaving(false);
    }
  };

  const activeTotal = state
    ? Object.values(state.activeMonitors || {}).reduce((sum, n) => sum + (Number(n) || 0), 0)
    : 0;

  return (
    <section
      aria-labelledby="monitoring-pause-title"
      className={`p-5 rounded-xl border ${
        state?.paused ? 'border-amber-400/30 bg-amber-400/[0.06]' : 'border-white/10 bg-white/[0.03]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 id="monitoring-pause-title" className="text-sm font-semibold text-white">
            Background monitoring
          </h3>
          <p className="mt-1 text-xs text-white/60 leading-relaxed max-w-xl">
            Monitoring re-checks your sites, competitors, citations and brand mentions on a schedule
            and sends alerts. Full audits and citation checks use AI. Pause it to stop all of that at
            once. Nothing is deleted, and each monitor keeps its own setting for when you resume.
          </p>
        </div>
        {loading ? (
          <Loader2 className="w-5 h-5 animate-spin text-white/60" aria-label="Loading" />
        ) : state ? (
          <button
            type="button"
            onClick={() => void setPaused(!state.paused)}
            disabled={saving}
            className={`text-sm px-4 py-2.5 rounded-full border font-medium flex items-center gap-2 transition-colors disabled:opacity-50 ${
              state.paused
                ? 'border-white/20 bg-white/10 text-white hover:bg-white/15'
                : 'border-amber-300/40 bg-amber-400/15 text-amber-100 hover:bg-amber-400/25'
            }`}
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : state.paused ? (
              <PlayCircle className="w-4 h-4" />
            ) : (
              <PauseCircle className="w-4 h-4" />
            )}
            {state.paused ? 'Resume monitoring' : 'Pause all monitoring'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void load()}
            className="text-xs px-3 py-2 rounded-full border border-white/15 text-white/70 hover:text-white"
          >
            Retry
          </button>
        )}
      </div>

      {state && (
        <div className="mt-4 text-xs text-white/70">
          {state.paused ? (
            <p className="text-amber-100/90">
              Paused{state.pausedAt ? ` since ${new Date(state.pausedAt).toLocaleString()}` : ''}. No
              background re-scores run and no monitoring alerts are sent.
            </p>
          ) : activeTotal === 0 ? (
            <p>No monitors are switched on.</p>
          ) : (
            <p>Running now:</p>
          )}
          {activeTotal > 0 && (
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {MONITOR_LABELS.filter(([key]) => (state.activeMonitors?.[key] ?? 0) > 0).map(
                ([key, label]) => (
                  <li key={key} className="flex justify-between gap-3 rounded-lg bg-white/[0.04] px-3 py-1.5">
                    <span>{label}</span>
                    <span className="tabular-nums text-white">{state.activeMonitors[key]}</span>
                  </li>
                ),
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
