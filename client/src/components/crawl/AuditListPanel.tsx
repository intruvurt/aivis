import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Loader2, Upload } from 'lucide-react';
import {
  cancelAuditList,
  estimateAuditList,
  getAuditList,
  listAuditLists,
  startAuditList,
} from '../../api.js';
import type {
  AuditListDetail,
  AuditListEstimate,
  AuditListItemStatus,
  AuditListSummary,
} from '../../api.js';

const POLL_MS = 5_000;

const ITEM_LABELS: Record<AuditListItemStatus, string> = {
  waiting: 'Waiting',
  auditing: 'Auditing now',
  completed: 'Done',
  failed: 'Failed',
  not_run: 'Not run',
};

const LIST_LABELS: Record<AuditListSummary['status'], string> = {
  running: 'Running',
  completed: 'Finished',
  cancelled: 'Stopped by you',
  stopped: 'Stopped',
};

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Plain-language breakdown of what the list will use from the plan. */
export function describeCost(e: AuditListEstimate): string {
  const { cost } = e;
  const parts: string[] = [];
  if (cost.fromMonthly > 0)
    parts.push(`${plural(cost.fromMonthly, 'audit')} from this month's plan`);
  if (cost.fromPackCredits > 0) parts.push(plural(cost.fromPackCredits, 'pack credit'));
  return `Uses ${plural(cost.count, 'audit')}, 1 per page${parts.length ? `: ${parts.join(' and ')}` : ''}.`;
}

/**
 * Step 2 of the AI Site Crawl: a full audit for every URL on a list, run one
 * after another. The crawl never spends audits; this does, so the cost is
 * shown and confirmed before anything starts.
 */
export default function AuditListPanel({ crawledUrls }: { crawledUrls?: string[] }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [estimate, setEstimate] = useState<AuditListEstimate | null>(null);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lists, setLists] = useState<AuditListSummary[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AuditListDetail | null>(null);
  const [stopping, setStopping] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshLists = useCallback(async () => {
    try {
      const r = await listAuditLists(10);
      setLists(r.data || []);
      return r.data || [];
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    void refreshLists().then((rows) => {
      const running = rows.find((l) => l.status === 'running');
      if (running) setOpenId(running.id);
    });
  }, [refreshLists]);

  useEffect(() => {
    if (!openId) {
      setDetail(null);
      return;
    }
    let alive = true;
    const tick = async () => {
      try {
        const r = await getAuditList(openId);
        if (!alive) return;
        setDetail(r.data);
        if (r.data.status === 'running') {
          pollRef.current = setTimeout(tick, POLL_MS);
        } else {
          void refreshLists();
        }
      } catch (err: any) {
        if (alive) setError(err?.message || 'Could not load this list.');
      }
    };
    void tick();
    return () => {
      alive = false;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [openId, refreshLists]);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_000_000) {
      setError('That file is too large. Use a CSV or text file with one URL per line.');
      return;
    }
    setText(await file.text());
    setEstimate(null);
  };

  const check = async (input = text) => {
    setError(null);
    setChecking(true);
    try {
      const r = await estimateAuditList(input);
      setEstimate(r);
      if (!r.urls.length) setError('No web addresses found. Put one URL on each line.');
    } catch (err: any) {
      setError(err?.message || 'Could not check this list.');
    } finally {
      setChecking(false);
    }
  };

  const trimToCovered = () => {
    if (!estimate) return;
    const covered = estimate.cost.fromMonthly + estimate.cost.fromPackCredits;
    const urls = estimate.urls.slice(0, covered);
    setText(urls.join('\n'));
    void check(urls.join('\n'));
  };

  const start = async () => {
    if (!estimate || !estimate.urls.length) return;
    setError(null);
    setStarting(true);
    try {
      const r = await startAuditList(estimate.urls, estimate.urls.length, name.trim() || undefined);
      setEstimate(null);
      setText('');
      setName('');
      setOpenId(r.data.id);
      void refreshLists();
    } catch (err: any) {
      setError(err?.message || 'Could not start this list.');
    } finally {
      setStarting(false);
    }
  };

  const stop = async () => {
    if (!detail) return;
    setStopping(true);
    try {
      await cancelAuditList(detail.id);
      const r = await getAuditList(detail.id);
      setDetail(r.data);
      void refreshLists();
    } catch (err: any) {
      setError(err?.message || 'Could not stop this list.');
    } finally {
      setStopping(false);
    }
  };

  const covered = estimate ? estimate.cost.fromMonthly + estimate.cost.fromPackCredits : 0;
  const running = lists.some((l) => l.status === 'running');

  return (
    <section
      aria-labelledby="audit-list-title"
      className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-4"
    >
      <div>
        <h2
          id="audit-list-title"
          className="text-sm font-semibold text-white flex items-center gap-2"
        >
          <ClipboardList className="h-4 w-4 text-cyan-400" />
          Audit a list of URLs
        </h2>
        <p className="text-xs text-white/50 mt-1 max-w-2xl">
          Paste or upload up to 500 page addresses, from any of your clients&apos; sites. Each one
          gets a full audit, one after another, so you don&apos;t have to run them one by one. You
          see the cost before anything starts.
        </p>
      </div>

      {detail ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium text-white">{detail.name || 'URL list'}</span>
            <span className="text-white/60">{LIST_LABELS[detail.status]}</span>
            <span className="text-white/60">
              {(detail.counts.completed ?? 0) +
                (detail.counts.failed ?? 0) +
                (detail.counts.not_run ?? 0)}{' '}
              of {detail.total} pages done
            </span>
            {detail.status === 'running' && (
              <button
                type="button"
                onClick={stop}
                disabled={stopping}
                className="ml-auto rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 hover:bg-white/[0.05] disabled:opacity-50"
              >
                {stopping ? 'Stopping…' : 'Stop after this page'}
              </button>
            )}
            {detail.status !== 'running' && (
              <button
                type="button"
                onClick={() => setOpenId(null)}
                className="ml-auto rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 hover:bg-white/[0.05]"
              >
                Audit another list
              </button>
            )}
          </div>
          {detail.stop_reason && detail.status !== 'completed' && (
            <p className="text-xs text-amber-300">{detail.stop_reason}</p>
          )}
          <ul className="max-h-96 overflow-y-auto divide-y divide-white/[0.04] text-xs">
            {detail.items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2">
                <span className="w-8 shrink-0 text-white/30">{item.position}</span>
                <span className="flex-1 truncate text-white/70" title={item.url}>
                  {item.url}
                </span>
                <span
                  className={`shrink-0 w-24 ${
                    item.status === 'failed'
                      ? 'text-red-300'
                      : item.status === 'auditing'
                        ? 'text-cyan-300'
                        : 'text-white/50'
                  }`}
                  title={item.error ?? undefined}
                >
                  {item.status === 'auditing' && (
                    <Loader2 className="inline h-3 w-3 mr-1 animate-spin" aria-hidden="true" />
                  )}
                  {ITEM_LABELS[item.status]}
                </span>
                <span className="shrink-0 w-24 text-right">
                  {item.status === 'completed' && item.audit_id ? (
                    <Link
                      to={`/app/audits/${item.audit_id}`}
                      className="text-cyan-300 hover:underline"
                    >
                      {item.score !== null ? `Score ${item.score}` : 'Open audit'}
                    </Link>
                  ) : item.error ? (
                    <span className="text-white/40 truncate block" title={item.error}>
                      {item.error}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="space-y-3">
          <label htmlFor="audit-list-urls" className="block text-xs text-white/50">
            Page addresses, one per line
          </label>
          <textarea
            id="audit-list-urls"
            rows={6}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setEstimate(null);
            }}
            placeholder={'https://client-one.com/pricing\nhttps://client-two.com/about'}
            className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm font-mono"
          />
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 cursor-pointer rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 hover:bg-white/[0.05]">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload a CSV or text file
              <input
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={onFile}
                className="sr-only"
              />
            </label>
            {crawledUrls && crawledUrls.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setText(crawledUrls.join('\n'));
                  setEstimate(null);
                }}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 hover:bg-white/[0.05]"
              >
                Use the {plural(crawledUrls.length, 'page')} from this crawl
              </button>
            )}
            <input
              aria-label="List name (optional)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="List name (optional)"
              maxLength={120}
              className="rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => check()}
              disabled={checking || !text.trim()}
              className="ml-auto rounded-lg bg-white/[0.08] px-4 py-1.5 text-sm text-white hover:bg-white/[0.12] disabled:opacity-50"
            >
              {checking ? 'Checking…' : 'Check cost'}
            </button>
          </div>

          {estimate && estimate.urls.length > 0 && (
            <div className="rounded-lg border border-white/[0.08] bg-black/20 p-4 space-y-2 text-sm">
              <p className="text-white">{plural(estimate.urls.length, 'page')} ready to audit.</p>
              {(estimate.duplicates > 0 ||
                estimate.invalid.length > 0 ||
                estimate.over_limit > 0) && (
                <p className="text-xs text-white/50">
                  {[
                    estimate.duplicates > 0 &&
                      `${plural(estimate.duplicates, 'duplicate')} removed`,
                    estimate.invalid.length > 0 &&
                      `${plural(estimate.invalid.length, 'line')} skipped because ${estimate.invalid.length === 1 ? "it isn't" : "they aren't"} a web address`,
                    estimate.over_limit > 0 &&
                      `${plural(estimate.over_limit, 'page')} over the ${estimate.max_urls}-page limit left out`,
                  ]
                    .filter(Boolean)
                    .join('. ')}
                  .
                </p>
              )}
              <p className="text-white/80">{describeCost(estimate)}</p>
              {estimate.cost.notCovered > 0 ? (
                <div className="space-y-2">
                  <p className="text-amber-300">
                    You have audits for {covered} of these {estimate.urls.length} pages.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {covered > 0 && (
                      <button
                        type="button"
                        onClick={trimToCovered}
                        className="rounded-lg bg-cyan-500/20 px-3 py-1.5 text-xs text-cyan-200 hover:bg-cyan-500/30"
                      >
                        Audit the first {covered} only
                      </button>
                    )}
                    <Link
                      to="/pricing"
                      className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 hover:bg-white/[0.05]"
                    >
                      Add pack credits
                    </Link>
                  </div>
                </div>
              ) : running || estimate.running_lists > 0 ? (
                <p className="text-amber-300">
                  A list is already being audited in this workspace. Start this one when it
                  finishes.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={start}
                  disabled={starting}
                  className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-black hover:bg-cyan-400 disabled:opacity-50"
                >
                  {starting
                    ? 'Starting…'
                    : `Use ${plural(estimate.urls.length, 'audit')} and start`}
                </button>
              )}
              <p className="text-[11px] text-white/40">
                You can stop the list at any time. Pages that haven&apos;t started yet aren&apos;t
                charged.
              </p>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}

      {lists.length > 0 && (
        <div className="pt-2 border-t border-white/[0.06]">
          <p className="text-xs text-white/40 mb-2">Recent lists</p>
          <div className="space-y-1">
            {lists.map((l) => (
              <button
                type="button"
                key={l.id}
                onClick={() => setOpenId(l.id)}
                className="w-full flex items-center gap-3 text-left text-xs text-white/60 py-2 px-2 rounded hover:bg-white/[0.03]"
              >
                <span className="w-36 shrink-0">{new Date(l.created_at).toLocaleString()}</span>
                <span className="truncate flex-1">{l.name || 'URL list'}</span>
                <span className="shrink-0">{LIST_LABELS[l.status]}</span>
                <span className="shrink-0 w-24 text-right">
                  {l.completed_count ?? 0}/{l.total} audited
                </span>
                <span className="shrink-0 w-10 text-right font-semibold">{l.avg_score ?? '—'}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
