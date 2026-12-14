import { Activity, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import useQueueActivity from '../hooks/useQueueActivity.js';

function relativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, Date.now() - t);
  const s = Math.round(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function humanizeType(type: string): string {
  return type.replace(/[._-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

interface LiveActivityPanelProps {
  accentClass?: string;
  borderClass?: string;
}

/**
 * Real-time, workspace-scoped view of the worker queues + recent activity.
 * Polls /api/features/activity. Safe to render on any authed page.
 */
export default function LiveActivityPanel({
  accentClass = 'text-sky-400',
  borderClass = 'border-white/10',
}: LiveActivityPanelProps) {
  const { data, loading, error } = useQueueActivity();

  const summary = data?.summary;
  const hasLiveWork = (summary?.inFlight ?? 0) > 0;

  return (
    <div className={`rounded-2xl border ${borderClass} bg-charcoal-deep/50 p-5`}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-white/80 flex items-center gap-1.5">
          <Activity className={`h-4 w-4 ${accentClass}`} /> Live Pipeline Activity
        </h2>
        <span className="flex items-center gap-1.5 text-xs text-white/45">
          {loading && <Loader2 className="h-3 w-3 animate-spin" />}
          {hasLiveWork ? (
            <span className="flex items-center gap-1 text-emerald-400">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              {summary?.inFlight} in flight
            </span>
          ) : (
            <span className="text-white/40">Idle</span>
          )}
        </span>
      </div>

      {error && (
        <p className="text-xs text-amber-400/80 mb-3">Activity feed temporarily unavailable.</p>
      )}

      {/* Summary tiles */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="rounded-lg border border-white/8 bg-charcoal-light/40 px-3 py-2 text-center">
          <p className="text-lg font-bold">
            {summary?.activeWorkers ?? 0}
            <span className="text-white/30 text-xs">/{summary?.totalWorkers ?? 0}</span>
          </p>
          <p className="text-[10px] uppercase tracking-wide text-white/50">Workers Active</p>
        </div>
        <div className="rounded-lg border border-white/8 bg-charcoal-light/40 px-3 py-2 text-center">
          <p className="text-lg font-bold">{summary?.inFlight ?? 0}</p>
          <p className="text-[10px] uppercase tracking-wide text-white/50">In Flight</p>
        </div>
        <div className="rounded-lg border border-white/8 bg-charcoal-light/40 px-3 py-2 text-center">
          <p
            className={`text-lg font-bold ${(summary?.retryStormQueues?.length ?? 0) > 0 ? 'text-amber-400' : ''}`}
          >
            {summary?.retryStormQueues?.length ?? 0}
          </p>
          <p className="text-[10px] uppercase tracking-wide text-white/50">Alerts</p>
        </div>
      </div>

      {/* Active queues */}
      {data?.queues && data.queues.length > 0 && (
        <div className="space-y-1.5 mb-4">
          {data.queues.slice(0, 6).map((q) => (
            <div
              key={q.queueName}
              className="flex items-center justify-between rounded-lg border border-white/6 bg-charcoal-light/30 px-3 py-1.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                {q.retryStorm ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                ) : q.healthy ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-white/25 shrink-0" />
                )}
                <span className="text-xs text-white/70 truncate">{q.queueName}</span>
                {q.activeContext?.domain && (
                  <span className="text-[10px] text-white/35 truncate">
                    · {q.activeContext.domain}
                  </span>
                )}
              </div>
              <span className="text-[10px] text-white/40 shrink-0 ml-2">
                {q.completed}✓{' '}
                {q.failed > 0 ? <span className="text-red-400/70">{q.failed}✕</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Recent activity feed */}
      <div className="border-t border-white/6 pt-3">
        <p className="text-[10px] uppercase tracking-wide text-white/40 mb-2">Recent Activity</p>
        {data?.recentActivity && data.recentActivity.length > 0 ? (
          <ul className="space-y-1.5">
            {data.recentActivity.slice(0, 6).map((a) => (
              <li key={a.id} className="flex items-center justify-between text-xs">
                <span className="text-white/65 truncate">{humanizeType(a.type)}</span>
                <span className="text-white/35 shrink-0 ml-2">{relativeTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-white/35">
            No recent activity yet. Run a scan to see live worker events.
          </p>
        )}
      </div>
    </div>
  );
}
