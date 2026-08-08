import React, { useEffect, useMemo, useState } from 'react';
import { API_URL } from '../config.js';

/**
 * AdminObservabilityPanel
 *
 * Replaces the placeholder "Next: ..." cards in the Admin console with real,
 * data-backed observability panels. Each panel fetches from an existing
 * /api/admin/* endpoint and renders live values — no decorative placeholders.
 *
 * Panels:
 *   - System Diagnostics  → /api/admin/health-deep (DB, memory, uptime, firecrawl)
 *   - Jobs / Queue Ops    → /api/admin/workers/health (queue depth, workers, redis/db)
 *   - Provider Failures   → /api/admin/provider-failures (AI provider health)
 *   - Tier / Entitlements → /api/admin/tier-audit (usage + entitlement snapshot)
 */

interface DeepHealth {
  status?: string;
  service?: { uptime_seconds?: number; node_version?: string; pid?: number };
  memory?: { rss_bytes?: number; heap_used_bytes?: number; heap_total_bytes?: number };
  database?: { status?: string; name?: string | null; latency_ms?: number };
  firecrawl?: { ok?: boolean; available?: boolean; error?: string };
  latency_ms?: number;
}

interface WorkerHealth {
  ok?: boolean;
  role?: string;
  redis_connected?: boolean;
  db_connected?: boolean;
  queue_core_enabled?: boolean;
  fix_worker_enabled?: boolean;
  pr_worker_enabled?: boolean;
  audit_queue_depth?: number;
  workers_registered?: string[];
}

interface ProviderFailure {
  stage?: string;
  provider?: string;
  model?: string;
  reason?: string;
  count?: number;
  last_failure_at?: string;
}

interface TierAuditRow {
  email?: string;
  tier?: string;
  usage?: number;
  limit?: number;
  status?: string;
}

interface Props {
  isAdmin: boolean;
  adminKey: string;
  adminHeaders: Record<string, string>;
}

function fmtBytes(bytes?: number): string {
  if (bytes == null) return '—';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function fmtUptime(seconds?: number): string {
  if (seconds == null) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${d}d ${h}h ${m}m`;
}

export default function AdminObservabilityPanel({ isAdmin, adminKey, adminHeaders }: Props) {
  const [deep, setDeep] = useState<DeepHealth | null>(null);
  const [workers, setWorkers] = useState<WorkerHealth | null>(null);
  const [failures, setFailures] = useState<ProviderFailure[]>([]);
  const [tierAudit, setTierAudit] = useState<TierAuditRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enabled = useMemo(() => isAdmin && !!adminKey.trim(), [isAdmin, adminKey]);

  const load = async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const [deepRes, workerRes, failRes, tierRes] = await Promise.all([
        fetch(`${API_URL}/api/admin/health-deep`, {
          headers: adminHeaders,
          credentials: 'include',
        }),
        fetch(`${API_URL}/api/admin/workers/health`, {
          headers: adminHeaders,
          credentials: 'include',
        }),
        fetch(`${API_URL}/api/admin/provider-failures?limit=20`, {
          headers: adminHeaders,
          credentials: 'include',
        }),
        fetch(`${API_URL}/api/admin/tier-audit`, { headers: adminHeaders, credentials: 'include' }),
      ]);

      if (deepRes.ok) setDeep((await deepRes.json()) as DeepHealth);
      if (workerRes.ok) setWorkers((await workerRes.json()) as WorkerHealth);
      if (failRes.ok) {
        const body = (await failRes.json()) as {
          snapshot?: { counters?: ProviderFailure[]; total_events?: number };
        };
        setFailures(Array.isArray(body?.snapshot?.counters) ? body.snapshot.counters : []);
      }
      if (tierRes.ok) {
        const body = (await tierRes.json()) as {
          all_users?: TierAuditRow[];
          summary?: Record<string, number>;
        };
        setTierAudit(Array.isArray(body?.all_users) ? body.all_users : []);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load observability data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (enabled) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  if (!enabled) return null;

  const dbOk = deep?.database?.status === 'ok';
  const redisOk = workers?.redis_connected;
  const queueDepth = workers?.audit_queue_depth ?? 0;

  return (
    <div className="mt-6">
      <div className="flex items-center justify-between mb-3">
        <p className="font-semibold text-white">Platform Observability</p>
        <button
          onClick={load}
          disabled={loading}
          className="text-xs px-3 py-1 rounded border border-white/20 text-white/80 hover:bg-white/10 disabled:opacity-50"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && <p className="text-xs text-red-400 mb-3">Observability load error: {error}</p>}

      <div className="grid md:grid-cols-2 gap-4">
        {/* System Diagnostics */}
        <div className="border border-white/14 rounded-lg p-5">
          <p className="font-semibold text-white">System Diagnostics</p>
          <div className="mt-3 space-y-2 text-sm text-white/75">
            <div className="flex justify-between">
              <span>Database</span>
              <span className={dbOk ? 'text-emerald-400' : 'text-red-400'}>
                {dbOk
                  ? `${deep?.database?.name || 'ok'} · ${deep?.database?.latency_ms ?? '—'}ms`
                  : 'degraded'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Redis</span>
              <span className={redisOk ? 'text-emerald-400' : 'text-amber-400'}>
                {redisOk ? 'connected' : 'unavailable'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Uptime</span>
              <span>{fmtUptime(deep?.service?.uptime_seconds)}</span>
            </div>
            <div className="flex justify-between">
              <span>Heap</span>
              <span>
                {fmtBytes(deep?.memory?.heap_used_bytes)} /{' '}
                {fmtBytes(deep?.memory?.heap_total_bytes)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Firecrawl</span>
              <span className={deep?.firecrawl?.ok ? 'text-emerald-400' : 'text-amber-400'}>
                {deep?.firecrawl?.ok ? 'available' : deep?.firecrawl?.error || 'unavailable'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Node</span>
              <span>{deep?.service?.node_version || '—'}</span>
            </div>
          </div>
        </div>

        {/* Jobs / Queue Ops */}
        <div className="border border-white/14 rounded-lg p-5">
          <p className="font-semibold text-white">Jobs / Queue Ops</p>
          <div className="mt-3 space-y-2 text-sm text-white/75">
            <div className="flex justify-between">
              <span>Audit queue depth</span>
              <span className={queueDepth > 0 ? 'text-amber-400' : 'text-emerald-400'}>
                {queueDepth}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Worker role</span>
              <span>{workers?.role || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span>Queue core</span>
              <span>{workers?.queue_core_enabled ? 'enabled' : 'disabled'}</span>
            </div>
            <div className="flex justify-between">
              <span>Fix worker</span>
              <span>{workers?.fix_worker_enabled ? 'enabled' : 'disabled'}</span>
            </div>
            <div className="flex justify-between">
              <span>PR worker</span>
              <span>{workers?.pr_worker_enabled ? 'enabled' : 'disabled'}</span>
            </div>
            <div>
              <span className="block text-xs text-white/50 mb-1">Registered workers</span>
              <div className="flex flex-wrap gap-1">
                {(workers?.workers_registered || []).length > 0 ? (
                  workers!.workers_registered!.map((w) => (
                    <span
                      key={w}
                      className="text-[11px] px-2 py-0.5 rounded bg-white/10 text-white/80"
                    >
                      {w}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-white/40">none registered</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Provider Failures */}
        <div className="border border-white/14 rounded-lg p-5">
          <p className="font-semibold text-white">AI Provider Failures</p>
          {failures.length === 0 ? (
            <p className="text-sm text-emerald-400 mt-3">No recent provider failures</p>
          ) : (
            <div className="mt-3 space-y-2">
              {failures.slice(0, 5).map((f, i) => (
                <div key={i} className="text-xs text-white/75 border-b border-white/8 pb-1">
                  <div className="flex justify-between">
                    <span className="font-medium">
                      {f.provider || 'unknown'}
                      {f.model ? ` · ${f.model}` : ''}
                    </span>
                    <span className="text-red-400">{f.count ?? 0} failures</span>
                  </div>
                  {f.reason && <div className="text-white/50 truncate">{f.reason}</div>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Tier / Entitlements */}
        <div className="border border-white/14 rounded-lg p-5">
          <p className="font-semibold text-white">Usage &amp; Entitlements</p>
          {tierAudit.length === 0 ? (
            <p className="text-sm text-white/50 mt-3">No tier-audit rows returned</p>
          ) : (
            <div className="mt-3 space-y-1">
              {tierAudit.slice(0, 6).map((row, i) => (
                <div
                  key={i}
                  className="flex justify-between text-xs text-white/75 border-b border-white/8 pb-1"
                >
                  <span className="truncate max-w-[55%]">{row.email || row.tier || '—'}</span>
                  <span>
                    {row.tier || '—'} · {row.usage ?? 0}/{row.limit ?? '∞'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
