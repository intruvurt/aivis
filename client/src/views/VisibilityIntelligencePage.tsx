import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  Gauge,
  Sparkles,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import Spinner from '../components/Spinner.js';
import UpgradeWall from '../components/UpgradeWall.js';
import { useAuthStore } from '../stores/authStore.js';
import { useEffectiveTheme } from '../stores/settingsStore.js';
import { API_URL } from '../config.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildWebPageSchema } from '../lib/seoSchema.js';
import { uiTierFromCanonical } from '@aivis/shared-types';
import {
  EMPTY_ANALYTICS_DATA,
  mapAnalyticsApiResponse,
  type AnalyticsData,
} from '../utils/analyticsUtils.js';
import { apiFetch } from '../utils/api.js';
import { hasPlanAccess } from '../utils/planAccess.js';
import {
  MetricExplainerList,
  ScoreBandChart,
  ScoreBarChart,
  ScoreTrendChart,
  type MetricExplainerItem,
} from '../components/charts/MetricCharts.js';

const PLATFORM_LABELS: Record<string, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  gemini: 'Gemini',
  google_ai: 'Google AI Overviews',
  grok: 'Grok',
};

const ANALYTICS_METRIC_EXPLAINERS: MetricExplainerItem[] = [
  {
    name: 'Visibility score',
    what: 'How ready your pages are to be found, read and quoted by AI answer engines, on a 0 to 100 scale. 70 or more is citation-ready.',
    how: 'The average of the most recent audit score of each page you have audited. Older audits of the same page are not counted twice.',
    source: 'Your own completed audits.',
  },
  {
    name: 'Weekly change',
    what: 'Whether your pages are getting better or worse this week.',
    how: 'For pages re-audited in the last 7 days, the latest score minus the score before it, averaged across those pages.',
    source: 'Pairs of audits of the same page.',
  },
  {
    name: 'Score trend',
    what: 'The direction of your scores over time, so you can see whether fixes are paying off.',
    how: 'Each point is the average score of the audits you ran on that day.',
    source: 'Every completed audit in your history.',
  },
  {
    name: 'Score distribution',
    what: 'How many of your pages sit in each score band, from not citation-ready to citation-ready.',
    how: 'The latest score of each page, counted into bands.',
    source: 'Your latest audit per page.',
  },
  {
    name: 'Average by category',
    what: 'Which scoring categories hold your score down, for example schema, headings, crawler access or content depth.',
    how: 'The mean of each category score across your audits. The shortest bars are your biggest opportunities.',
    source: 'Category grades stored with each audit.',
  },
  {
    name: 'Score by AI platform',
    what: 'How visible you are in each AI answer engine that was tested.',
    how: 'The average per-platform score across audits where that platform answered. Platforms that were not tested are left out, never filled in.',
    source: 'Live AI probes run during your audits.',
  },
  {
    name: 'AI mention rate',
    what: 'How often AI answers to relevant questions mention your brand at all. This is the mention inclusion rate.',
    how: 'AI answers that named you, divided by all AI answers tested in your latest audits.',
    source: 'Query probes recorded with your audits.',
  },
  {
    name: 'Score change on re-audited pages',
    what: 'The measured effect of your fixes.',
    how: 'For every page audited more than once, the latest score minus the first score, averaged.',
    source: 'Your first and latest audit of each page.',
  },
  {
    name: 'Fixes applied',
    what: 'How many Score Fix changes you approved or merged.',
    how: 'A count of Score Fix jobs in an approved or merged state.',
    source: 'Your Score Fix history.',
  },
];

const CHECK_LABELS: Record<string, string> = {
  schema: 'Missing or invalid schema markup',
  entity_clarity: 'Weak entity signaling and disambiguation',
  internal_link_health: 'Weak internal support graph',
  h1: 'Heading hierarchy inconsistency',
  indexability: 'Indexing and crawlability friction',
  robots: 'Crawler policy friction',
  canonical: 'Canonical alignment drift',
  title: 'Title intent ambiguity',
  meta_description: 'Meta description intent drift',
};

const NO_EVIDENCE = 'Insufficient validated evidence collected.';

function signedNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (rounded > 0) return `+${rounded}`;
  if (rounded < 0) return `${rounded}`;
  return '0';
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

function hostnameOf(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

export default function VisibilityIntelligencePage() {
  const navigate = useNavigate();
  const { token, user } = useAuthStore();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData>(EMPTY_ANALYTICS_DATA);

  const userTier = uiTierFromCanonical(user?.tier || 'observer');
  const hasAccess = hasPlanAccess(userTier, 'alignment');

  usePageMeta({
    title: 'How AI Sees You Right Now, Live View',
    description:
      'A live read on how AI understands your business right now, what models get right, what they miss, what is being fixed, and the measured impact so far.',
    path: '/analytics',
    structuredData: [
      buildWebPageSchema({
        path: '/analytics',
        name: 'Visibility Intelligence | Workspace',
        description:
          'AI visibility state, interpretation blockers, remediation activity and measured impact.',
      }),
    ],
  });

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        // This page renders the audit analytics shape (summary, score_history,
        // schema_insights, seo_diagnostics_summary, ...), which only
        // /api/analytics returns. The visibility-intelligence dashboard route
        // returns a different shape with no success/data envelope.
        // Every number on this page comes from the signed-in user's own audits.
        // Platform-wide public stats are not mixed in.
        const analyticsRes = await apiFetch(`${API_URL}/api/analytics?range=all`);

        if (analyticsRes.status === 401) {
          throw new Error('Session expired, please sign in again.');
        }
        if (!analyticsRes.ok) throw new Error('Could not load your audit analytics.');

        const nextAnalytics = mapAnalyticsApiResponse(await analyticsRes.json());

        if (cancelled) return;
        setAnalytics(nextAnalytics);
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Visibility data unavailable');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const { progress } = analytics;
  const visibilityScore = analytics.averageScore;
  const latestHost = hostnameOf(progress.latestUrl);

  const topIssues = useMemo(() => {
    const ranked = Object.entries(analytics.seoDiagnosticsSummary || {})
      .map(([key, counts]) => ({
        key,
        fail: Number(counts.fail || 0),
        warn: Number(counts.warn || 0),
      }))
      .filter((issue) => issue.fail > 0 || issue.warn > 0)
      .sort((a, b) => (b.fail === a.fail ? b.warn - a.warn : b.fail - a.fail))
      .slice(0, 3);

    return ranked.map((issue) => CHECK_LABELS[issue.key] || issue.key.replace(/_/g, ' '));
  }, [analytics.seoDiagnosticsSummary]);

  // Only platforms that actually reported a score are averaged.
  const platformAverage = useMemo(() => {
    const values = Object.values(analytics.platformAverages || {}).filter(
      (value) => typeof value === 'number' && Number.isFinite(value)
    ) as number[];
    if (!values.length) return null;
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  }, [analytics.platformAverages]);

  const confidence = useMemo(() => {
    if (analytics.totalAnalyses < 3 || platformAverage === null) return 'Low';
    if (analytics.schemaInsights.coveragePct >= 65 && platformAverage >= 55) return 'High';
    return 'Medium';
  }, [analytics.totalAnalyses, analytics.schemaInsights.coveragePct, platformAverage]);

  const aiSummary = useMemo(() => {
    if (analytics.urlsAudited === 0) return NO_EVIDENCE;
    const schemaCoverage = Math.round(analytics.schemaInsights.coveragePct || 0);
    if (schemaCoverage < 40) {
      return 'Your pages are read as informative but structurally under-specified, which suppresses citation trust and entity resolution confidence.';
    }
    if (platformAverage !== null && platformAverage >= 60) {
      return 'Your pages are read as a structurally coherent source, but remaining blocker clusters still cap citation probability in competitive prompts.';
    }
    return 'Your pages are read as partially reliable: content is parseable, but attribution confidence is reduced by weak schema and evidence continuity.';
  }, [analytics.urlsAudited, analytics.schemaInsights.coveragePct, platformAverage]);

  const citation = analytics.citationAndEvidence;
  const hasMentionEvidence = citation.queriesTestedTotal > 0;

  if (!hasAccess) {
    return (
      <UpgradeWall
        feature="Visibility Intelligence"
        requiredTier="alignment"
        description="Upgrade to Alignment to access visibility state diagnostics, AI perception analysis, and remediation activity intelligence."
      />
    );
  }

  if (loading) {
    return (
      <div
        className={`rounded-3xl p-10 text-center ${
          isLightTheme
            ? 'border border-slate-300/80 bg-white text-slate-700'
            : 'border border-white/10 bg-[#080a10]'
        }`}
      >
        <Spinner className="mx-auto mb-4" />
        <p className={`text-sm ${isLightTheme ? 'text-slate-600' : 'text-white/65'}`}>
          Loading visibility intelligence...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className={`rounded-3xl border p-8 flex flex-col items-center gap-4 text-center ${
          isLightTheme ? 'border-red-300/60 bg-red-50' : 'border-red-400/25 bg-red-500/8'
        }`}
      >
        <AlertTriangle className={`w-8 h-8 ${isLightTheme ? 'text-red-500' : 'text-red-400'}`} />
        <div>
          <p
            className={`font-semibold text-sm mb-1 ${isLightTheme ? 'text-red-700' : 'text-red-300'}`}
          >
            Analytics unavailable
          </p>
          <p className={`text-xs ${isLightTheme ? 'text-red-600/80' : 'text-red-400/80'}`}>
            {error}
          </p>
        </div>
        <button
          onClick={() => window.location.reload()}
          className={`text-xs px-4 py-1.5 rounded-full border transition-colors ${
            isLightTheme
              ? 'border-red-300 text-red-700 hover:bg-red-100'
              : 'border-red-400/40 text-red-300 hover:bg-red-500/10'
          }`}
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div
      className={`visibility-intelligence-page space-y-6 ${isLightTheme ? 'visibility-intelligence-page--light' : ''}`}
    >
      <section className="rounded-3xl border ui-accent-border-soft bg-[radial-gradient(120%_120%_at_50%_0%,rgba(16,185,129,0.18),rgba(5,8,14,0.95))] p-6 sm:p-8">
        <p className="text-[11px] uppercase tracking-[0.22em] ui-accent-text-soft">
          Visibility Intelligence
        </p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-black text-white">Your Visibility Health</h1>
        <p className="mt-2 max-w-3xl text-sm text-white/72">
          The platform measures visibility state, not vanity analytics. Every signal below traces to
          audit evidence, citation behavior, or an active corrective action path.
        </p>
      </section>

      <section className="rounded-3xl border border-white/12 bg-[#0a0d15] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-white/45">Visibility Score</p>
            <div className="mt-2 flex items-end gap-3">
              <span className="text-5xl font-black text-white tabular-nums">{visibilityScore}</span>
              {progress.weekScoreChange !== null && (
                <span className="mb-1 text-sm font-semibold ui-accent-text">
                  {signedNumber(progress.weekScoreChange)} this week
                </span>
              )}
            </div>
            <p className="mt-2 text-xs text-white/55">
              Average of the latest audit on each of your {formatCount(analytics.urlsAudited)}{' '}
              {analytics.urlsAudited === 1 ? 'page' : 'pages'}.
              {progress.weekScoreChange !== null &&
                ` Weekly change compares ${formatCount(progress.weekPagesCompared)} ${
                  progress.weekPagesCompared === 1 ? 'page' : 'pages'
                } re-audited in the last 7 days.`}
            </p>
            {latestHost && (
              <p className="mt-1 text-xs text-white/55">
                Latest audit: {latestHost} scored {analytics.latestScore}
              </p>
            )}
          </div>
          <div className="rounded-2xl border border-white/12 bg-black/25 px-4 py-3">
            <p className="text-[11px] uppercase tracking-[0.16em] text-white/45">
              North star status
            </p>
            <p className="mt-1 text-sm text-white/80">
              {visibilityScore >= 70
                ? 'Citation-ready baseline with targeted blockers'
                : 'Citation readiness below competitive threshold'}
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {topIssues.length ? (
            topIssues.map((issue) => (
              <div
                key={issue}
                className="rounded-xl border ui-accent-border-soft ui-accent-bg-soft p-3"
              >
                <p className="text-sm ui-accent-text-faint">{issue}</p>
              </div>
            ))
          ) : (
            <div className="rounded-xl border border-white/12 bg-white/5 p-3 sm:col-span-3">
              <p className="text-sm text-white/75">
                {analytics.urlsAudited === 0
                  ? NO_EVIDENCE
                  : 'No failing or warning checks across your latest audits.'}
              </p>
            </div>
          )}
        </div>
      </section>

      <section className="rounded-3xl border ui-accent-border-subtle bg-[linear-gradient(145deg,rgba(52,36,12,0.82),rgba(8,10,16,0.96))] p-6">
        <div className="flex items-center gap-2 ui-accent-text-soft">
          <Brain className="h-4 w-4" />
          <h2 className="text-lg font-bold">AI Interpretation Layer</h2>
        </div>
        <p className="mt-3 text-sm leading-7 text-white/78">{aiSummary}</p>
        <div className="mt-4 flex flex-wrap gap-3 text-xs">
          <span className="rounded-full border border-white/15 px-3 py-1 text-white/75">
            Confidence: {confidence}
          </span>
          <span className="rounded-full border border-white/15 px-3 py-1 text-white/75">
            Schema coverage: {Math.round(analytics.schemaInsights.coveragePct || 0)}%
          </span>
          <span className="rounded-full border border-white/15 px-3 py-1 text-white/75">
            Cross-model average:{' '}
            {platformAverage === null ? 'not measured yet' : `${platformAverage}/100`}
          </span>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border ui-accent-border-subtle ui-accent-bg-soft p-4">
          <div className="flex items-center gap-2 ui-accent-text-soft">
            <Wrench className="h-4 w-4" />
            <p className="text-xs uppercase tracking-[0.16em]">Fixes Applied</p>
          </div>
          <p className="mt-2 text-3xl font-black text-white tabular-nums">
            {progress.fixesApplied === null ? '–' : formatCount(progress.fixesApplied)}
          </p>
          <p className="mt-1 text-xs text-white/55">Score Fix changes you approved or merged</p>
        </article>
        <article className="rounded-2xl border ui-accent-border-subtle ui-accent-bg-soft p-4">
          <div className="flex items-center gap-2 ui-accent-text-soft">
            <Activity className="h-4 w-4" />
            <p className="text-xs uppercase tracking-[0.16em]">Audits Completed</p>
          </div>
          <p className="mt-2 text-3xl font-black text-white tabular-nums">
            {formatCount(analytics.totalAnalyses)}
          </p>
          <p className="mt-1 text-xs text-white/55">All time, across every page you audited</p>
        </article>
        <article className="rounded-2xl border ui-accent-border-subtle ui-accent-bg-soft p-4">
          <div className="flex items-center gap-2 ui-accent-text-soft">
            <Sparkles className="h-4 w-4" />
            <p className="text-xs uppercase tracking-[0.16em]">Re-audits</p>
          </div>
          <p className="mt-2 text-3xl font-black text-white tabular-nums">
            {formatCount(progress.repeatAudits)}
          </p>
          <p className="mt-1 text-xs text-white/55">Audits of a page you had audited before</p>
        </article>
      </section>

      <section className="rounded-3xl border border-white/12 bg-[linear-gradient(120deg,rgba(7,10,16,0.96),rgba(18,26,40,0.96))] p-6">
        <div className="flex items-center gap-2 text-white">
          <TrendingUp className="h-4 w-4 ui-accent-text" />
          <h2 className="text-lg font-bold">Measured Impact</h2>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-white/12 bg-white/5 p-4">
            <p className="text-xs uppercase tracking-[0.14em] text-white/50">
              Score change on re-audited pages
            </p>
            {progress.avgScoreChange === null ? (
              <p className="mt-2 text-sm text-white/70">{NO_EVIDENCE}</p>
            ) : (
              <>
                <p className="mt-2 text-3xl font-black ui-accent-text tabular-nums">
                  {signedNumber(progress.avgScoreChange)} pts
                </p>
                <p className="mt-1 text-xs text-white/55">
                  First vs latest audit on {formatCount(progress.pagesWithHistory)}{' '}
                  {progress.pagesWithHistory === 1 ? 'page' : 'pages'}:{' '}
                  {formatCount(progress.pagesImproved)} up, {formatCount(progress.pagesDeclined)}{' '}
                  down.
                </p>
              </>
            )}
          </div>
          <div className="rounded-2xl border border-white/12 bg-white/5 p-4">
            <p className="text-xs uppercase tracking-[0.14em] text-white/50">AI mention rate</p>
            {hasMentionEvidence ? (
              <>
                <p className="mt-2 text-3xl font-black ui-accent-text tabular-nums">
                  {citation.mentionRatePct}%
                </p>
                <p className="mt-1 text-xs text-white/55">
                  Mentioned in {formatCount(citation.mentionsFoundTotal)} of{' '}
                  {formatCount(citation.queriesTestedTotal)} AI answers tested in your latest
                  audits.
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-white/70">{NO_EVIDENCE}</p>
            )}
          </div>
        </div>
        <p className="mt-3 text-xs text-white/50">
          Both figures are measured from your own audit history. Nothing here is projected or
          estimated.
        </p>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-3xl border border-white/12 bg-[#0a0d15] p-6 lg:col-span-2">
          <h2 className="text-lg font-bold text-white">Score Trend</h2>
          <p className="mt-1 mb-4 text-xs text-white/55">
            Average audit score per day across your pages.
          </p>
          <ScoreTrendChart
            points={analytics.recentTrend.map((p) => ({
              date: p.date,
              value: p.avgScore,
              count: p.count,
            }))}
          />
        </article>
        <article className="rounded-3xl border border-white/12 bg-[#0a0d15] p-6">
          <h2 className="text-lg font-bold text-white">Average by Category</h2>
          <p className="mt-1 mb-4 text-xs text-white/55">
            Lowest first: these categories hold your score down most.
          </p>
          <ScoreBarChart
            items={[...analytics.categoryAverages]
              .map((c) => ({ label: c.category, value: c.avgScore }))
              .sort((a, b) => a.value - b.value)}
            emptyMessage={NO_EVIDENCE}
          />
        </article>
        <article className="rounded-3xl border border-white/12 bg-[#0a0d15] p-6">
          <h2 className="text-lg font-bold text-white">Pages by Score Band</h2>
          <p className="mt-1 mb-4 text-xs text-white/55">
            Latest score of each of your {formatCount(analytics.urlsAudited)}{' '}
            {analytics.urlsAudited === 1 ? 'page' : 'pages'}.
          </p>
          <ScoreBandChart
            items={analytics.scoreDistribution.map((d) => ({ bucket: d.bucket, count: d.count }))}
            total={analytics.scoreDistribution.reduce((sum, d) => sum + d.count, 0)}
            emptyMessage={NO_EVIDENCE}
          />
          <h3 className="mt-6 text-sm font-semibold text-white">Score by AI Platform</h3>
          <p className="mt-1 mb-3 text-xs text-white/55">Only platforms that answered are shown.</p>
          <ScoreBarChart
            color="#a78bfa"
            items={Object.entries(analytics.platformAverages || {})
              .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
              .map(([k, v]) => ({ label: PLATFORM_LABELS[k] || k, value: v as number }))}
            emptyMessage="Not measured yet."
          />
        </article>
      </section>

      <MetricExplainerList items={ANALYTICS_METRIC_EXPLAINERS} />

      <section className="rounded-3xl border border-white/12 bg-[#0a0d15] p-5">
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => navigate('/app/scan')}
            className="inline-flex items-center gap-2 rounded-xl border ui-accent-border-soft ui-accent-bg-soft px-4 py-2 text-sm font-semibold ui-accent-text-faint hover:bg-[color:var(--accent-bg-strong)]"
          >
            <Gauge className="h-4 w-4" /> Run new audit
          </button>
          <Link
            to="/app/score-fix"
            className="inline-flex items-center gap-2 rounded-xl border ui-accent-border-soft ui-accent-bg-soft px-4 py-2 text-sm font-semibold ui-accent-text-faint hover:bg-[color:var(--accent-bg-strong)]"
          >
            <CheckCircle2 className="h-4 w-4" /> Open Score Fix
          </Link>
          <Link
            to="/app/benchmarks"
            className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-4 py-2 text-sm font-semibold text-white/85 hover:bg-white/8"
          >
            <TrendingUp className="h-4 w-4" /> Compare against benchmarks
          </Link>
          <Link
            to="/methodology"
            className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-4 py-2 text-sm font-semibold text-white/85 hover:bg-white/8"
          >
            <Bot className="h-4 w-4" /> Review methodology
          </Link>
        </div>
        {analytics.totalAnalyses === 0 && (
          <div className="mt-4 rounded-xl border ui-accent-border-soft ui-accent-bg-soft p-3 text-sm ui-accent-text-faint">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              No audit history yet. Run your first scan to populate visibility intelligence.
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
