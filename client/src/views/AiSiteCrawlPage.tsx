import React, { useState, useCallback } from 'react';
import { TIER_LIMITS } from '@aivis/shared-types';
import { UrlInputWithPaste } from '../components/ui/UrlInputWithPaste.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import FeatureInstruction from '../components/FeatureInstruction.js';
import { NistRmfProfileCard } from '../components/NistRmfProfileCard.js';
import type { AiSiteCrawlResult, AiCrawlPage } from '../api.js';
import {
  Globe,
  ChevronDown,
  ChevronRight,
  Shield,
  Eye,
  Brain,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  Network,
  Zap,
  Lock,
  Sparkles,
  ListChecks,
  Wrench,
} from 'lucide-react';
import Spinner from '../components/Spinner.js';

/* ── Score helpers ────────────────────────────────────── */

function scoreColor(score: number) {
  if (score >= 65) return 'ui-accent-text-strong';
  if (score >= 40) return 'ui-accent-text-strong';
  return 'text-red-400';
}

function scoreBg(score: number) {
  if (score >= 65) return 'ui-accent-bg-soft ui-accent-border-soft';
  if (score >= 40) return 'ui-accent-bg-soft ui-accent-border-soft';
  return 'bg-red-500/10 border-red-500/20';
}

function scoreBar(score: number) {
  if (score >= 65) return 'ui-accent-bg-bar';
  if (score >= 40) return 'ui-accent-bg-bar';
  return 'bg-red-500';
}

function scoreWidthClass(score: number) {
  if (score >= 90) return 'w-full';
  if (score >= 80) return 'w-5/6';
  if (score >= 70) return 'w-4/5';
  if (score >= 60) return 'w-3/4';
  if (score >= 50) return 'w-2/3';
  if (score >= 40) return 'w-1/2';
  if (score >= 30) return 'w-2/5';
  if (score >= 20) return 'w-1/3';
  if (score >= 10) return 'w-1/4';
  return 'w-1/6';
}

/* ── Aggregate stat card ──────────────────────────────── */

function AggStat({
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

/* ── Per-page row ─────────────────────────────────────── */

function PageRow({ page }: { page: AiCrawlPage }) {
  const [open, setOpen] = useState(false);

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
          <p className="text-sm text-white truncate">{page.title || page.url}</p>
          <p className="text-[11px] text-white/40 truncate">{page.url}</p>
        </div>
        <span className="text-[10px] text-white/30 shrink-0">d{page.depth}</span>
        {page.status === 'error' ? (
          <span className="text-xs text-red-400 shrink-0">Error</span>
        ) : (
          <div className="flex items-center gap-3 shrink-0">
            {page.nist_profile_source === 'audit_cache' && (
              <Shield className="h-3.5 w-3.5 text-indigo-400" aria-label="NIST profile available" />
            )}
            <span className={`text-sm font-semibold ${scoreColor(page.visibility_score)}`}>
              {Math.round(page.visibility_score)}
            </span>
          </div>
        )}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/[0.06]">
          {page.error && <p className="text-xs text-red-400 mt-2">{page.error}</p>}

          <div className="flex flex-wrap gap-4 mt-2 text-[11px] text-white/50">
            {page.word_count > 0 && <span>Words: {page.word_count.toLocaleString()}</span>}
            <span>Links: {page.links_discovered}</span>
            {page.canonical_url && (
              <span className="truncate max-w-xs">Canonical: {page.canonical_url}</span>
            )}
            {page.scrape_method && <span>Method: {page.scrape_method}</span>}
          </div>

          <div
            className={`flex items-center gap-3 rounded p-2 border ${scoreBg(page.visibility_score)}`}
          >
            <div className="flex-1">
              <p className="text-xs text-white/50 mb-1">Visibility Score</p>
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div
                  className={`h-full ${scoreBar(page.visibility_score)} ${scoreWidthClass(page.visibility_score)} transition-all`}
                />
              </div>
            </div>
            <span className={`text-2xl font-bold ${scoreColor(page.visibility_score)}`}>
              {Math.round(page.visibility_score)}
            </span>
          </div>

          {page.issues.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">Issues</p>
              <div className="flex flex-wrap gap-1">
                {page.issues.map((issue) => (
                  <span
                    key={issue}
                    className="px-2 py-0.5 text-[10px] rounded bg-red-500/10 text-red-300 border border-red-500/20"
                  >
                    {issue}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div
              className={`flex items-center gap-3 rounded p-2 border ${scoreBg(page.visibility_score)}`}
            >
              <div className="flex-1">
                <p className="text-[10px] text-white/40 mb-1">
                  {page.nist_profile_source === 'audit_cache'
                    ? 'Cached audit score'
                    : 'Visibility score'}
                </p>
                <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${scoreBar(page.visibility_score)} ${scoreWidthClass(page.visibility_score)} transition-all`}
                  />
                </div>
              </div>
              <span className={`text-xl font-bold ${scoreColor(page.visibility_score)}`}>
                {Math.round(page.visibility_score)}
              </span>
            </div>
            {page.rule_score != null && (
              <div
                className={`flex items-center gap-3 rounded p-2 border ${scoreBg(page.rule_score)}`}
              >
                <div className="flex-1">
                  <p className="text-[10px] text-white/40 mb-1">Evidence score (live)</p>
                  <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${scoreBar(page.rule_score)} ${scoreWidthClass(page.rule_score)} transition-all`}
                    />
                  </div>
                </div>
                <span className={`text-xl font-bold ${scoreColor(page.rule_score)}`}>
                  {Math.round(page.rule_score)}
                </span>
              </div>
            )}
          </div>

          {page.top_failing_rules && page.top_failing_rules.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">
                Top failing rules
              </p>
              <div className="space-y-1">
                {page.top_failing_rules.map((rule) => (
                  <div key={rule} className="flex items-center gap-2 text-xs text-white/60">
                    <span className="text-red-400">✗</span>
                    <span>{rule}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {page.issues.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">SEO issues</p>
              <div className="flex flex-wrap gap-1">
                {page.issues.map((issue) => (
                  <span
                    key={issue}
                    className="px-2 py-0.5 text-[10px] rounded bg-red-500/10 text-red-300 border border-red-500/20"
                  >
                    {issue}
                  </span>
                ))}
              </div>
            </div>
          )}
          {page.nist_rmf_profile && (
            <div className="mt-2">
              <p className="text-[10px] uppercase tracking-wider text-white/30 mb-2">
                NIST Trust Profile
              </p>
              <NistRmfProfileCard
                profile={page.nist_rmf_profile as any}
                compact
                showFindings={false}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Result view ──────────────────────────────────────── */

function CrawlResult({ data, onReset }: { data: AiSiteCrawlResult; onReset: () => void }) {
  const { aggregate, discovery, budget, pages, navigation_graph } = data;
  const nistPages = pages.filter((p) => p.nist_profile_source === 'audit_cache');
  const errorPages = pages.filter((p) => p.status === 'error');
  const criticalPages = pages
    .filter((p) => p.visibility_score < 40)
    .sort((a, b) => a.visibility_score - b.visibility_score);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-white/50">
            {discovery.urls_analyzed} pages crawled · {Math.round(budget.elapsed_ms / 1000)}s
            elapsed
            {budget.timed_out && (
              <span className="ml-2 ui-accent-text-strong text-xs">(budget limit reached)</span>
            )}
          </p>
          <p className="text-xs text-white/30 mt-0.5">
            Discovery: {discovery.method_used} · {discovery.total_urls_discovered} discovered ·{' '}
            Tier: {budget.tier}
          </p>
        </div>
        <button
          onClick={onReset}
          className="text-sm text-white/40 hover:text-white transition-colors"
        >
          New crawl
        </button>
      </div>

      {/* Aggregate stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <AggStat label="Avg Visibility" value={`${aggregate.avg_visibility}%`} icon={Eye} />
        <AggStat
          label="Composite Trust"
          value={`${Math.round(aggregate.avg_composite_trustworthiness)}%`}
          icon={Shield}
        />
        <AggStat
          label="Transparency"
          value={`${Math.round(aggregate.avg_transparency)}%`}
          icon={Eye}
        />
        <AggStat
          label="Interpretability"
          value={`${Math.round(aggregate.avg_interpretability)}%`}
          icon={Brain}
        />
        <AggStat
          label="Reliability"
          value={`${Math.round(aggregate.avg_reliability)}%`}
          icon={CheckCircle2}
        />
        <AggStat
          label="NIST Profiled"
          value={`${nistPages.length}/${pages.length}`}
          icon={Shield}
        />
      </div>

      {/* Top remediations */}
      {aggregate.top_remediations.length > 0 && (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
            <Zap className="h-4 w-4 ui-accent-text-strong" />
            Top Remediation Actions
          </h2>
          <div className="space-y-2">
            {aggregate.top_remediations.map(({ action, count }) => (
              <div
                key={action}
                className="flex items-start gap-3 p-2.5 rounded ui-accent-bg-subtle border ui-accent-border-subtle"
              >
                <TrendingUp className="h-3.5 w-3.5 ui-accent-text-strong mt-0.5 shrink-0" />
                <p className="text-sm text-white/80 flex-1">{action}</p>
                <span className="text-xs text-white/30 shrink-0">{count}×</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Critical pages */}
      {criticalPages.length > 0 && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4">
          <h2 className="text-sm font-semibold text-red-300 flex items-center gap-2 mb-3">
            <AlertTriangle className="h-4 w-4" />
            Critical Pages (visibility &lt; 40)
          </h2>
          <div className="space-y-1">
            {criticalPages.slice(0, 8).map((p) => (
              <div
                key={p.url}
                className="flex items-center justify-between text-xs text-white/60 py-1 border-b border-white/[0.04] last:border-0"
              >
                <span className="truncate max-w-xs">{p.title || p.url}</span>
                <span className={`font-semibold ml-3 shrink-0 ${scoreColor(p.visibility_score)}`}>
                  {Math.round(p.visibility_score)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Nav graph summary */}
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-2">
          <Network className="h-4 w-4 text-cyan-400" />
          Navigation Graph
        </h2>
        <div className="flex flex-wrap gap-4 text-xs text-white/50">
          <span>
            Root: <span className="text-white/70">{navigation_graph.root}</span>
          </span>
          <span>
            Nodes: <span className="text-white/70">{navigation_graph.nodes.length}</span>
          </span>
          <span>
            Edges: <span className="text-white/70">{navigation_graph.edges.length}</span>
          </span>
          <span>
            Max depth: <span className="text-white/70">{navigation_graph.depth}</span>
          </span>
        </div>
      </div>

      {/* Per-page list */}
      {errorPages.length > 0 && (
        <p className="text-xs text-white/40">
          {errorPages.length} page{errorPages.length !== 1 ? 's' : ''} failed to crawl (shown in red
          below).
        </p>
      )}
      <div className="space-y-2">
        {pages.map((page) => (
          <PageRow key={page.url} page={page} />
        ))}
      </div>
    </div>
  );
}

/* ── Main page ────────────────────────────────────────── */

export default function AiSiteCrawlPage() {
  const limits = TIER_LIMITS.alignment;

  usePageMeta({
    title: 'AI Visibility Site Crawl',
    description:
      'Crawl your website for AI citation readiness and NIST AI RMF trust profiles across every page.',
    path: '/ai-site-crawl',
  });

  const [url, setUrl] = useState('');
  const [maxPages, setMaxPages] = useState(Math.min(30, limits.pagesPerScan ?? 30));
  const [maxDepth, setMaxDepth] = useState(2);
  const [discoveryMethod, setDiscoveryMethod] = useState<'sitemap' | 'navigation' | 'hybrid'>(
    'hybrid'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiSiteCrawlResult | null>(null);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!url.trim()) return;
      setResult(null);
      setLoading(false);
      setError(
        'Launch is temporarily disabled while QA, rollout hardening, and operator playbooks are finalized.'
      );
    },
    [url]
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-cyan-500/15 via-sky-500/10 to-transparent p-5">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-cyan-200/90 mb-2">
          <Sparkles className="h-3.5 w-3.5" />
          Public Preview
        </div>
        <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
          <Globe className="h-5 w-5 text-cyan-400" />
          AI Visibility Site Crawl
        </h1>
        <p className="text-sm text-white/50 mt-1">
          Multi-page citation-readiness pipeline is now publicly visible. Crawl execution is locked
          until final QA sign-off.
        </p>
        <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs text-amber-200">
          <Lock className="h-3.5 w-3.5" />
          Launch controls are disabled until further notice.
        </div>
      </div>

      <FeatureInstruction
        headline="How The Main Crawl System Works"
        steps={[
          'Discovery stage: URL inventory from sitemap, navigation links, and deep-path fallbacks.',
          'Queue stage: each URL becomes a page job with deterministic retry and stalled-page recovery.',
          'Scoring stage: evidence-led readiness scoring per page, with remediation-ready issue labels.',
          'Rollup stage: batch progress, low-score pages, top recurring issues, and operator-grade reporting.',
        ]}
        benefit="You can review the complete flow, controls, and expected outputs now, before launch enablement."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
          <p className="text-xs uppercase tracking-wider text-white/40 mb-2 flex items-center gap-2">
            <ListChecks className="h-3.5 w-3.5" />
            QA Checklist
          </p>
          <ul className="space-y-2 text-sm text-white/70">
            <li>Worker retry behavior validated across timeout and rate-limit scenarios.</li>
            <li>Discovery quality benchmarked against sitemap + nav parity expectations.</li>
            <li>Progress telemetry, rollups, and edge-case error messaging verified.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
          <p className="text-xs uppercase tracking-wider text-white/40 mb-2 flex items-center gap-2">
            <Wrench className="h-3.5 w-3.5" />
            Operator How-To
          </p>
          <ul className="space-y-2 text-sm text-white/70">
            <li>Set crawl root and select discovery mode based on site architecture.</li>
            <li>Tune max pages and depth against observed crawl budget and tier cap.</li>
            <li>Prioritize lowest pages first, then re-run to verify score recovery.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
          <p className="text-xs uppercase tracking-wider text-white/40 mb-2">Tier Planning</p>
          <div className="space-y-1 text-sm text-white/70">
            <p>Alignment cap: {TIER_LIMITS.alignment.pagesPerScan} pages</p>
            <p>Signal cap: {TIER_LIMITS.signal.pagesPerScan} pages</p>
            <p>Agency cap: {TIER_LIMITS.agency.pagesPerScan} pages</p>
          </div>
        </div>
      </div>

      {!result && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-4"
        >
          <div>
            <label htmlFor="ai-crawl-url" className="block text-xs text-white/50 mb-1.5">
              Root URL
            </label>
            <UrlInputWithPaste
              id="ai-crawl-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://yourdomain.com"
              required
              className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white placeholder:text-white/30 px-3 py-2 text-sm focus:outline-none focus:border-cyan-500/60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ai-crawl-max-pages" className="block text-xs text-white/50 mb-1.5">
                Max pages (tier max: {limits.pagesPerScan ?? 30})
              </label>
              <input
                id="ai-crawl-max-pages"
                type="number"
                min={1}
                max={limits.pagesPerScan ?? 30}
                value={maxPages}
                onChange={(e) =>
                  setMaxPages(Math.min(Number(e.target.value), limits.pagesPerScan ?? 30))
                }
                className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm focus:outline-none focus:border-cyan-500/60"
              />
            </div>
            <div>
              <label htmlFor="ai-crawl-max-depth" className="block text-xs text-white/50 mb-1.5">
                Max depth
              </label>
              <input
                id="ai-crawl-max-depth"
                type="number"
                min={1}
                max={4}
                value={maxDepth}
                onChange={(e) => setMaxDepth(Math.min(4, Math.max(1, Number(e.target.value))))}
                className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm focus:outline-none focus:border-cyan-500/60"
              />
            </div>
            <div>
              <label htmlFor="ai-crawl-discovery" className="block text-xs text-white/50 mb-1.5">
                Discovery method
              </label>
              <select
                id="ai-crawl-discovery"
                title="Discovery method"
                value={discoveryMethod}
                onChange={(e) =>
                  setDiscoveryMethod(e.target.value as 'sitemap' | 'navigation' | 'hybrid')
                }
                className="w-full rounded-lg bg-white/[0.04] border border-white/[0.08] text-white px-3 py-2 text-sm focus:outline-none focus:border-cyan-500/60"
              >
                <option value="hybrid">Hybrid (sitemap + nav)</option>
                <option value="sitemap">Sitemap only</option>
                <option value="navigation">Navigation links only</option>
              </select>
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-400 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled
            title="Temporarily disabled during final QA and rollout hardening"
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600/40 text-white/80 text-sm font-medium cursor-not-allowed border border-cyan-400/30"
          >
            <Lock className="h-4 w-4" />
            Start AI Site Crawl (Disabled)
          </button>
          <p className="text-xs text-white/40">
            This page is intentionally open for visibility and readiness review, while execution is
            held until launch authorization.
          </p>
        </form>
      )}

      {loading && !result && (
        <div className="flex flex-col items-center gap-3 py-12 text-white/50">
          <Spinner size="lg" />
          <p className="text-sm">Crawling pages and retrieving NIST profiles…</p>
        </div>
      )}

      {result && (
        <CrawlResult
          data={result}
          onReset={() => {
            setResult(null);
            setError(null);
          }}
        />
      )}
    </div>
  );
}
