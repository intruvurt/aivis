import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  ChevronDown,
  ChevronUp,
  Link2,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  SearchX,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  getEntityConsole,
  type EntityConsoleData,
  type EntityConsoleAnswer,
} from '../api/citations.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';

const ENGINE_LABELS: Record<string, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Google AI',
};

const OUTCOME_LABELS: Record<EntityConsoleAnswer['outcome'], string> = {
  linked: 'Linked to you',
  mentioned: 'Mentioned',
  not_mentioned: 'Not mentioned',
  not_checked: 'Not checked',
};

const OUTCOME_STYLES: Record<EntityConsoleAnswer['outcome'], string> = {
  linked: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  mentioned: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  not_mentioned: 'bg-red-500/15 text-red-300 border-red-500/30',
  not_checked: 'bg-white/5 text-white/50 border-white/10',
};

const POLL_MS = 15000;

function engineLabel(engine: string) {
  return ENGINE_LABELS[engine] || engine;
}

function formatPct(value: number | null) {
  return value === null ? '--' : `${Math.round(value)}%`;
}

function formatDate(value: string | null) {
  if (!value) return '--';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function siteLabel(url: string) {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return url;
  }
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl border border-white/10 bg-white/[0.03] p-5 ${className}`}>
      {children}
    </section>
  );
}

function CardTitle({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <h2 className="flex items-center gap-2 font-semibold mb-4">
      <Icon className="w-5 h-5 text-cyan-400" />
      {children}
    </h2>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
      <div className="text-xs text-white/50">{label}</div>
      <div className="text-3xl font-bold mt-1">{value}</div>
      <div className="text-xs text-white/40 mt-2">{hint}</div>
    </div>
  );
}

function AnswerRow({ answer }: { answer: EntityConsoleAnswer }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full grid grid-cols-12 gap-2 px-4 py-3 text-sm text-left border-b border-white/5 hover:bg-white/[0.03] transition"
        aria-expanded={open}
      >
        <span className="col-span-5 text-white/80 truncate" title={answer.query}>
          {answer.query}
        </span>
        <span className="col-span-2 text-cyan-300">{engineLabel(answer.engine)}</span>
        <span className="col-span-3">
          <span
            className={`px-2 py-1 rounded-lg border text-xs whitespace-nowrap ${OUTCOME_STYLES[answer.outcome]}`}
          >
            {OUTCOME_LABELS[answer.outcome]}
          </span>
        </span>
        <span className="col-span-1 text-white/70">
          {answer.position ? `#${answer.position}` : '--'}
        </span>
        <span className="col-span-1 flex justify-end text-white/40">
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>
      {open && (
        <div className="px-4 py-3 text-sm bg-black/30 border-b border-white/5 space-y-2">
          <div className="text-white/50 text-xs">
            What {engineLabel(answer.engine)} said{answer.model ? ` (${answer.model})` : ''},{' '}
            {formatDate(answer.checkedAt)}
          </div>
          <p className="text-white/80 whitespace-pre-wrap">
            {answer.excerpt || 'No answer text was saved for this check.'}
          </p>
          {answer.competitors.length > 0 && (
            <div className="text-xs text-white/50">Also named: {answer.competitors.join(', ')}</div>
          )}
        </div>
      )}
    </>
  );
}

function TrendBars({ points }: { points: EntityConsoleData['trend'] }) {
  if (points.length < 2) {
    return (
      <p className="text-sm text-white/50">Run at least two tests on this site to see a trend.</p>
    );
  }
  return (
    <div>
      <p className="text-xs text-white/40 mb-3">
        Share of answers that named you in each finished test, oldest to newest. Latest:{' '}
        {Math.round(points[points.length - 1].mentionRate)}%.
      </p>
      <div
        className="h-32 flex items-end gap-1"
        role="img"
        aria-label="How often you were mentioned in each test, oldest to newest"
      >
        {points.map((p) => (
          <div
            key={p.testId}
            className="flex-1 rounded-t-md bg-cyan-400/70 min-h-[2px]"
            style={{ height: `${Math.max(2, Math.min(100, p.mentionRate))}%` }}
            title={`${formatDate(p.at)}: mentioned in ${Math.round(p.mentionRate)}% of answers`}
          />
        ))}
      </div>
      <div className="flex justify-between text-xs text-white/40 mt-2">
        <span>{formatDate(points[0].at)}</span>
        <span>{formatDate(points[points.length - 1].at)}</span>
      </div>
    </div>
  );
}

export default function AiVISTerminalPage() {
  const [data, setData] = useState<EntityConsoleData | null>(null);
  const [selectedUrl, setSelectedUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status?: number; message: string } | null>(null);
  const workspace = useWorkspaceStore((s) => s.activeWorkspace());
  const workspaceCount = useWorkspaceStore((s) => s.workspaces.length);
  const workspaceId = workspace?.workspaceId ?? null;

  const load = useCallback(async (url: string, quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await getEntityConsole(url || undefined);
      setData(res.console);
      setError(null);
      if (res.console.selectedUrl && res.console.selectedUrl !== url)
        setSelectedUrl(res.console.selectedUrl);
    } catch (err: any) {
      setError({ status: err?.status, message: err?.message || 'Could not load your results.' });
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  // Reload when the site or the active workspace (client/agency switch) changes.
  useEffect(() => {
    void load(selectedUrl);
  }, [load, selectedUrl, workspaceId]);

  // While a test is running, refresh quietly until it finishes.
  useEffect(() => {
    if (!data?.running) return;
    const id = window.setInterval(() => void load(selectedUrl, true), POLL_MS);
    return () => window.clearInterval(id);
  }, [data?.running, load, selectedUrl]);

  const totals = data?.totals;
  const hasEvidence = Boolean(totals && totals.answersChecked > 0);
  const citationsLink = selectedUrl
    ? `/app/citations?url=${encodeURIComponent(selectedUrl)}`
    : '/app/citations';

  const header = (
    <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 mb-5">
      <div>
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <Brain className="w-7 h-7 text-cyan-400" />
          Entity Console
        </h1>
        <p className="text-white/60 mt-1 max-w-2xl">
          What ChatGPT, Perplexity, Claude and Google AI say when people ask about your space, based
          on the citation tests you have run.
        </p>
        {workspace && workspaceCount > 1 && (
          <p className="text-xs text-white/40 mt-1">
            Showing results for {workspace.workspaceName}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {data && data.sites.length > 0 && (
          <label className="text-sm text-white/60 flex items-center gap-2">
            Site
            <select
              value={selectedUrl}
              onChange={(e) => setSelectedUrl(e.target.value)}
              className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-white max-w-[18rem]"
            >
              {data.sites.map((s) => (
                <option key={s.url} value={s.url}>
                  {siteLabel(s.url)} ({s.tests} {s.tests === 1 ? 'test' : 'tests'})
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => void load(selectedUrl)}
          className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm flex items-center gap-2 hover:bg-white/5"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
        <Link
          to={citationsLink}
          className="rounded-xl bg-cyan-500 text-black font-semibold px-4 py-2 text-sm flex items-center gap-2 hover:bg-cyan-400"
        >
          Run a new test <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (loading && !data) {
    body = (
      <Card className="flex items-center gap-3 text-white/60">
        <Loader2 className="w-5 h-5 animate-spin" /> Loading your results...
      </Card>
    );
  } else if (error && !data) {
    body =
      error.status === 403 ? (
        <Card>
          <h2 className="font-semibold mb-2">This view is part of the Signal plan</h2>
          <p className="text-white/60 mb-4">
            Upgrade to see how each AI engine treats your site across all your tests.
          </p>
          <Link to="/pricing" className="text-cyan-300 underline">
            See plans
          </Link>
        </Card>
      ) : (
        <Card>
          <h2 className="font-semibold mb-2">We could not load your results</h2>
          <p className="text-white/60 mb-4">{error.message}</p>
          <button
            type="button"
            onClick={() => void load(selectedUrl)}
            className="text-cyan-300 underline"
          >
            Try again
          </button>
        </Card>
      );
  } else if (!data || data.sites.length === 0) {
    body = (
      <Card>
        <h2 className="font-semibold mb-2">No citation tests yet</h2>
        <p className="text-white/60 mb-4 max-w-xl">
          Run a citation test on your site. We ask each AI engine real questions from your market
          and record whether it names you, links to you, or names someone else. Your results show up
          here.
        </p>
        <Link
          to="/app/citations"
          className="inline-flex items-center gap-2 text-cyan-300 underline"
        >
          Run your first test <ArrowRight className="w-4 h-4" />
        </Link>
      </Card>
    );
  } else {
    body = (
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 xl:col-span-8 space-y-4">
          {data.running && (
            <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3 text-sm flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />A test is running on this
              site. This page updates by itself when it finishes.
            </div>
          )}

          {!hasEvidence ? (
            <Card>
              <h2 className="font-semibold mb-2">No finished results for this site yet</h2>
              <p className="text-white/60">
                {data.running
                  ? 'Your test is still running.'
                  : 'The tests on this site did not finish. Run a new test to collect answers.'}
              </p>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Stat
                  label="Mentioned in answers"
                  value={formatPct(totals!.mentionRate)}
                  hint={`${totals!.mentioned} of ${totals!.answersChecked} answers named you`}
                />
                <Stat
                  label="Linked to your site"
                  value={formatPct(totals!.linkRate)}
                  hint={`${totals!.linked} answers linked to your domain`}
                />
                <Stat
                  label="Average position"
                  value={totals!.avgPosition === null ? '--' : `#${totals!.avgPosition}`}
                  hint="Where you appear when you are named"
                />
                <Stat
                  label="Share of voice"
                  value={formatPct(totals!.shareOfVoice)}
                  hint="Your mentions vs. every brand named"
                />
              </div>

              <Card>
                <CardTitle icon={TrendingUp}>By AI engine</CardTitle>
                <div className="space-y-3">
                  {data.engines.map((e) => (
                    <div key={e.engine}>
                      <div className="flex justify-between text-sm">
                        <span>{engineLabel(e.engine)}</span>
                        <span className="text-white/60">
                          named you in {e.mentioned} of {e.checked} ({formatPct(e.mentionRate)})
                          {e.linked > 0 ? `, linked ${e.linked}` : ''}
                        </span>
                      </div>
                      <div className="mt-2 h-2 rounded-full bg-white/5 overflow-hidden">
                        <div
                          className="h-full bg-cyan-400 rounded-full"
                          style={{ width: `${e.mentionRate ?? 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="p-0 overflow-hidden">
                <div className="p-5 pb-3">
                  <CardTitle icon={MessageSquareQuote}>Latest answers</CardTitle>
                  <p className="text-xs text-white/40 -mt-2">
                    Click a row to read what the engine said.
                  </p>
                </div>
                <div className="grid grid-cols-12 gap-2 px-4 py-2 text-xs text-white/40 border-y border-white/10">
                  <span className="col-span-5">Question</span>
                  <span className="col-span-2">Engine</span>
                  <span className="col-span-3">Result</span>
                  <span className="col-span-2">Position</span>
                </div>
                {data.answers.map((a, i) => (
                  <AnswerRow key={`${a.testId}-${a.engine}-${i}`} answer={a} />
                ))}
              </Card>

              <p className="text-xs text-white/40">
                Based on your last {totals!.testsIncluded} finished{' '}
                {totals!.testsIncluded === 1 ? 'test' : 'tests'} on this site, last checked{' '}
                {formatDate(totals!.lastCheckedAt)}.
                {totals!.answersNotChecked > 0 &&
                  ` ${totals!.answersNotChecked} answers could not be checked because an engine was unavailable, so they are left out of the numbers.`}
              </p>
            </>
          )}
        </div>

        <div className="col-span-12 xl:col-span-4 space-y-4">
          {data.alerts.length > 0 && (
            <Card className="border-red-500/20 bg-red-500/5">
              <CardTitle icon={AlertTriangle}>Mentions dropped</CardTitle>
              <ul className="space-y-2 text-sm">
                {data.alerts.map((a) => (
                  <li
                    key={a.id}
                    className="rounded-xl border border-red-500/10 bg-black/30 p-3 text-white/80"
                  >
                    Fell from {Math.round(a.previousRate)}% to {Math.round(a.currentRate)}% on{' '}
                    {formatDate(a.createdAt)}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {hasEvidence && (
            <Card>
              <CardTitle icon={SearchX}>Questions where you are missing</CardTitle>
              {data.missedQueries.length === 0 ? (
                <p className="text-sm text-white/60">
                  Every question tested named you at least once.
                </p>
              ) : (
                <>
                  <ul className="space-y-2 text-sm">
                    {data.missedQueries.map((q) => (
                      <li
                        key={q.query}
                        className="rounded-xl border border-white/5 bg-black/30 p-3"
                      >
                        <div className="text-white/80">{q.query}</div>
                        <div className="text-xs text-white/40 mt-1">
                          Not named by any of {q.enginesChecked}{' '}
                          {q.enginesChecked === 1 ? 'engine' : 'engines'} asked
                        </div>
                      </li>
                    ))}
                  </ul>
                  <Link
                    to="/app/score-fix"
                    className="mt-4 inline-flex items-center gap-2 text-sm text-cyan-300 underline"
                  >
                    Get fixes for these pages <ArrowRight className="w-4 h-4" />
                  </Link>
                </>
              )}
            </Card>
          )}

          {hasEvidence && (
            <Card>
              <CardTitle icon={Users}>Who gets named instead</CardTitle>
              {data.competitors.length === 0 ? (
                <p className="text-sm text-white/60">
                  No other brands were named in these answers.
                </p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {data.competitors.map((c) => (
                    <li
                      key={c.name}
                      className="flex justify-between rounded-xl border border-white/5 bg-black/30 px-3 py-2"
                    >
                      <span className="truncate">{c.name}</span>
                      <span className="text-white/60">{c.mentions}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <Card>
            <CardTitle icon={TrendingUp}>Mentions over time</CardTitle>
            <TrendBars points={data.trend} />
          </Card>

          <Card>
            <CardTitle icon={Link2}>Your recent tests</CardTitle>
            <ul className="space-y-2 text-sm">
              {data.tests.map((t) => (
                <li
                  key={t.id}
                  className="flex justify-between items-center rounded-xl border border-white/5 bg-black/30 px-3 py-2"
                >
                  <span className="text-white/70">{formatDate(t.createdAt)}</span>
                  <span className="text-white/60">
                    {t.status === 'completed'
                      ? t.mentionRate === null
                        ? 'Finished'
                        : `Named in ${Math.round(t.mentionRate)}%`
                      : t.status === 'failed'
                        ? 'Did not finish'
                        : 'Running'}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#06070A] text-white p-5">
      {header}
      {error && data && (
        <div className="mb-4 rounded-2xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-white/80">
          Could not refresh just now. Showing the last results we loaded.
        </div>
      )}
      {body}
    </div>
  );
}
