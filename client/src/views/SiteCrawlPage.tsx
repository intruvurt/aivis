import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import { uiTierFromCanonical } from '@aivis/shared-types';
import { getClientTierLimits } from '../lib/clientTierLimits.js';
import type { CanonicalTier } from '@aivis/shared-types';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { useCrawlProgress } from '../hooks/useCrawlProgress.js';
import UpgradeWall from '../components/UpgradeWall.js';
import { startSiteCrawlJob, getSiteCrawlHealthReport } from '../api.js';
import type {
  SiteHealthReport,
  SiteHealthIssue,
  SiteHealthPageDetail,
  SiteHealthIssueType,
} from '../api.js';
import {
  Globe,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Loader2,
  Info,
  Users,
  Briefcase,
} from 'lucide-react';
import Spinner from '../components/Spinner.js';
import { hasPlanAccess } from '../utils/planAccess.js';

/* ── Crawl context (tier-aware experience) ──────────────────────
 * One shared crawl engine, three distinct product surfaces. The
 * underlying pipeline is identical; what changes is what the user
 * is trying to accomplish: improve one site (Alignment), coordinate
 * a team (Signal), or run a client portfolio (Agency).
 */
type CrawlContext = 'single-site' | 'workspace' | 'agency';

const crawlExperience: Record<
  CrawlContext,
  {
    headline: string;
    subheadline: string;
    maxPages: number;
    primaryAction: string;
    showWorkspace: boolean;
    showClient: boolean;
    showAssignments: boolean;
    showTemplates: boolean;
  }
> = {
  'single-site': {
    headline: 'Crawl your website',
    subheadline:
      'Find the pages most likely to limit your visibility in AI-generated answers, then prioritize what to improve first.',
    maxPages: 35,
    primaryAction: 'Start crawl',
    showWorkspace: false,
    showClient: false,
    showAssignments: false,
    showTemplates: false,
  },
  workspace: {
    headline: 'Start a workspace crawl',
    subheadline:
      'Choose a site and scope. Your team can review results, assign fixes, and track verified improvements from one shared workspace.',
    maxPages: 100,
    primaryAction: 'Start workspace crawl',
    showWorkspace: true,
    showClient: false,
    showAssignments: true,
    showTemplates: false,
  },
  agency: {
    headline: 'Run a client crawl',
    subheadline:
      'Analyze a client site, identify the highest-impact opportunities, and prepare results for your delivery workflow.',
    maxPages: 200,
    primaryAction: 'Start client crawl',
    showWorkspace: true,
    showClient: true,
    showAssignments: true,
    showTemplates: true,
  },
};

/* ── Helpers ──────────────────────────────────────────────────── */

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
  orphaned_page: 'Orphaned page',
  no_index: 'No-index',
  slow_page: 'Slow page',
  redirect_chain: 'Redirect chain',
};

function SeverityIcon({ severity }: { severity: string }) {
  if (severity === 'critical') return <XCircle className="h-3.5 w-3.5 text-red-400 shrink-0" />;
  if (severity === 'warning')
    return <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />;
  return <Info className="h-3.5 w-3.5 text-white/40 shrink-0" />;
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent?: string;
}) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-3 text-center">
      <p className={`text-lg font-semibold ${accent || 'text-white'}`}>{value}</p>
      <p className="text-[10px] uppercase tracking-wider text-white/40">{label}</p>
    </div>
  );
}

/* ── Per-page row ──────────────────────────────────────────────── */

function HealthPageRow({ page }: { page: SiteHealthPageDetail }) {
  const [open, setOpen] = useState(false);
  const statusCode = page.http_status_code ?? 0;
  const statusColor =
    statusCode === 200 ? 'text-emerald-400' : statusCode >= 400 ? 'text-red-400' : 'text-amber-400';

  return (
    <div className="border border-white/[0.06] rounded-lg bg-white/[0.02]">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-white/[0.03] transition-colors"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 text-white/40 shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 text-white/40 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm text-white truncate">{page.page_title || page.url}</p>
          <p className="text-[11px] text-white/40 truncate">{page.url}</p>
        </div>
        <span className={`text-xs font-mono shrink-0 ${statusColor}`}>{statusCode || '—'}</span>
        {page.issues.length > 0 && (
          <span className="text-[10px] text-red-400 shrink-0">
            {page.issues.length} issue{page.issues.length !== 1 ? 's' : ''}
          </span>
        )}
        {page.visibility_score != null && (
          <span className="text-[11px] ui-accent-text-strong shrink-0">
            {page.visibility_score}
          </span>
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/[0.06]">
          <div className="flex flex-wrap gap-4 mt-2 text-[11px] text-white/50">
            {page.word_count != null && <span>Words: {page.word_count.toLocaleString()}</span>}
            {page.response_time_ms != null && <span>Response: {page.response_time_ms}ms</span>}
            {page.inlink_count != null && <span>Inlinks: {page.inlink_count}</span>}
            {page.h1 && <span className="truncate max-w-xs">H1: {page.h1}</span>}
            {page.meta_description && (
              <span className="truncate max-w-xs">Meta: {page.meta_description.slice(0, 80)}</span>
            )}
          </div>
          {page.issues.length > 0 && (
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
          )}
        </div>
      )}
    </div>
  );
}

/* ── Health Report ─────────────────────────────────────────────── */

function HealthReportView({ report, onBack }: { report: SiteHealthReport; onBack: () => void }) {
  const [activeTab, setActiveTab] = useState<'issues' | 'pages'>('issues');
  const { summary } = report;

  const criticalIssues = report.issues.filter((i) => i.severity === 'critical');
  const warningIssues = report.issues.filter((i) => i.severity === 'warning');
  const infoIssues = report.issues.filter((i) => i.severity === 'info');

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="text-sm text-white/50 hover:text-white transition-colors">
        ← New crawl
      </button>

      <div>
        <h2 className="text-base font-semibold text-white">{report.root_url}</h2>
        <p className="text-[11px] text-white/40">
          Generated {new Date(report.generated_at).toLocaleString()}
        </p>
      </div>

      {/* Summary grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Pages Crawled" value={summary.pages_crawled} />
        <StatCard
          label="404 / Broken"
          value={summary.pages_404}
          accent={summary.pages_404 > 0 ? 'text-red-400' : 'text-white'}
        />
        <StatCard
          label="Orphaned"
          value={summary.pages_orphaned}
          accent={summary.pages_orphaned > 0 ? 'text-amber-400' : 'text-white'}
        />
        <StatCard
          label="Avg Score"
          value={summary.avg_visibility_score ?? '—'}
          accent="ui-accent-text-strong"
        />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Missing Meta" value={summary.pages_missing_meta} />
        <StatCard label="Dup Meta" value={summary.pages_duplicate_meta} />
        <StatCard label="Missing H1" value={summary.pages_missing_h1} />
        <StatCard label="Thin Content" value={summary.pages_thin_content} />
      </div>

      {/* Issue counts bar */}
      {report.issues.length > 0 && (
        <div className="flex items-center gap-3 text-xs text-white/60">
          {criticalIssues.length > 0 && (
            <span className="text-red-400">{criticalIssues.length} critical</span>
          )}
          {warningIssues.length > 0 && (
            <span className="text-amber-400">{warningIssues.length} warnings</span>
          )}
          {infoIssues.length > 0 && <span className="text-white/40">{infoIssues.length} info</span>}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-white/[0.06]">
        {(['issues', 'pages'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm capitalize transition-colors ${
              activeTab === tab
                ? 'text-white border-b-2 border-[color:var(--accent-primary)] -mb-px'
                : 'text-white/40 hover:text-white/70'
            }`}
          >
            {tab === 'issues'
              ? `Issues (${report.issues.length})`
              : `Pages (${report.pages.length})`}
          </button>
        ))}
      </div>

      {activeTab === 'issues' && (
        <div className="space-y-1">
          {report.issues.length === 0 ? (
            <div className="flex items-center gap-2 py-6 text-emerald-400 text-sm">
              <CheckCircle2 className="h-4 w-4" />
              No issues detected.
            </div>
          ) : (
            report.issues.map((issue, i) => <IssueRow key={i} issue={issue} />)
          )}
        </div>
      )}

      {activeTab === 'pages' && (
        <div className="space-y-2">
          {report.pages.map((page) => (
            <HealthPageRow key={page.url} page={page} />
          ))}
        </div>
      )}
    </div>
  );
}

function IssueRow({ issue }: { issue: SiteHealthIssue }) {
  return (
    <div className="flex items-start gap-2 px-3 py-2 rounded-lg border border-white/[0.04] bg-white/[0.01] text-xs">
      <SeverityIcon severity={issue.severity} />
      <div className="min-w-0 flex-1">
        <span className="text-white/80">{ISSUE_LABELS[issue.type] ?? issue.type}</span>
        <span className="text-white/40 ml-2">— {issue.detail}</span>
      </div>
      <span className="text-white/30 shrink-0 truncate max-w-[200px]">{issue.url}</span>
    </div>
  );
}

/* ── Progress view ─────────────────────────────────────────────── */

function CrawlProgress({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const { progress, done } = useCrawlProgress(jobId, { onComplete: onDone });

  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-6 space-y-4">
      <div className="flex items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin ui-accent-text-strong" />
        <span className="text-sm text-white">Crawling pages…</span>
        {done && <span className="text-xs text-emerald-400">Complete — loading report…</span>}
      </div>

      {progress && (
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
            </span>
            <span>
              {progress.percent}%
              {progress.eta_seconds != null && ` · ~${progress.eta_seconds}s left`}
            </span>
          </div>
          {progress.avg_score != null && (
            <p className="text-[11px] text-white/40">
              Avg AI visibility score:{' '}
              <span className="ui-accent-text-strong">{progress.avg_score}</span>
            </p>
          )}
        </>
      )}
    </div>
  );
}

/* ── Main Page ─────────────────────────────────────────────────── */

function ContextTag({ context }: { context: CrawlContext }) {
  if (context === 'single-site') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/50">
        <Globe className="h-3.5 w-3.5" />
        Single site
      </span>
    );
  }
  if (context === 'workspace') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/50">
        <Users className="h-3.5 w-3.5" />
        Workspace
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/50">
      <Briefcase className="h-3.5 w-3.5" />
      Client portfolio
    </span>
  );
}

export default function SiteCrawlPage() {
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuthStore();
  const workspaceStore = useWorkspaceStore();
  const userTier = (user?.tier || 'observer') as CanonicalTier;
  const uiTier = uiTierFromCanonical(userTier);
  const hasAccess = hasPlanAccess(uiTier, 'alignment');
  const limits = getClientTierLimits(uiTier);

  // Resolve the crawl context from tier. Alignment = single site,
  // Signal = team workspace, Agency = client portfolio.
  const context: CrawlContext = hasPlanAccess(uiTier, 'agency')
    ? 'agency'
    : hasPlanAccess(uiTier, 'signal')
      ? 'workspace'
      : 'single-site';
  const experience = crawlExperience[context];

  const activeWs = workspaceStore.activeWorkspace();
  const workspaceName = activeWs?.workspaceName || 'Workspace';

  usePageMeta({
    title: experience.headline,
    description: experience.subheadline,
    path: '/site-crawl',
  });

  const pageCap =
    limits.pagesPerScan === 'custom' ? experience.maxPages : (limits.pagesPerScan as number);
  const [url, setUrl] = useState('');
  const [maxPages, setMaxPages] = useState(Math.min(experience.maxPages, pageCap));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [crawling, setCrawling] = useState(false);
  const [report, setReport] = useState<SiteHealthReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, navigate]);

  const fetchReport = useCallback(async (id: string) => {
    setReportLoading(true);
    try {
      const res = await getSiteCrawlHealthReport(id);
      if (res.success && res.report) setReport(res.report);
    } catch {
      setError('Failed to load health report.');
    } finally {
      setReportLoading(false);
      setCrawling(false);
    }
  }, []);

  const handleCrawl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || loading) return;
    setError(null);
    setLoading(true);
    setReport(null);
    setJobId(null);

    try {
      const res = await startSiteCrawlJob({
        rootUrl: url.trim(),
        inputSource: 'sitemap',
        pageCap: maxPages,
        options: { maxDepth: 4 },
      });
      if (res.success && res.job_id) {
        setJobId(res.job_id);
        setCrawling(true);
      } else {
        setError((res as any).error || 'Failed to start crawl');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to start crawl');
    } finally {
      setLoading(false);
    }
  };

  const handleCrawlDone = useCallback(() => {
    if (jobId) fetchReport(jobId);
  }, [jobId, fetchReport]);

  if (!hasAccess) {
    return (
      <UpgradeWall
        feature={
          context === 'agency'
            ? 'Client Visibility Portfolio'
            : context === 'workspace'
              ? 'Website Visibility Workspace'
              : 'Site Crawl'
        }
        description={
          context === 'agency'
            ? 'Monitor client sites, prioritize account risk, and deliver evidence-backed visibility improvements.'
            : context === 'workspace'
              ? 'Track your team’s crawl results, assign improvements, and verify progress together.'
              : 'Crawl your website to identify pages that need stronger answer content, clearer entity signals, or more citation-ready evidence.'
        }
        requiredTier="alignment"
        icon={
          context === 'agency' ? (
            <Briefcase className="h-12 w-12 text-white/80" />
          ) : context === 'workspace' ? (
            <Users className="h-12 w-12 text-white/80" />
          ) : (
            <Globe className="h-12 w-12 text-white/80" />
          )
        }
        featurePreview={[
          'Full-site crawl via sitemap + internal link discovery',
          'Per-page health: title, meta, H1, word count, status codes',
          'Cross-page analysis: duplicate metas, orphaned pages, 404s',
          'Tier-based page caps: 35 (Alignment), 100 (Signal), 200 (Agency)',
        ]}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Page header ── */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-semibold text-white">{experience.headline}</h1>
            <ContextTag context={context} />
          </div>
          <p className="text-sm text-white/50 max-w-xl">{experience.subheadline}</p>
        </div>
      </div>

      {/* ── Crawl form (shared mechanics, context-aware copy) ── */}
      {!crawling && !report && (
        <form onSubmit={handleCrawl} className="space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-5 space-y-4">
            {/* Client + template context for Agency */}
            {experience.showClient && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="crawl-client" className="block text-xs text-white/50 mb-1">
                    Client account
                  </label>
                  <select
                    id="crawl-client"
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white focus:border-[color:var(--accent-border-strong)] focus:outline-none"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select client…
                    </option>
                    <option value="northstar">Northstar</option>
                    <option value="acme">Acme</option>
                    <option value="brightworks">Brightworks</option>
                  </select>
                </div>
                {experience.showTemplates && (
                  <div>
                    <label htmlFor="crawl-template" className="block text-xs text-white/50 mb-1">
                      Crawl template
                    </label>
                    <select
                      id="crawl-template"
                      className="w-full rounded-lg border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white focus:border-[color:var(--accent-border-strong)] focus:outline-none"
                      defaultValue="standard"
                    >
                      <option value="standard">Standard visibility review</option>
                      <option value="launch">Launch review</option>
                      <option value="monthly">Monthly monitoring</option>
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Workspace context for Signal/Agency */}
            {experience.showWorkspace && (
              <div className="flex items-center gap-2 text-xs text-white/50">
                <Users className="h-3.5 w-3.5" />
                <span>
                  Workspace: <span className="text-white/80">{workspaceName}</span>
                </span>
              </div>
            )}

            <div>
              <label htmlFor="crawl-url" className="block text-xs text-white/50 mb-1">
                Website URL
              </label>
              <input
                id="crawl-url"
                type="text"
                placeholder="https://example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white placeholder-white/30 focus:border-[color:var(--accent-border-strong)] focus:outline-none focus:ring-1 focus:ring-[color:var(--accent-border-soft)]"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="crawl-method" className="block text-xs text-white/50 mb-1">
                  Discovery method
                </label>
                <select
                  id="crawl-method"
                  defaultValue="hybrid"
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white focus:border-[color:var(--accent-border-strong)] focus:outline-none"
                >
                  <option value="hybrid">Hybrid (recommended)</option>
                  <option value="sitemap">Sitemap only</option>
                  <option value="links">Internal links only</option>
                </select>
                <p className="text-[11px] text-white/40 mt-1.5">
                  Hybrid is recommended. We use your sitemap and internal navigation to find
                  important pages, then flag pages we could not access or analyze.
                </p>
              </div>
              <div>
                <label htmlFor="crawl-max-pages" className="block text-xs text-white/50 mb-1">
                  Pages to analyze
                </label>
                <input
                  id="crawl-max-pages"
                  type="number"
                  min={1}
                  max={pageCap}
                  value={maxPages}
                  onChange={(e) =>
                    setMaxPages(Math.min(pageCap, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white focus:border-[color:var(--accent-border-strong)] focus:outline-none focus:ring-1 focus:ring-[color:var(--accent-border-soft)]"
                />
                <p className="text-[11px] text-white/40 mt-1.5">
                  Choose the number of pages to analyze in this crawl. Larger crawls provide broader
                  coverage and may take longer to complete. Up to {experience.maxPages} pages.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="crawl-depth" className="block text-xs text-white/50 mb-1">
                  Link depth
                </label>
                <select
                  id="crawl-depth"
                  defaultValue="4"
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white focus:border-[color:var(--accent-border-strong)] focus:outline-none"
                >
                  <option value="2">Shallow (2)</option>
                  <option value="3">Standard (3)</option>
                  <option value="4">Deep (4)</option>
                </select>
                <p className="text-[11px] text-white/40 mt-1.5">
                  Link depth controls how far the crawl follows internal links from the starting
                  page.
                </p>
              </div>
              {experience.showAssignments && (
                <div>
                  <label htmlFor="crawl-assign" className="block text-xs text-white/50 mb-1">
                    Assign review to
                  </label>
                  <select
                    id="crawl-assign"
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white focus:border-[color:var(--accent-border-strong)] focus:outline-none"
                    defaultValue=""
                  >
                    <option value="">Unassigned</option>
                    <option value="me">Me</option>
                    <option value="team">Anyone on the team</option>
                  </select>
                </div>
              )}
            </div>

            {experience.showWorkspace && (
              <label className="flex items-center gap-2 text-xs text-white/50">
                <input type="checkbox" className="rounded border-white/20 bg-black/30" />
                Notify workspace members when complete
              </label>
            )}

            {error && <p className="text-sm text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={loading || !url.trim()}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[color:var(--accent-primary)] px-4 py-2.5 text-sm font-medium text-[#06231c] hover:bg-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Starting…
                </>
              ) : (
                <>
                  {experience.primaryAction === 'Start workspace crawl' ? (
                    <Users className="h-4 w-4" />
                  ) : experience.primaryAction === 'Start client crawl' ? (
                    <Briefcase className="h-4 w-4" />
                  ) : (
                    <Globe className="h-4 w-4" />
                  )}
                  {experience.primaryAction}
                </>
              )}
            </button>
          </div>

          {/* What we will check — user job, not pipeline internals */}
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
            <h3 className="text-xs font-semibold text-white/80 mb-2">What we will check</h3>
            <ul className="space-y-1.5 text-[13px] text-white/55">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400/70 shrink-0 mt-0.5" />
                Pages AI systems can find and understand
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400/70 shrink-0 mt-0.5" />
                Citation-readiness signals and supporting evidence
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400/70 shrink-0 mt-0.5" />
                High-impact issues that may reduce visibility
              </li>
            </ul>
          </div>
        </form>
      )}

      {/* ── In-progress ─── */}
      {crawling && jobId && <CrawlProgress jobId={jobId} onDone={handleCrawlDone} />}

      {/* ── Report loading ─── */}
      {reportLoading && (
        <div className="flex items-center justify-center gap-3 py-12 text-white/50">
          <Spinner className="h-5 w-5" />
          <span className="text-sm">Building health report…</span>
        </div>
      )}

      {/* ── Health report ─── */}
      {report && !reportLoading && (
        <HealthReportView
          report={report}
          onBack={() => {
            setReport(null);
            setJobId(null);
            setCrawling(false);
            setError(null);
          }}
        />
      )}
    </div>
  );
}
