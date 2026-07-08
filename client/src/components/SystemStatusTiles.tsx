import React from 'react';
import useSystemStatus from '../hooks/useSystemStatus.js';
import { CheckCircle, AlertCircle, Clock } from 'lucide-react';

function Tile({
  title,
  status,
  timestamp,
  ok,
}: {
  title: string;
  status?: string;
  timestamp?: string;
  ok?: boolean;
}) {
  const bg = ok ? 'bg-emerald-500/8 border-emerald-500/20' : 'bg-rose-500/6 border-rose-500/20';
  const color = ok ? 'text-emerald-300' : 'text-rose-300';
  return (
    <article className={`rounded-lg border p-4 ${bg}`} role="status" aria-live="polite">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-white">{title}</h4>
        <div className="flex items-center gap-2">
          {ok ? (
            <CheckCircle className={`h-5 w-5 ${color}`} />
          ) : (
            <AlertCircle className={`h-5 w-5 ${color}`} />
          )}
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-300">{status ?? (ok ? 'ok' : 'unavailable')}</p>
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
        <Clock className="h-3 w-3 text-slate-400" />
        <span>{timestamp ? new Date(timestamp).toLocaleString() : 'unknown'}</span>
      </div>
    </article>
  );
}

export default function SystemStatusTiles() {
  const s = useSystemStatus(15000);
  // Parse friendly analyze fields when available
  let analyzeFriendly = 'unavailable';
  if (s.analyze?.data && typeof s.analyze.data === 'object') {
    try {
      const d: any = s.analyze.data;
      analyzeFriendly = `db:${d.database ?? 'unknown'} redis:${d.redis ?? 'unknown'} workers:${d.auditWorkers ?? d.auditWorkersStatus ?? 'unknown'}`;
    } catch {
      analyzeFriendly = JSON.stringify(s.analyze.data);
    }
  } else if (s.analyze?.status) {
    analyzeFriendly = String(s.analyze.status);
  }

  let workersFriendly = 'unavailable';
  if (s.workers?.data && typeof s.workers.data === 'object') {
    try {
      const w: any = s.workers.data;
      workersFriendly = `queueDepth:${w.queueDepth ?? 'n/a'} stuck:${w.stuckScans ?? 'n/a'} redis:${w.redis ?? 'n/a'}`;
    } catch {
      workersFriendly = JSON.stringify(s.workers.data);
    }
  } else if (s.workers?.status) {
    workersFriendly = String(s.workers.status);
  }

  return (
    <section className="mb-8">
      <h2 className="mb-4 text-xl font-bold text-white">Live Platform Status</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <Tile
          title="API (basic)"
          ok={s.api?.ok}
          status={s.api?.status || (s.api?.data && JSON.stringify(s.api.data))}
          timestamp={s.api?.timestamp}
        />
        <Tile
          title="Analyze (DB / Redis / LLM)"
          ok={s.analyze?.ok}
          status={analyzeFriendly}
          timestamp={s.analyze?.timestamp}
        />
        <Tile
          title="Workers / Queue"
          ok={s.workers?.ok}
          status={workersFriendly}
          timestamp={s.workers?.timestamp}
        />
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Last refreshed: {s.lastUpdated ? new Date(s.lastUpdated).toLocaleString() : 'never'}
      </p>
    </section>
  );
}
