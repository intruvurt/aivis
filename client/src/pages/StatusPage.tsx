import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { API_URL } from '../config.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { SYNTHETIC_LABELS } from '../utils/syntheticLabels.js';

/** Mirrors server/src/services/systemStatusService.ts SystemStatusSnapshot. */
type ComponentState = 'operational' | 'degraded' | 'outage' | 'not_configured';

interface ComponentStatus {
  id: string;
  name: string;
  role: string;
  state: ComponentState;
  reason: string;
  latency_ms: number | null;
  checked_at: string;
  detail?: string;
}

interface SystemStatusSnapshot {
  overall: Exclude<ComponentState, 'not_configured'>;
  summary: string;
  generated_at: string;
  cache_ttl_seconds: number;
  api: ComponentStatus;
  database: ComponentStatus;
  ai: {
    state: Exclude<ComponentState, 'not_configured'>;
    summary: string;
    synthetic_fallback_active: boolean;
    providers: ComponentStatus[];
  };
}

const STATE_STYLE: Record<ComponentState, { dot: string; text: string; label: string }> = {
  operational: { dot: 'bg-emerald-400', text: 'text-emerald-300', label: 'Operational' },
  degraded: { dot: 'bg-amber-400', text: 'text-amber-300', label: 'Degraded' },
  outage: { dot: 'bg-rose-500', text: 'text-rose-300', label: 'Outage' },
  not_configured: { dot: 'bg-white/25', text: 'text-white/45', label: 'Not configured' },
};

const REASON_TEXT: Record<string, string> = {
  ok: 'Responding normally',
  slow: 'Responding slowly',
  auth_rejected: 'Credentials rejected by provider',
  rate_limited: 'Rate limited by provider',
  upstream_error: 'Provider returned an error',
  timeout: 'Did not respond in time',
  unreachable: 'Unreachable',
  not_configured: 'Not enabled on this deployment',
  models_in_backoff: 'Some models temporarily skipped',
};

const REFRESH_MS = 60_000;

function isSnapshot(v: unknown): v is SystemStatusSnapshot {
  const s = v as SystemStatusSnapshot;
  return Boolean(
    s &&
    typeof s.overall === 'string' &&
    s.api &&
    s.database &&
    s.ai &&
    Array.isArray(s.ai.providers)
  );
}

function StateBadge({ state }: { state: ComponentState }) {
  const s = STATE_STYLE[state] ?? STATE_STYLE.outage;
  return (
    <span className={`inline-flex items-center gap-2 text-sm font-medium ${s.text}`}>
      <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {s.label}
    </span>
  );
}

function ComponentRow({ c }: { c: ComponentStatus }) {
  return (
    <li className="flex flex-col gap-1 border-t border-white/8 px-4 py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white">{c.name}</p>
        <p className="text-xs text-white/50">
          {c.role}
          {' · '}
          {c.detail || REASON_TEXT[c.reason] || c.reason}
          {c.latency_ms != null && c.state !== 'not_configured' ? ` · ${c.latency_ms} ms` : ''}
        </p>
      </div>
      <StateBadge state={c.state} />
    </li>
  );
}

export default function StatusPage() {
  usePageMeta({
    title: 'System Status | AiVIS Cite Ledger',
    description:
      'Live health of the AiVIS Cite Ledger API, database and AI providers (OpenRouter and fallbacks), and whether audits are currently returning synthetic fallback results.',
    path: '/status',
  });

  const [snapshot, setSnapshot] = useState<SystemStatusSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/status`, { headers: { Accept: 'application/json' } });
      const body = await res.json().catch(() => null);
      if (!isSnapshot(body)) throw new Error(`Status endpoint returned HTTP ${res.status}`);
      setSnapshot(body);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not reach the API');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  return (
    <PublicPageFrame
      icon={Activity}
      title="System Status"
      subtitle="Live health of the API, database and AI providers behind every audit"
      maxWidthClass="max-w-3xl"
      showStandardBlocks={false}
    >
      <main
        id="status-main-content"
        aria-label="System status"
        aria-busy={loading}
        className="space-y-6"
      >
        {/* Overall */}
        <section
          className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:flex-row sm:items-center sm:justify-between"
          aria-live="polite"
        >
          <div>
            {error && !snapshot ? (
              <>
                <StateBadge state="outage" />
                <p className="mt-1 text-lg font-semibold text-white">API unreachable</p>
                <p className="text-xs text-white/50">{error}</p>
              </>
            ) : snapshot ? (
              <>
                <StateBadge state={snapshot.overall} />
                <p className="mt-1 text-lg font-semibold text-white">{snapshot.summary}</p>
                <p className="text-xs text-white/50">
                  Checked {new Date(snapshot.generated_at).toLocaleString()} · refreshes every{' '}
                  {Math.round(REFRESH_MS / 1000)}s{error ? ` · last refresh failed: ${error}` : ''}
                </p>
              </>
            ) : (
              <p className="text-sm text-white/60">Checking systems…</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-2 self-start rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/80 hover:bg-white/5 disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
        </section>

        {snapshot && (
          <>
            {/* Synthetic fallback notice */}
            {snapshot.ai.synthetic_fallback_active && (
              <section
                role="alert"
                className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-amber-100"
              >
                <p className="font-semibold">Audits are currently returning fallback results.</p>
                <p className="mt-1 text-xs text-amber-100/80">
                  No AI provider is responding, so new audits use deterministic checks only. Those
                  results are labeled{' '}
                  {SYNTHETIC_LABELS.map((l, i) => (
                    <React.Fragment key={l}>
                      {i > 0 ? ', ' : ''}
                      <span className="font-mono font-semibold">{l}</span>
                    </React.Fragment>
                  ))}{' '}
                  and are excluded from scoring and the ledger. Re-run them once AI providers
                  recover.
                </p>
              </section>
            )}

            <section aria-labelledby="core-heading">
              <h2
                id="core-heading"
                className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-white/45"
              >
                Core platform
              </h2>
              <ul className="rounded-2xl border border-white/10 bg-white/[0.02]">
                <ComponentRow c={snapshot.api} />
                <ComponentRow c={snapshot.database} />
              </ul>
            </section>

            <section aria-labelledby="ai-heading">
              <div className="mb-2 flex items-center justify-between">
                <h2
                  id="ai-heading"
                  className="text-xs font-semibold uppercase tracking-[0.16em] text-white/45"
                >
                  AI providers
                </h2>
                <StateBadge state={snapshot.ai.state} />
              </div>
              <p className="mb-2 text-xs text-white/55">{snapshot.ai.summary}</p>
              <ul className="rounded-2xl border border-white/10 bg-white/[0.02]">
                {snapshot.ai.providers.map((p) => (
                  <ComponentRow key={p.id} c={p} />
                ))}
              </ul>
            </section>

            <p className="text-xs text-white/40">
              Provider checks are zero-cost metadata calls (no completions). Results are cached for{' '}
              {snapshot.cache_ttl_seconds}s per API instance. Source: <code>GET /api/status</code>.
            </p>
          </>
        )}
      </main>
    </PublicPageFrame>
  );
}
