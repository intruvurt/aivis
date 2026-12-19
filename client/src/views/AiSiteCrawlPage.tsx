import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { TIER_LIMITS } from '@aivis/shared-types';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { useAuthStore } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import FeatureInstruction from '../components/FeatureInstruction.js';
import { NistRmfProfileCard } from '../components/NistRmfProfileCard.js';
import UpgradeWall from '../components/UpgradeWall.js';
import Spinner from '../components/Spinner.js';
import NavigationGraph from '../components/crawl/NavigationGraph.js';
import AuditCostDialog from '../components/crawl/AuditCostDialog.js';
import AuditListPanel from '../components/crawl/AuditListPanel.js';
import {
  cancelSiteCrawlJob,
  getSiteCrawlGraph,
  getSiteCrawlJobProgress,
  getSiteCrawlQuota,
  getSiteCrawlResults,
  listSiteCrawlJobs,
  startSiteCrawlJob,
} from '../api.js';
import type {
  AiCrawlPage,
  AiSiteCrawlResult,
  CrawlDiscoveryMethod,
  NavigationGraphData,
  SiteCrawlJobProgress,
  SiteCrawlJobSummary,
  SiteCrawlQuota,
  SiteHealthIssueType,
} from '../api.js';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Globe,
  History,
  Loader2,
  Network,
  Shield,
  TrendingUp,
  XCircle,
  Zap,
} from 'lucide-react';

/* ── Helpers ───────────────────────────────────────────── */

const INSUFFICIENT = 'Insufficient validated evidence collected.';
const POLL_MS = 3_000;
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

const ISSUE_LABELS: Record<SiteHealthIssueType, string> = {
  broken_link: 'Broken link',
  redirect: 'Redirect',
  duplicate_title: 'Duplicate title',
  missing_title: 'Missing title',
  duplicate_meta_description: 'Duplicate meta description',
  missing_meta_description: 'Missing meta description',
  generic_meta_description: 'Generic meta description',
  missing_h1: 'Missing H1',
  thin_content: 'Thin content',
  orphaned_page: 'No internal links point here',
  no_index: 'Set to noindex',
  slow_page: 'Slow page',
  redirect_chain: 'Redirect chain',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Starting',
  discovering: 'Finding pages',
  queued: 'Queued',
  running: 'Checking pages',
  completed: 'Finished',
  failed: 'Failed',
  cancelled: 'Stopped',
};

function scoreColor(score: number | null) {
  if (score == null) return 'text-white/40';
  if (score >= 65) return 'text-emerald-300';
  if (score >= 40) return 'ui-accent-text-strong';
  return 'text-red-400';
}

function fmtPct(v: number | null) {
  return v == null ? '—' : `${Math.round(v)}`;
}

/* ── Small pieces ─────────────────────────────────────── */

function Stat({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  icon: React.ElementType;
}) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3 flex flex-col gap-1">
      <Icon className="h-4 w-4 text-white/30" />
      <p className="text-lg font-semibold text-white">{value}</p>
      <p className="text-[10px] uppercase tracking-wider text-white/40">{label}</p>
    </div>
  );
}

function PageRow({ page, onAudit }: { page: AiCrawlPage; onAudit: (url: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-white/[0.06] rounded-lg bg-white/[0.02]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 text-white/40 shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 text-white/40 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm text-white truncate">{page.title || page.url}</p>
          <p className="text-[11px] text-white/40 truncate">{page.url}</p>
        </div>
        <span className="text-[10px] text-white/30 shrink-0">depth {page.depth}</span>
        {page.status === 'ok' ? (
          <span className={`text-sm font-semibold shrink-0 ${scoreColor(page.readiness_score)}`}>
            {page.readiness_score ?? '—'}
          </span>
        ) : (
          <span className="text-xs text-red-400 shrink-0">
            {page.status === 'skipped'
              ? 'Skipped'
              : page.status === 'pending'
                ? 'Not checked'
                : 'Failed'}
          </span>
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/[0.06]">
          {page.error && <p className="text-xs text-red-400 mt-2">{page.error}</p>}
          <div className="flex flex-wrap gap-4 mt-2 text-[11px] text-white/50">
            {page.http_status_code != null && <span>Status: {page.http_status_code}</span>}
            {page.word_count > 0 && <span>Words: {page.word_count.toLocaleString()}</span>}
            <span>Internal links: {page.links_discovered}</span>
            {page.canonical_url && (
              <span className="truncate max-w-xs">Canonical: {page.canonical_url}</span>
            )}
          </div>

          {page.failing_rules.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">
                What holds this page back
              </p>
              <ul className="space-y-1">
                {page.failing_rules.map((r) => (
                  <li key={r.rule_id} className="flex items-start gap-2 text-xs text-white/70">
                    <XCircle className="h-3.5 w-3.5 text-red-400 mt-0.5 shrink-0" />
                    <span>
                      {r.title}
                      {r.evidence_ids.length > 0 && (
                        <span className="ml-2 text-white/30">
                          evidence {r.evidence_ids.slice(0, 3).join(', ')}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {page.issues.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">Page basics</p>
              <div className="flex flex-wrap gap-1">
                {page.issues.map((issue) => (
                  <span
                    key={issue}
                    className="px-2 py-0.5 text-[10px] rounded bg-red-500/10 text-red-300 border border-red-500/20"
                  >
                    {ISSUE_LABELS[issue] ?? issue}
                  </span>
                ))}
              </div>
            </div>
          )}

          <TrustProfileBlock page={page} onAudit={onAudit} />
        </div>
      )}
    </div>
  );
}

const TRUST_NOTE =
  "Trust profiles are generated from completed audits. Only pages you've audited are eligible.";

function TrustProfileBlock({
  page,
  onAudit,
}: {
  page: AiCrawlPage;
  onAudit: (url: string) => void;
}) {
  const t = page.trust;
  const canAudit = page.status === 'ok' || page.status === 'error';
  const auditButton = (label: string) =>
    canAudit ? (
      <button
        type="button"
        onClick={() => onAudit(page.url)}
        className="ml-2 rounded border border-white/15 px-2 py-0.5 text-[11px] text-white hover:bg-white/[0.06]"
      >
        {label}
      </button>
    ) : null;

  return (
    <div className="rounded border border-white/[0.06] p-2 space-y-2">
      <p className="text-[10px] uppercase tracking-wider text-white/30">NIST Trust Profile</p>
      {t.state === 'available' && page.nist_rmf_profile ? (
        <>
          <p className="text-xs text-white/60">
            From the full audit on{' '}
            {t.audited_at ? new Date(t.audited_at).toLocaleDateString() : 'an earlier date'}
            {page.audit?.score != null && (
              <>
                {' '}
                (score <span className={scoreColor(page.audit.score)}>{page.audit.score}</span>)
              </>
            )}
            .
            {t.stale && (
              <span className="text-amber-300">
                {' '}
                Last verified over 30 days ago.
                {auditButton('Re-audit')}
              </span>
            )}
          </p>
          <NistRmfProfileCard profile={page.nist_rmf_profile as any} compact showFindings={false} />
        </>
      ) : (
        <p className="text-xs text-white/60">
          {t.state === 'audit_running'
            ? 'An audit of this page is running. Its trust profile appears here when it finishes.'
            : t.state === 'audit_failed'
              ? `Not available: the last audit did not finish (${t.reason}).`
              : t.state === 'audit_incomplete'
                ? `Not available: ${t.reason}`
                : TRUST_NOTE}
          {t.state !== 'audit_running' && auditButton('Audit this page')}
        </p>
      )}
    </div>
  );
}

function CrawlResultView({
  data,
  graph,
  onNew,
  onAudit,
}: {
  data: AiSiteCrawlResult;
  graph: NavigationGraphData | null;
  onNew: () => void;
  onAudit: (url: string) => void;
}) {
  const { job, counts, aggregate, navigation_graph, pages } = data;
  const lowPages = pages
    .filter((p) => p.status === 'ok' && p.readiness_score != null && p.readiness_score < 40)
    .sort((a, b) => (a.readiness_score ?? 0) - (b.readiness_score ?? 0));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-white">{job.root_url}</p>
          <p className="text-xs text-white/40 mt-0.5">
            {STATUS_LABELS[job.status] ?? job.status} · {counts.analyzed} of {counts.discovered}{' '}
            pages checked
            {job.elapsed_ms != null && ` · ${Math.round(job.elapsed_ms / 1000)}s`} · Found by{' '}
            {job.discovery_method}
          </p>
          {job.error && <p className="text-xs text-red-400 mt-1">{job.error}</p>}
        </div>
        <button
          type="button"
          onClick={onNew}
          className="text-sm text-white/50 hover:text-white transition-colors"
        >
          New crawl
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Stat label="Avg readiness" value={aggregate.avg_readiness ?? '—'} icon={Eye} />
        <Stat
          label="Pages checked"
          value={`${aggregate.pages_scored}/${counts.discovered}`}
          icon={CheckCircle2}
        />
        <Stat label="Below 40" value={aggregate.pages_below_40} icon={AlertTriangle} />
        <Stat label="Failed or skipped" value={counts.failed + counts.skipped} icon={XCircle} />
        <Stat
          label="With full audit"
          value={`${aggregate.nist_profiled}/${counts.discovered}`}
          icon={Shield}
        />
        <Stat label="Internal links" value={navigation_graph.edges} icon={Network} />
      </div>

      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-2">
          <Shield className="h-4 w-4 text-indigo-300" />
          NIST Trust Profile (pages you&apos;ve audited)
        </h2>
        {aggregate.nist_profiled === 0 ? (
          <p className="text-xs text-white/50">
            {INSUFFICIENT} {TRUST_NOTE} Crawling never uses your audits. Open a page below and
            choose Audit this page.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-white/60">
            <span>Composite trust: {fmtPct(aggregate.avg_composite_trustworthiness)}</span>
            <span>Transparency: {fmtPct(aggregate.avg_transparency)}</span>
            <span>Interpretability: {fmtPct(aggregate.avg_interpretability)}</span>
            <span>Reliability: {fmtPct(aggregate.avg_reliability)}</span>
            <span className="col-span-full text-white/40">
              Averaged over {aggregate.nist_profiled} audited page
              {aggregate.nist_profiled === 1 ? '' : 's'}.
            </span>
          </div>
        )}
      </div>

      {graph ? (
        <NavigationGraph data={graph} onAudit={onAudit} />
      ) : (
        <p className="text-xs text-white/40">Loading the Navigation Graph…</p>
      )}

      {aggregate.top_failing_rules.length > 0 && (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
            <Zap className="h-4 w-4 ui-accent-text-strong" />
            Fix these first (most pages affected)
          </h2>
          <div className="space-y-2">
            {aggregate.top_failing_rules.map((r) => (
              <div
                key={r.rule_id}
                className="flex items-start gap-3 p-2.5 rounded border border-white/[0.06]"
              >
                <TrendingUp className="h-3.5 w-3.5 ui-accent-text-strong mt-0.5 shrink-0" />
                <p className="text-sm text-white/80 flex-1">{r.title}</p>
                <span className="text-xs text-white/40 shrink-0">
                  {r.pages} page{r.pages === 1 ? '' : 's'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {aggregate.top_remediations.length > 0 && (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
          <h2 className="text-sm font-semibold text-white mb-3">
            Recommended actions from full audits
          </h2>
          <ul className="space-y-1 text-sm text-white/70">
            {aggregate.top_remediations.map(({ action, count }) => (
              <li key={action} className="flex justify-between gap-3">
                <span>{action}</span>
                <span className="text-xs text-white/40">{count}×</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {lowPages.length > 0 && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4">
          <h2 className="text-sm font-semibold text-red-300 flex items-center gap-2 mb-3">
            <AlertTriangle className="h-4 w-4" />
            Lowest pages (below 40)
          </h2>
          {lowPages.slice(0, 8).map((p) => (
            <div
              key={p.url}
              className="flex justify-between text-xs text-white/60 py-1 border-b border-white/[0.04] last:border-0"
            >
              <span className="truncate max-w-xs">{p.title || p.url}</span>
              <span className={`font-semibold ml-3 ${scoreColor(p.readiness_score)}`}>
                {p.readiness_score}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {pages.map((page) => (
          <PageRow key={page.url} page={page} onAudit={onAudit} />
        ))}
      </div>
      <p className="text-[11px] text-white/30">
        Readiness is scored from the evidence collected on each page during this crawl. Method{' '}
        {data.calculation_version}.
      </p>
    </div>
  );
}

function ProgressView({
  progress,
  onCancel,
  cancelling,
}: {
  progress: SiteCrawlJobProgress | null;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const status = progress?.status ?? 'pending';
  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6 space-y-4">
      <div className="flex items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin ui-accent-text-strong" />
        <span className="text-sm text-white">{STATUS_LABELS[status] ?? 'Working'}…</span>
        <button
          type="button"
          onClick={onCancel}
          disabled={cancelling}
          className="ml-auto text-xs text-white/50 hover:text-white disabled:opacity-40"
        >
          {cancelling ? 'Stopping…' : 'Stop crawl'}
        </button>
      </div>
      {progress && progress.total > 0 && (
        <>
          <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className="h-full rounded-full bg-[color:var(--accent-primary)] transition-all duration-500"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-white/40">
            <span>
              {progress.completed}/{progress.total} pages
              {progress.failed > 0 && (
                <span className="text-red-400 ml-2">{progress.failed} failed</span>
              )}
              {progress.skipped > 0 && <span className="ml-2">{progress.skipped} skipped</span>}
            </span>
            <span>
              {progress.percent}%
              {progress.eta_seconds != null && ` · about ${progress.eta_seconds}s left`}
            </span>
          </div>
          {progress.avg_score != null && (
            <p className="text-[11px] text-white/40">
              Average readiness so far:{' '}
              <span className="ui-accent-text-strong">{progress.avg_score}</span>
            </p>
          )}
        </>
      )}
      <p className="text-[11px] text-white/30">
        You can leave this page. The crawl keeps running and its results stay in the history below.
      </p>
    </div>
  );
}

/* ── Public (signed-out) view ─────────────────────────── */

function PublicIntro() {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-cyan-500/15 via-sky-500/10 to-transparent p-5">
        <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
          <Globe className="h-5 w-5 text-cyan-400" />
          AI Visibility Site Crawl
        </h1>
        <p className="text-sm text-white/60 mt-1">
          Check every important page of your site for how ready it is to be found, understood and
          cited by AI answers.
        </p>
        <div className="mt-4 flex gap-2">
          <Link
            to="/auth?mode=signin&redirect=/app/ai-site-crawl"
            className="rounded-lg bg-[color:var(--accent-primary)] px-4 py-2 text-sm font-medium text-[#06231c]"
          >
            Sign in to crawl your site
          </Link>
          <Link
            to="/pricing"
            className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white/80"
          >
            See plans
          </Link>
        </div>
      </div>
      <HowItWorks />
      <PlanCaps />
    </div>
  );
}

function HowItWorks() {
  return (
    <FeatureInstruction
      headline="How the crawl works"
      steps={[
        'Finding pages: from your sitemap, your internal links, or both. robots.txt is respected.',
        'Checking pages: each page is fetched and scored from the evidence found on it. Pages that time out are retried, and a crawl interrupted by a restart picks up where it stopped.',
        'Results: a readiness score per page, the problems behind it, the issues shared by the most pages, and page basics such as titles, descriptions and broken links.',
        'Navigation Graph: how your pages link to each other, read from the links on each page. Spot orphaned, buried, broken and over-linked pages.',
        "NIST Trust Profile: shown for pages you've audited. Crawling never uses your audits; you choose which pages to audit.",
        'Audit a list of URLs: paste or upload up to 500 addresses and each one gets a full audit, one after another. Each uses 1 audit from your plan (then pack credits), and you see the total before it starts.',
      ]}
      benefit="Fix the problems that affect the most pages first, then crawl again to confirm the scores went up."
    />
  );
}

function PlanCaps() {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
      <p className="text-xs uppercase tracking-wider text-white/40 mb-2">Pages per crawl</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 text-sm text-white/70">
        <p>Alignment: {TIER_LIMITS.alignment.pagesPerScan} pages</p>
        <p>Signal: {TIER_LIMITS.signal.pagesPerScan} pages</p>
        <p>Agency: {TIER_LIMITS.agency.pagesPerScan} pages</p>
      </div>
      <p className="text-[11px] text-white/40 mt-2">
        During the Alignment free trial: 2 crawls per week, 4 in total, up to{' '}
        {Math.floor(TIER_LIMITS.alignment.pagesPerScan * 0.5)} pages each.
      </p>
    </div>
  );
}

/* ── Main page ────────────────────────────────────────── */

export default function AiSiteCrawlPage() {
  usePageMeta({
    title: 'AI Visibility Site Crawl',
    description:
      'Crawl the sites in your workspace for AI citation readiness, page by page, with the evidence behind every score.',
    path: '/ai-site-crawl',
  });

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const sites = useWorkspaceStore((s) => s.sites);
  const activeSiteId = useWorkspaceStore((s) => s.activeSiteId);
  const setActiveSiteId = useWorkspaceStore((s) => s.setActiveSiteId);
  const fetchSites = useWorkspaceStore((s) => s.fetchSites);

  const [quota, setQuota] = useState<SiteCrawlQuota | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [history, setHistory] = useState<SiteCrawlJobSummary[]>([]);
  const [rootUrl, setRootUrl] = useState('');
  const [maxPages, setMaxPages] = useState(0);
  const [maxDepth, setMaxDepth] = useState(3);
  const [method, setMethod] = useState<CrawlDiscoveryMethod>('hybrid');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<SiteCrawlJobProgress | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [result, setResult] = useState<AiSiteCrawlResult | null>(null);
  const [graph, setGraph] = useState<NavigationGraphData | null>(null);
  const [auditUrl, setAuditUrl] = useState<string | null>(null);
  const navigate = useNavigate();
  const [loadingResult, setLoadingResult] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const site = sites.find((s) => s.id === activeSiteId) ?? null;

  const refreshQuota = useCallback(async () => {
    try {
      const q = await getSiteCrawlQuota();
      setQuota(q);
      setQuotaError(null);
      setMaxPages((cur) => (cur > 0 ? Math.min(cur, q.page_cap) : q.page_cap));
    } catch (err: any) {
      setQuotaError(err?.message || 'Could not load your crawl allowance.');
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    if (!activeSiteId) {
      setHistory([]);
      return;
    }
    try {
      const res = await listSiteCrawlJobs(activeSiteId, 10);
      setHistory(res.data || []);
    } catch {
      setHistory([]);
    }
  }, [activeSiteId]);

  useEffect(() => {
    if (!isAuthenticated || !activeWorkspaceId) return;
    void fetchSites();
    void refreshQuota();
  }, [isAuthenticated, activeWorkspaceId, fetchSites, refreshQuota]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void refreshHistory();
    setRootUrl(site ? `https://${site.domain}/` : '');
  }, [isAuthenticated, refreshHistory, site?.id, site?.domain]);

  const loadResult = useCallback(async (id: string) => {
    setLoadingResult(true);
    setGraph(null);
    try {
      const res = await getSiteCrawlResults(id);
      setResult(res.data);
      getSiteCrawlGraph(id)
        .then((g) => setGraph(g.data))
        .catch(() =>
          setGraph({
            available: false,
            message: 'The Navigation Graph could not be loaded. Try opening this crawl again.',
            root: res.data.job.root_url,
            nodes: [],
            edges: [],
            metrics: {
              pages: 0,
              links: 0,
              orphaned: 0,
              highly_linked: 0,
              deep: 0,
              broken: 0,
              unaudited: 0,
              max_depth: 0,
              highly_linked_threshold: 0,
            },
            truncated: false,
            calculation_version: '',
          })
        );
    } catch (err: any) {
      setError(err?.message || 'Could not load the crawl results.');
    } finally {
      setLoadingResult(false);
    }
  }, []);

  // Poll the running job until it finishes, then load its results.
  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    const tick = async () => {
      try {
        const p = await getSiteCrawlJobProgress(jobId);
        if (stopped) return;
        setProgress(p);
        if (p.status && TERMINAL.has(p.status)) {
          setJobId(null);
          setCancelling(false);
          void refreshHistory();
          void refreshQuota();
          await loadResult(jobId);
          return;
        }
      } catch {
        // transient network error: keep polling
      }
      if (!stopped) pollRef.current = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [jobId, loadResult, refreshHistory, refreshQuota]);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (!site || starting) return;
    setError(null);
    setResult(null);
    setStarting(true);
    try {
      const res = await startSiteCrawlJob({
        siteId: site.id,
        rootUrl: rootUrl.trim() || undefined,
        pageCap: maxPages,
        maxDepth,
        discoveryMethod: method,
      });
      setProgress(null);
      setJobId(res.job_id);
    } catch (err: any) {
      setError(err?.message || 'The crawl could not start.');
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel() {
    if (!jobId) return;
    setCancelling(true);
    try {
      await cancelSiteCrawlJob(jobId);
    } catch (err: any) {
      setError(err?.message || 'Could not stop the crawl.');
      setCancelling(false);
    }
  }

  function openFromHistory(h: SiteCrawlJobSummary) {
    setError(null);
    setResult(null);
    if (TERMINAL.has(h.status)) void loadResult(h.id);
    else {
      setProgress(null);
      setJobId(h.id);
    }
  }

  if (!isAuthenticated) return <PublicIntro />;

  if (quota && !quota.allowed) {
    return (
      <UpgradeWall
        feature="AI Site Crawl"
        description="Crawl the sites in your workspace to find the pages most likely to hold back your visibility in AI answers."
        requiredTier="alignment"
        icon={<Globe className="h-12 w-12 text-white/80" />}
        featurePreview={[
          'Pages found from your sitemap, internal links, or both',
          'A readiness score per page, with the evidence behind it',
          'The problems shared by the most pages, ranked',
          `Up to ${TIER_LIMITS.alignment.pagesPerScan} pages (Alignment), ${TIER_LIMITS.signal.pagesPerScan} (Signal), ${TIER_LIMITS.agency.pagesPerScan} (Agency)`,
        ]}
      />
    );
  }

  const trialBlocked = quota?.trial ? !quota.trial.can_start : false;
  const busy = quota ? quota.active_crawls >= quota.max_active_crawls : false;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
          <Globe className="h-5 w-5 text-cyan-400" />
          AI Visibility Site Crawl
        </h1>
        <p className="text-sm text-white/50 mt-1 max-w-2xl">
          Pick a site from your workspace and check its pages for how ready they are to be found,
          understood and cited by AI answers. Crawling is free. When you want full audits, audit
          single pages or a whole list of URLs below.
        </p>
      </div>

      {quotaError && (
        <p className="text-sm text-red-400" role="alert">
          Could not load your crawl allowance: {quotaError}{' '}
          <button type="button" className="underline" onClick={() => void refreshQuota()}>
            Try again
          </button>
        </p>
      )}
      {quota && !quota.enabled && (
        <p className="text-sm text-amber-300">
          The crawl is switched off right now. Please try again later.
        </p>
      )}

      {!jobId && !result && !loadingResult && (
        <form
          onSubmit={handleStart}
          className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ai-crawl-site" className="block text-xs text-white/50 mb-1.5">
                Site
              </label>
              {sites.length === 0 ? (
                <p className="text-sm text-white/60">
                  Your workspace has no sites yet. Add one with the site picker at the top of the
                  page.
                </p>
              ) : (
                <select
                  id="ai-crawl-site"
                  value={activeSiteId ?? ''}
                  onChange={(e) => setActiveSiteId(e.target.value || null)}
                  className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label ? `${s.label} (${s.domain})` : s.domain}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label htmlFor="ai-crawl-url" className="block text-xs text-white/50 mb-1.5">
                Start page
              </label>
              <input
                id="ai-crawl-url"
                type="text"
                value={rootUrl}
                onChange={(e) => setRootUrl(e.target.value)}
                placeholder={site ? `https://${site.domain}/` : 'https://yourdomain.com'}
                disabled={!site}
                className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white placeholder:text-white/30 px-3 py-2 text-sm"
              />
              {site && <p className="text-[11px] text-white/40 mt-1">Must be on {site.domain}.</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ai-crawl-max-pages" className="block text-xs text-white/50 mb-1.5">
                {quota
                  ? `Pages to check (your plan: up to ${quota.page_cap})`
                  : quotaError
                    ? 'Pages to check (plan allowance not loaded)'
                    : 'Pages to check (loading your plan allowance…)'}
              </label>
              <input
                id="ai-crawl-max-pages"
                type="number"
                min={1}
                max={quota?.page_cap ?? 1}
                value={maxPages || ''}
                onChange={(e) =>
                  setMaxPages(
                    Math.max(1, Math.min(Number(e.target.value) || 1, quota?.page_cap ?? 1))
                  )
                }
                className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ai-crawl-max-depth" className="block text-xs text-white/50 mb-1.5">
                Link depth
              </label>
              <select
                id="ai-crawl-max-depth"
                value={maxDepth}
                onChange={(e) => setMaxDepth(Number(e.target.value))}
                className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm"
              >
                <option value={1}>1 (start page links only)</option>
                <option value={2}>2</option>
                <option value={3}>3 (recommended)</option>
                <option value={4}>4 (deepest)</option>
              </select>
            </div>
            <div>
              <label htmlFor="ai-crawl-discovery" className="block text-xs text-white/50 mb-1.5">
                How to find pages
              </label>
              <select
                id="ai-crawl-discovery"
                value={method}
                onChange={(e) => setMethod(e.target.value as CrawlDiscoveryMethod)}
                className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm"
              >
                <option value="hybrid">Sitemap and internal links (recommended)</option>
                <option value="sitemap">Sitemap only</option>
                <option value="navigation">Internal links only</option>
              </select>
            </div>
          </div>

          {quota?.trial && (
            <p className="text-xs text-white/50">
              Free trial: {quota.trial.used_this_week} of {quota.trial.weekly_limit} crawls used
              this week, {quota.trial.used_total} of {quota.trial.total_limit} in total.
              {quota.trial.message && (
                <span className="block text-amber-300 mt-1">{quota.trial.message}</span>
              )}
            </p>
          )}
          {busy && (
            <p className="text-xs text-amber-300">
              Your plan runs {quota?.max_active_crawls} crawl
              {quota?.max_active_crawls === 1 ? '' : 's'} at a time and one is running. Open it from
              the history below.
            </p>
          )}

          {error && (
            <p className="text-sm text-red-400 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!site || starting || !quota || !quota.enabled || trialBlocked || busy}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[color:var(--accent-primary)] text-[#06231c] text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {starting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Globe className="h-4 w-4" />
            )}
            {starting ? 'Starting…' : 'Start AI Site Crawl'}
          </button>
        </form>
      )}

      {jobId && (
        <ProgressView progress={progress} onCancel={handleCancel} cancelling={cancelling} />
      )}

      {loadingResult && (
        <div className="flex flex-col items-center gap-3 py-12 text-white/50">
          <Spinner size="lg" />
          <p className="text-sm">Loading results…</p>
        </div>
      )}

      {error && (jobId || result) && <p className="text-sm text-red-400">{error}</p>}

      {result && !loadingResult && (
        <CrawlResultView
          data={result}
          graph={graph}
          onAudit={setAuditUrl}
          onNew={() => {
            setResult(null);
            setError(null);
          }}
        />
      )}

      {history.length > 0 && (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
            <History className="h-4 w-4 text-white/50" />
            Recent crawls of {site?.label || site?.domain}
          </h2>
          <div className="space-y-1">
            {history.map((h) => (
              <button
                type="button"
                key={h.id}
                onClick={() => openFromHistory(h)}
                className="w-full flex items-center gap-3 text-left text-xs text-white/60 py-2 px-2 rounded hover:bg-white/[0.03]"
              >
                <span className="w-36 shrink-0">{new Date(h.created_at).toLocaleString()}</span>
                <span className="truncate flex-1">{h.root_url}</span>
                <span className="shrink-0">{STATUS_LABELS[h.status] ?? h.status}</span>
                <span className="shrink-0 w-20 text-right">
                  {h.completed_urls}/{h.total_urls} pages
                </span>
                <span
                  className={`shrink-0 w-10 text-right font-semibold ${scoreColor(h.avg_score)}`}
                >
                  {h.avg_score ?? '—'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <AuditListPanel
        crawledUrls={result?.pages.filter((p) => p.status === 'ok').map((p) => p.url)}
      />

      {auditUrl && (
        <AuditCostDialog
          url={auditUrl}
          onClose={() => setAuditUrl(null)}
          onConfirm={(u) => {
            setAuditUrl(null);
            navigate(`/app/scan?url=${encodeURIComponent(u)}`);
          }}
        />
      )}

      <HowItWorks />
      <PlanCaps />
    </div>
  );
}
