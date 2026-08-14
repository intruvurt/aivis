import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, Loader2, ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import type { DomainAuditRun, DomainAuditSummary } from '@aivis/shared-types';

const POLL_MS = 2500;

function scoreColor(score: number): string {
  if (score >= 70) return 'text-emerald-400';
  if (score >= 40) return 'text-amber-400';
  return 'text-rose-400';
}

function statusDot(status: 'ready' | 'partial' | 'weak'): string {
  return status === 'ready'
    ? 'bg-emerald-400'
    : status === 'partial'
      ? 'bg-amber-400'
      : 'bg-rose-400';
}

export default function DomainAuditPage() {
  const [url, setUrl] = useState('');
  const [run, setRun] = useState<DomainAuditRun | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollFnRef = useRef<(runId: string) => Promise<void>>(async () => {});

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const poll = useCallback(
    async (runId: string) => {
      try {
        const r = await apiFetch(`/api/domain-audit/${encodeURIComponent(runId)}`);
        const d = await r.json();
        if (d?.run) {
          setRun(d.run as DomainAuditRun);
          if (d.run.status === 'complete' || d.run.status === 'failed') {
            stopPolling();
            return;
          }
        }
      } catch {
        /* keep polling, transient */
      }
      pollRef.current = setTimeout(() => pollFnRef.current(runId), POLL_MS);
    },
    [stopPolling]
  );

  pollFnRef.current = poll;

  useEffect(() => () => stopPolling(), [stopPolling]);

  const start = useCallback(async () => {
    const trimmed = url.trim();
    if (!trimmed) return;
    setStarting(true);
    setError(null);
    setRun(null);
    stopPolling();
    try {
      const r = await apiFetch('/api/domain-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const d = await r.json();
      if (!r.ok || !d?.runId) {
        setError(d?.error || 'Could not start the audit. Check the URL and try again.');
        return;
      }
      poll(d.runId);
    } catch {
      setError('Could not start the audit. Please try again.');
    } finally {
      setStarting(false);
    }
  }, [url, poll, stopPolling]);

  const summary = (run?.summary as DomainAuditSummary | null) || null;
  const isRunning = run && run.status !== 'complete' && run.status !== 'failed';

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 text-white sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <Globe className="h-6 w-6 text-orange-400" />
        <div>
          <h1 className="text-xl font-bold">Full Domain Audit</h1>
          <p className="text-sm text-white/60">
            Scan your whole site, not just one page, see every page AI can and can't cite.
          </p>
        </div>
      </div>

      {/* Input */}
      <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
        <label className="text-xs uppercase tracking-wide text-white/50">
          Enter your homepage URL
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && start()}
            placeholder="https://yourdomain.com"
            className="flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm outline-none focus:border-orange-400/50"
          />
          <button
            onClick={start}
            disabled={starting || !!isRunning || !url.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-black transition hover:bg-orange-400 disabled:opacity-50"
          >
            {starting || isRunning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            {isRunning ? 'Scanning…' : 'Run Full Audit'}
          </button>
        </div>
        <p className="mt-2 text-xs text-white/45">
          We'll find your pages, check each one the way AI answer engines do, and show you exactly
          what to fix first.
        </p>
        {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}
      </div>

      {/* Progress */}
      {isRunning && (
        <div className="mt-5 rounded-2xl border border-white/10 bg-charcoal-deep p-5">
          <div className="flex items-center gap-2 text-sm text-white/80">
            <Loader2 className="h-4 w-4 animate-spin text-orange-400" />
            {run!.status === 'discovering' && 'Finding your pages…'}
            {run!.status === 'scanning' &&
              `Checking each page… (${run!.scannedCount} of ${run!.discoveredCount})`}
            {run!.status === 'aggregating' && 'Adding it all up…'}
          </div>
          {run!.discoveredCount > 0 && (
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-orange-400 transition-all"
                style={{
                  width: `${Math.round((run!.scannedCount / Math.max(1, run!.discoveredCount)) * 100)}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {run?.status === 'failed' && (
        <div className="mt-5 flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 text-rose-400" />
          <span>{run.error || 'The audit could not be completed.'}</span>
        </div>
      )}

      {/* Results */}
      {run?.status === 'complete' && summary && (
        <div className="mt-6 space-y-5">
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-white/50">
                  Site citation readiness
                </p>
                <p className={`text-4xl font-bold ${scoreColor(summary.siteScore)}`}>
                  {summary.siteScore}
                  <span className="text-lg text-white/40">/100</span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs uppercase tracking-wide text-white/50">Entity resolution</p>
                <p
                  className={`text-2xl font-semibold ${scoreColor(summary.entityResolutionScore)}`}
                >
                  {summary.entityResolutionScore}/100
                </p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-white/75">{summary.executiveSummary}</p>
          </div>

          {/* Heatmap */}
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
            <p className="text-sm font-semibold text-white/90">Citation readiness heatmap</p>
            <p className="mb-3 text-xs text-white/50">
              Green pages are citation-ready. Red pages are invisible to AI, start there.
            </p>
            <div className="space-y-1.5">
              {summary.heatmap.map((h) => (
                <div
                  key={h.url}
                  className="flex items-center gap-3 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm"
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDot(h.status)}`} />
                  <span className="flex-1 truncate text-white/75">
                    {h.url}
                    {h.isHomepage ? ' (home)' : ''}
                  </span>
                  <span className={`font-semibold ${scoreColor(h.score)}`}>{h.score}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Remediation */}
          {summary.remediation.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
              <p className="mb-3 text-sm font-semibold text-white/90">Fix these first</p>
              <div className="space-y-3">
                {summary.remediation.map((rem, i) => (
                  <div key={i} className="rounded-lg border border-white/10 bg-black/20 p-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={
                          rem.priority === 'critical'
                            ? 'rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-rose-300'
                            : rem.priority === 'high'
                              ? 'rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300'
                              : 'rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-white/60'
                        }
                      >
                        {rem.priority}
                      </span>
                      <span className="text-sm font-medium text-white/90">{rem.title}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-white/65">{rem.detail}</p>
                    {rem.fix && (
                      <div className="mt-2.5">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="text-[10px] uppercase tracking-wide text-white/45">
                            Copy-paste fix · {rem.fix.filename}
                          </span>
                          <button
                            onClick={() => navigator.clipboard?.writeText(rem.fix!.code)}
                            className="rounded border border-white/15 px-2 py-0.5 text-[10px] text-white/70 transition hover:border-orange-400/40 hover:text-white"
                          >
                            Copy
                          </button>
                        </div>
                        <pre className="max-h-64 overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 text-[11px] leading-relaxed text-emerald-200/90">
                          <code>{rem.fix.code}</code>
                        </pre>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Entity consistency */}
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-white/90">
              {summary.entityConsistency.issues.length === 0 ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              )}
              Entity consistency across the site
            </p>
            <p className="text-xs text-white/60">
              {summary.entityConsistency.pagesWithOrganization} pages with Organization schema ·{' '}
              {summary.entityConsistency.pagesWithSameAs} with sameAs · brand names seen:{' '}
              {summary.entityConsistency.brandNames.join(', ') || 'none detected'}
            </p>
            {summary.entityConsistency.issues.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-white/65">
                {summary.entityConsistency.issues.map((iss, i) => (
                  <li key={i}>• {iss}</li>
                ))}
              </ul>
            )}
          </div>

          {/* External brand mentions */}
          {summary.externalMentions && (
            <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
              <p className="mb-2 text-sm font-semibold text-white/90">
                External brand mentions, {summary.externalMentions.brandName}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {summary.externalMentions.platforms.map((pl) => (
                  <div
                    key={pl.platform}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm"
                  >
                    <span className="text-white/75">{pl.platform}</span>
                    <span className={pl.found ? 'text-emerald-400' : 'text-white/40'}>
                      {pl.found ? `${pl.count} found` : pl.note || 'none found'}
                      {pl.topUrl && (
                        <a
                          href={pl.topUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-2 underline decoration-white/20 hover:text-white"
                        >
                          view
                        </a>
                      )}
                    </span>
                  </div>
                ))}
              </div>
              <ul className="mt-3 space-y-1 text-xs text-white/65">
                {summary.externalMentions.recommendations.map((rec, i) => (
                  <li key={i}>• {rec}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Export */}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                const blob = new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `domain-audit-${summary.rootHost}.json`;
                a.click();
                URL.revokeObjectURL(a.href);
              }}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/75 transition hover:border-orange-400/40 hover:text-white"
            >
              Export JSON
            </button>
            <button
              onClick={async () => {
                try {
                  const r = await apiFetch(
                    `/api/domain-audit/${encodeURIComponent(run.id)}/report.html`
                  );
                  const html = await r.text();
                  const blob = new Blob([html], { type: 'text/html' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = `domain-audit-${summary.rootHost}.html`;
                  a.click();
                  URL.revokeObjectURL(a.href);
                } catch {
                  /* ignore */
                }
              }}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/75 transition hover:border-orange-400/40 hover:text-white"
            >
              Export HTML report
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
