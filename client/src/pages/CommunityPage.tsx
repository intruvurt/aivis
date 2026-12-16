import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  agentCrewApi,
  listRecentAudits,
  type CrewAccess,
  type CrewCitationResult,
  type CrewCredential,
  type CrewDraft,
  type CrewPlatform,
  type CrewThread,
  type CrewWorkflow,
} from '../services/agentCrewApi.js';

// ── Small shared pieces ──────────────────────────────────────────────────────

const box = 'rounded-xl border border-white/10 bg-white/[0.02] p-4';
const input =
  'w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white placeholder-white/35 focus:border-cyan-400/60 focus:outline-none';
const btn =
  'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const btnPrimary = `${btn} border-cyan-400/40 bg-cyan-400/10 text-cyan-100 hover:bg-cyan-400/20`;
const btnGhost = `${btn} border-white/15 text-white/80 hover:bg-white/5`;

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-rose-300">
      {message}
    </p>
  );
}

const STATUS_STYLE: Record<string, string> = {
  pending_review: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  approved: 'border-cyan-400/40 bg-cyan-400/10 text-cyan-200',
  published: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200',
  rejected: 'border-white/20 bg-white/5 text-white/60',
  failed: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
};
const STATUS_LABEL: Record<string, string> = {
  pending_review: 'Waiting for review',
  approved: 'Approved',
  published: 'Published',
  rejected: 'Rejected',
  failed: 'Failed compliance',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[status] || STATUS_STYLE.rejected}`}
    >
      {STATUS_LABEL[status] || status}
    </span>
  );
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
};

// ── Gate screens ─────────────────────────────────────────────────────────────

function ClosedBetaNotice({ access }: { access: CrewAccess | null }) {
  const tierBlocked = access && access.has_access && !access.tier_ok;
  return (
    <section className={`${box} mt-6`}>
      <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
        <Lock className="h-4 w-4" aria-hidden />
        {tierBlocked ? 'Signal plan required' : 'Closed beta'}
      </div>
      <p className="mt-2 text-sm text-white/75">
        {tierBlocked
          ? 'Agent Crew workflows are part of the Signal plan and above.'
          : 'Agent Crew is in closed beta. It finds Reddit threads where your topic is being discussed, writes an evidence-backed reply draft from your audit ledger, runs it through a compliance check, and only publishes after you approve it.'}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        {tierBlocked ? (
          <Link to="/pricing" className={btnPrimary}>
            See plans
          </Link>
        ) : (
          <Link to="/app/help?tab=new-ticket" className={btnPrimary}>
            Request beta access
          </Link>
        )}
        <Link to="/app/reports" className={btnGhost}>
          Open reports
        </Link>
      </div>
    </section>
  );
}

// ── Workflows column ─────────────────────────────────────────────────────────

function WorkflowList({
  workflows,
  selectedId,
  onSelect,
  onCreated,
}: {
  workflows: CrewWorkflow[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreated: (wf: CrewWorkflow) => void;
}) {
  const [name, setName] = useState('');
  const [topics, setTopics] = useState('');
  const [mode, setMode] = useState<CrewWorkflow['pipeline_mode']>('audit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await agentCrewApi.createWorkflow({
      name: name.trim(),
      pipelineMode: mode,
      topicalClusters: topics
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setBusy(false);
    if (!res.ok || !res.data) return setError(res.error);
    setName('');
    setTopics('');
    onCreated(res.data.workflow);
  };

  return (
    <aside className="space-y-4">
      <div className={box}>
        <h2 className="text-sm font-semibold text-cyan-200">Workflows</h2>
        {workflows.length === 0 ? (
          <p className="mt-2 text-sm text-white/60">
            No workflows yet. Create one below to start finding threads.
          </p>
        ) : (
          <ul className="mt-3 space-y-1" aria-label="Workflows">
            {workflows.map((wf) => (
              <li key={wf.id}>
                <button
                  type="button"
                  onClick={() => onSelect(wf.id)}
                  aria-pressed={wf.id === selectedId}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
                    wf.id === selectedId
                      ? 'bg-cyan-400/10 text-cyan-100'
                      : 'text-white/80 hover:bg-white/5'
                  }`}
                >
                  <span className="block font-medium">{wf.name}</span>
                  <span className="block text-xs text-white/50">
                    {wf.topical_clusters.length ? wf.topical_clusters.join(', ') : 'No topics'} ·{' '}
                    {wf.pipeline_mode}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form className={box} onSubmit={create} aria-label="Create workflow">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Plus className="h-4 w-4" aria-hidden /> New workflow
        </h3>
        <label className="mt-3 block text-xs text-white/60" htmlFor="crew-wf-name">
          Name
        </label>
        <input
          id="crew-wf-name"
          className={input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          minLength={2}
          maxLength={120}
          required
        />
        <label className="mt-3 block text-xs text-white/60" htmlFor="crew-wf-topics">
          Topics (comma separated)
        </label>
        <input
          id="crew-wf-topics"
          className={input}
          value={topics}
          onChange={(e) => setTopics(e.target.value)}
          placeholder="ai search visibility, llm citations"
        />
        <label className="mt-3 block text-xs text-white/60" htmlFor="crew-wf-mode">
          Mode
        </label>
        <select
          id="crew-wf-mode"
          className={input}
          value={mode}
          onChange={(e) => setMode(e.target.value as CrewWorkflow['pipeline_mode'])}
        >
          <option value="audit">Audit (evidence-first replies)</option>
          <option value="velocity">Velocity</option>
          <option value="growth">Growth</option>
        </select>
        <button
          type="submit"
          className={`${btnPrimary} mt-4`}
          disabled={busy || name.trim().length < 2}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Plus className="h-4 w-4" aria-hidden />
          )}
          Create
        </button>
        <ErrorLine message={error} />
      </form>
    </aside>
  );
}

// ── Discover tab ─────────────────────────────────────────────────────────────

function DiscoverTab({
  workflow,
  onDraftCreated,
  redditAvailable = true,
}: {
  workflow: CrewWorkflow;
  onDraftCreated: () => void;
  /** False when the server can't search Reddit; the search would only fail. */
  redditAvailable?: boolean;
}) {
  const [threads, setThreads] = useState<CrewThread[] | null>(null);
  const [keywords, setKeywords] = useState(workflow.topical_clusters.join(', '));
  const [minComments, setMinComments] = useState(5);
  const [minAgeHours, setMinAgeHours] = useState(24);
  const [audits, setAudits] = useState<Awaited<ReturnType<typeof listRecentAudits>>>([]);
  const [auditId, setAuditId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await agentCrewApi.listThreads(workflow.id);
    if (!res.ok) setError(res.error);
    setThreads(res.data?.threads ?? []);
  }, [workflow.id]);

  useEffect(() => {
    setThreads(null);
    setKeywords(workflow.topical_clusters.join(', '));
    void load();
    void listRecentAudits().then(setAudits);
  }, [workflow.id, workflow.topical_clusters, load]);

  const discover = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('discover');
    setError(null);
    setNotice(null);
    const res = await agentCrewApi.runDiscovery({
      workflowId: workflow.id,
      keywords: keywords
        .split(',')
        .map((k) => k.trim())
        .filter((k) => k.length >= 2),
      minComments,
      minAgeHours,
    });
    setBusy(null);
    if (!res.ok) return setError(res.error);
    setNotice(
      res.data?.threads_discovered
        ? `Found ${res.data.threads_discovered} new thread${res.data.threads_discovered === 1 ? '' : 's'}.`
        : 'No new threads matched. Try broader keywords or a lower comment minimum.'
    );
    await load();
  };

  const draft = async (thread: CrewThread) => {
    setBusy(thread.id);
    setError(null);
    setNotice(null);
    const res = await agentCrewApi.generateDraft({
      workflowId: workflow.id,
      discoveryThreadId: thread.id,
      ...(auditId ? { scanId: auditId } : {}),
    });
    setBusy(null);
    if (res.status === 422) {
      setError('The compliance check rejected this draft. It is saved in Drafts with the reasons.');
      onDraftCreated();
      return load();
    }
    if (!res.ok) return setError(res.error);
    setNotice('Draft written and passed the compliance check. Review it in Drafts.');
    onDraftCreated();
    await load();
  };

  return (
    <div className="space-y-4">
      <form className={box} onSubmit={discover} aria-label="Find threads">
        <h3 className="text-sm font-semibold text-white">Find threads on Reddit</h3>
        <p className="mt-1 text-xs text-white/55">
          X discovery is not available yet, so only Reddit is searched.
        </p>
        {!redditAvailable && (
          <p className="mt-2 text-xs text-amber-200/90" role="status">
            Reddit search is not available yet. Threads you already found are listed below.
          </p>
        )}
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_120px_120px]">
          <div>
            <label className="block text-xs text-white/60" htmlFor="crew-keywords">
              Keywords (comma separated)
            </label>
            <input
              id="crew-keywords"
              className={input}
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-xs text-white/60" htmlFor="crew-min-comments">
              Min comments
            </label>
            <input
              id="crew-min-comments"
              type="number"
              min={0}
              max={10000}
              className={input}
              value={minComments}
              onChange={(e) => setMinComments(Number(e.target.value) || 0)}
            />
          </div>
          <div>
            <label className="block text-xs text-white/60" htmlFor="crew-min-age">
              Min age (hours)
            </label>
            <input
              id="crew-min-age"
              type="number"
              min={0}
              max={720}
              className={input}
              value={minAgeHours}
              onChange={(e) => setMinAgeHours(Number(e.target.value) || 0)}
            />
          </div>
        </div>
        <button
          type="submit"
          className={`${btnPrimary} mt-3`}
          disabled={busy !== null || !keywords.trim() || !redditAvailable}
        >
          {busy === 'discover' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Search className="h-4 w-4" aria-hidden />
          )}
          Search
        </button>
      </form>

      <div className={box}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 className="text-sm font-semibold text-white">Threads</h3>
          <div className="min-w-[240px]">
            <label className="block text-xs text-white/60" htmlFor="crew-audit">
              Evidence for drafts
            </label>
            <select
              id="crew-audit"
              className={input}
              value={auditId}
              onChange={(e) => setAuditId(e.target.value)}
            >
              <option value="">No audit (draft says what evidence is missing)</option>
              {audits.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.url} {a.score !== null ? `· ${a.score}` : ''}{' '}
                  {a.created_at ? `· ${new Date(a.created_at).toLocaleDateString()}` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
        <ErrorLine message={error} />
        {notice && (
          <p role="status" className="mt-2 text-sm text-emerald-300">
            {notice}
          </p>
        )}
        {threads === null ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-white/60">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading threads…
          </p>
        ) : threads.length === 0 ? (
          <p className="mt-3 text-sm text-white/60">No threads yet. Run a search above.</p>
        ) : (
          <ul className="mt-3 divide-y divide-white/5">
            {threads.map((t) => (
              <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <a
                    href={t.thread_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-medium text-white hover:text-cyan-200"
                  >
                    {t.thread_title || t.thread_url}
                    <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                  <p className="mt-0.5 text-xs text-white/50">
                    {t.platform} · {t.comment_count} comments · score {t.score}
                    {t.draft_count
                      ? ` · ${t.draft_count} draft${t.draft_count === 1 ? '' : 's'}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => void draft(t)}
                  disabled={busy !== null}
                  aria-label={`Write draft for ${t.thread_title || t.thread_url}`}
                >
                  {busy === t.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Bot className="h-4 w-4" aria-hidden />
                  )}
                  {busy === t.id ? 'Writing (up to ~90 s)…' : 'Write draft'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ── Drafts tab ───────────────────────────────────────────────────────────────

function CitationCheck({ draft, models }: { draft: CrewDraft; models: string[] }) {
  const [queries, setQueries] = useState('');
  const [picked, setPicked] = useState<string[]>(models.slice(0, 1));
  const [results, setResults] = useState<CrewCitationResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await agentCrewApi.checkCitations({
      workflowId: draft.workflow_id,
      postId: draft.id,
      modelProviders: picked,
      queries: queries
        .split('\n')
        .map((q) => q.trim())
        .filter((q) => q.length >= 2),
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setResults(res.data?.results ?? []);
  };

  return (
    <form
      onSubmit={run}
      className="mt-4 rounded-lg border border-white/10 p-3"
      aria-label="Check AI citations"
    >
      <h4 className="text-sm font-semibold text-white">Do AI answers cite this post?</h4>
      <p className="mt-1 text-xs text-white/55">
        Found means the answer contains this post's URL. Perplexity Sonar searches the live web; the
        other models answer from training data, so a new post rarely shows up there.
      </p>
      <label className="mt-3 block text-xs text-white/60" htmlFor={`crew-q-${draft.id}`}>
        Questions, one per line
      </label>
      <textarea
        id={`crew-q-${draft.id}`}
        rows={3}
        className={input}
        value={queries}
        onChange={(e) => setQueries(e.target.value)}
        required
      />
      <fieldset className="mt-2 flex flex-wrap gap-3">
        <legend className="sr-only">Models</legend>
        {models.map((m) => (
          <label key={m} className="flex items-center gap-1.5 text-xs text-white/75">
            <input
              type="checkbox"
              checked={picked.includes(m)}
              onChange={(e) =>
                setPicked((p) => (e.target.checked ? [...p, m] : p.filter((x) => x !== m)))
              }
            />
            {m}
          </label>
        ))}
      </fieldset>
      <button
        type="submit"
        className={`${btnGhost} mt-3`}
        disabled={busy || !picked.length || !queries.trim()}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Search className="h-4 w-4" aria-hidden />
        )}
        Check
      </button>
      <ErrorLine message={error} />
      {results && (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-white/50">
            <tr>
              <th className="py-1 pr-2 font-medium">Question</th>
              <th className="py-1 pr-2 font-medium">Model</th>
              <th className="py-1 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => (
              <tr key={`${r.query}-${r.model}-${i}`} className="border-t border-white/5 align-top">
                <td className="py-1.5 pr-2 text-white/80">{r.query}</td>
                <td className="py-1.5 pr-2 text-white/60">{r.model}</td>
                <td className="py-1.5" title={r.context}>
                  {r.match === 'error' ? (
                    <span className="text-rose-300">Model error</span>
                  ) : r.found ? (
                    <span className="text-emerald-300">
                      Cited ({r.match === 'url' ? 'exact URL' : 'URL path'})
                    </span>
                  ) : (
                    <span className="text-white/55">Not cited</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </form>
  );
}

function DraftCard({
  draft,
  connected,
  models,
  onChanged,
}: {
  draft: CrewDraft;
  connected: boolean;
  models: string[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(draft.status === 'pending_review');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const compliance = draft.compliance_result || {};

  const act = async (kind: 'approve' | 'reject' | 'publish') => {
    setBusy(kind);
    setError(null);
    const res =
      kind === 'approve'
        ? await agentCrewApi.approveDraft(draft.id, notes.trim() || undefined)
        : kind === 'reject'
          ? await agentCrewApi.rejectDraft(draft.id, notes.trim())
          : await agentCrewApi.publishDraft(draft.id);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    setNotes('');
    onChanged();
  };

  return (
    <li className={box}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="text-left text-sm font-medium text-white hover:text-cyan-200"
        >
          {draft.platform} draft · {fmtDate(draft.created_at)}
        </button>
        <StatusBadge status={draft.status} />
      </div>

      {open && (
        <div className="mt-3">
          <div className="grid gap-3 text-xs text-white/65 md:grid-cols-3">
            <div>
              <span className="block text-white/45">Compliance check</span>
              {compliance.passed ? (
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Passed
                  {typeof compliance.score === 'number' ? ` (${compliance.score}/100)` : ''}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-300">
                  <XCircle className="h-3.5 w-3.5" aria-hidden />{' '}
                  {compliance.verdict || 'Not passed'}
                </span>
              )}
            </div>
            <div>
              <span className="block text-white/45">Evidence IDs</span>
              {draft.brag_ids.length ? (
                <span className="break-all font-mono">
                  {draft.brag_ids.slice(0, 4).join(', ')}
                  {draft.brag_ids.length > 4 ? ` +${draft.brag_ids.length - 4}` : ''}
                </span>
              ) : (
                <span>None (no audit attached)</span>
              )}
            </div>
            <div>
              <span className="block text-white/45">Source audit</span>
              {draft.scan_id ? (
                <Link
                  className="font-mono text-cyan-300 hover:underline"
                  to="/app/reports"
                  title="Open report history"
                >
                  {draft.scan_id.slice(0, 8)}
                </Link>
              ) : (
                <span>None</span>
              )}
            </div>
          </div>

          {Array.isArray(compliance.issues) && compliance.issues.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-rose-200/90">
              {compliance.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}

          <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/30 p-3 text-sm text-white/85">
            {draft.content}
          </pre>

          {draft.auditor_notes && (
            <p className="mt-2 text-xs text-white/60">Review notes: {draft.auditor_notes}</p>
          )}

          {draft.status === 'pending_review' && (
            <div className="mt-3">
              <label className="block text-xs text-white/60" htmlFor={`crew-notes-${draft.id}`}>
                Review notes (required to reject)
              </label>
              <textarea
                id={`crew-notes-${draft.id}`}
                rows={2}
                maxLength={2000}
                className={input}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  onClick={() => void act('approve')}
                  disabled={busy !== null}
                >
                  {busy === 'approve' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                  )}{' '}
                  Approve
                </button>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => void act('reject')}
                  disabled={busy !== null || !notes.trim()}
                >
                  <XCircle className="h-4 w-4" aria-hidden /> Reject
                </button>
              </div>
            </div>
          )}

          {draft.status === 'approved' && (
            <div className="mt-3">
              <button
                type="button"
                className={btnPrimary}
                onClick={() => void act('publish')}
                disabled={busy !== null || !connected}
              >
                {busy === 'publish' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <ExternalLink className="h-4 w-4" aria-hidden />
                )}
                Publish to {draft.platform}
              </button>
              {!connected && (
                <p className="mt-1 text-xs text-amber-200">
                  Connect a {draft.platform} account in the Accounts tab first.
                </p>
              )}
            </div>
          )}

          {draft.published_url && (
            <>
              <a
                href={draft.published_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-sm text-emerald-300 hover:underline"
              >
                View published post <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
              <CitationCheck draft={draft} models={models} />
            </>
          )}
          <ErrorLine message={error} />
        </div>
      )}
    </li>
  );
}

function DraftsTab({
  workflow,
  drafts,
  credentials,
  models,
  onChanged,
}: {
  workflow: CrewWorkflow;
  drafts: CrewDraft[] | null;
  credentials: CrewCredential[];
  models: string[];
  onChanged: () => void;
}) {
  const mine = useMemo(
    () => (drafts ?? []).filter((d) => d.workflow_id === workflow.id),
    [drafts, workflow.id]
  );
  if (drafts === null) {
    return (
      <p className="flex items-center gap-2 text-sm text-white/60">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading drafts…
      </p>
    );
  }
  if (!mine.length)
    return (
      <p className="text-sm text-white/60">
        No drafts for this workflow yet. Write one from a thread in Discover.
      </p>
    );
  const connected = new Set(credentials.map((c) => c.platform));
  return (
    <ul className="space-y-3">
      {mine.map((d) => (
        <DraftCard
          key={`${d.id}-${d.status}`}
          draft={d}
          connected={connected.has(d.platform as CrewPlatform)}
          models={models}
          onChanged={onChanged}
        />
      ))}
    </ul>
  );
}

// ── Accounts tab ─────────────────────────────────────────────────────────────

const PLATFORMS: CrewPlatform[] = ['reddit', 'devto', 'medium', 'linkedin', 'twitter', 'bluesky'];

function AccountsTab({
  credentials,
  onChanged,
}: {
  credentials: CrewCredential[];
  onChanged: () => void;
}) {
  const [platform, setPlatform] = useState<CrewPlatform>('reddit');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await agentCrewApi.connectCredential(platform, token.trim());
    setBusy(false);
    setToken('');
    if (!res.ok) return setError(res.error);
    onChanged();
  };

  const revoke = async (p: CrewPlatform) => {
    setError(null);
    const res = await agentCrewApi.revokeCredential(p);
    if (!res.ok) return setError(res.error);
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className={box}>
        <h3 className="text-sm font-semibold text-white">Connected accounts</h3>
        {credentials.length === 0 ? (
          <p className="mt-2 text-sm text-white/60">
            None yet. Publishing needs an account for the draft's platform.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-white/5">
            {credentials.map((c) => (
              <li key={c.platform} className="flex items-center justify-between py-2 text-sm">
                <span className="text-white">
                  {c.platform}{' '}
                  <span className="text-xs text-white/50">connected {fmtDate(c.connected_at)}</span>
                </span>
                <button type="button" className={btnGhost} onClick={() => void revoke(c.platform)}>
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <form className={box} onSubmit={connect} aria-label="Connect account">
        <h3 className="text-sm font-semibold text-white">Connect an account</h3>
        <p className="mt-1 text-xs text-white/55">
          Tokens are encrypted at rest and never shown again.
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-[160px_1fr]">
          <select
            aria-label="Platform"
            className={input}
            value={platform}
            onChange={(e) => setPlatform(e.target.value as CrewPlatform)}
          >
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <input
            aria-label="Access token"
            type="password"
            autoComplete="off"
            className={input}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Access token or API key"
            required
          />
        </div>
        <button type="submit" className={`${btnPrimary} mt-3`} disabled={busy || !token.trim()}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Connect
        </button>
        <ErrorLine message={error} />
      </form>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

type Tab = 'discover' | 'drafts' | 'accounts';

export default function CommunityPage() {
  usePageMeta({
    title: 'Community | AiVIS Cite Ledger',
    description:
      'Find Reddit discussions, draft evidence-backed replies, approve, publish, and check AI citations.',
    path: '/app/community',
  });

  const [access, setAccess] = useState<CrewAccess | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [workflows, setWorkflows] = useState<CrewWorkflow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<CrewDraft[] | null>(null);
  const [credentials, setCredentials] = useState<CrewCredential[]>([]);
  const [tab, setTab] = useState<Tab>('discover');

  const canUse = !!access?.has_access && !!access?.tier_ok;

  useEffect(() => {
    void agentCrewApi.access().then((res) => {
      if (!res.ok) setAccessError(res.error);
      setAccess(res.data);
    });
  }, []);

  const loadDrafts = useCallback(async () => {
    const res = await agentCrewApi.listDrafts();
    setDrafts(res.data?.drafts ?? []);
  }, []);
  const loadCredentials = useCallback(async () => {
    const res = await agentCrewApi.listCredentials();
    setCredentials(res.data?.credentials ?? []);
  }, []);

  useEffect(() => {
    if (!canUse) return;
    void agentCrewApi.listWorkflows().then((res) => {
      const list = res.data?.workflows ?? [];
      setWorkflows(list);
      setSelectedId((cur) => cur ?? list[0]?.id ?? null);
    });
    void loadDrafts();
    void loadCredentials();
  }, [canUse, loadDrafts, loadCredentials]);

  const selected = workflows?.find((w) => w.id === selectedId) ?? null;
  const pendingCount = (drafts ?? []).filter(
    (d) => d.workflow_id === selectedId && d.status === 'pending_review'
  ).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 text-white">
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <div className="flex flex-wrap items-center gap-3">
          <Bot className="h-6 w-6 text-cyan-300" aria-hidden />
          <h1 className="text-2xl font-semibold">Community</h1>
          {access?.feature_status !== 'enabled' && (
            <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
              Closed Beta
            </span>
          )}
        </div>
        <p className="mt-2 text-sm text-white/70">
          Find Reddit threads on your topics, write a reply grounded in your audit evidence, pass it
          through a compliance check, approve it, publish it, then check whether AI answers cite it.
        </p>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-white/55">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" aria-hidden /> Nothing is posted
          without your approval. Drafts that fail the compliance check cannot be approved.
        </p>
      </section>

      {access === null && !accessError ? (
        <p className="mt-6 flex items-center gap-2 text-sm text-white/60">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking access…
        </p>
      ) : accessError && !access ? (
        <div className={`${box} mt-6`}>
          <ErrorLine message={accessError} />
        </div>
      ) : !canUse ? (
        <ClosedBetaNotice access={access} />
      ) : workflows === null ? (
        <p className="mt-6 flex items-center gap-2 text-sm text-white/60">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading workflows…
        </p>
      ) : (
        <div className="mt-6 grid gap-6 md:grid-cols-[280px_1fr]">
          <WorkflowList
            workflows={workflows}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onCreated={(wf) => {
              setWorkflows((list) => [wf, ...(list ?? [])]);
              setSelectedId(wf.id);
              setTab('discover');
            }}
          />
          <main>
            {!selected ? (
              <div className={box}>
                <p className="text-sm text-white/60">Create a workflow to get started.</p>
              </div>
            ) : (
              <>
                <div role="tablist" aria-label="Workflow sections" className="mb-4 flex gap-2">
                  {(['discover', 'drafts', 'accounts'] as Tab[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={tab === t}
                      onClick={() => setTab(t)}
                      className={`rounded-lg px-3 py-1.5 text-sm ${tab === t ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white'}`}
                    >
                      {t === 'discover'
                        ? 'Discover'
                        : t === 'drafts'
                          ? `Drafts${pendingCount ? ` (${pendingCount} to review)` : ''}`
                          : 'Accounts'}
                    </button>
                  ))}
                </div>
                <div role="tabpanel">
                  {tab === 'discover' && (
                    <DiscoverTab
                      workflow={selected}
                      onDraftCreated={() => void loadDrafts()}
                      redditAvailable={access?.discovery_providers?.reddit !== false}
                    />
                  )}
                  {tab === 'drafts' && (
                    <DraftsTab
                      workflow={selected}
                      drafts={drafts}
                      credentials={credentials}
                      models={access?.citation_models ?? []}
                      onChanged={() => void loadDrafts()}
                    />
                  )}
                  {tab === 'accounts' && (
                    <AccountsTab
                      credentials={credentials}
                      onChanged={() => void loadCredentials()}
                    />
                  )}
                </div>
              </>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
