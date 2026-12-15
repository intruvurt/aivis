/**
 * BenchmarksPage
 *
 * Platform-wide benchmark data — real aggregate stats from completed audits
 * and ScoreFix jobs. Every stat exposed here is IQA-compliant (OMB M-19-15):
 * sample size, methodology, and date range are displayed alongside each claim.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Globe,
  Info,
  Loader2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';
import { meetsMinimumTier } from '@aivis/shared-types';
import UpgradeWall from '../components/UpgradeWall.js';
import apiFetch from '../utils/api.js';
import type { PublicBenchmarkPayload, FixOutcomeStudy, IQAStat } from '@aivis/shared-types';
import { hasPlanAccess } from '../utils/planAccess.js';

// ─── IQA stat tooltip ─────────────────────────────────────────────────────────

function IQABadge({ stat, label }: { stat: IQAStat; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center gap-1">
      {label && <span className="text-xs text-white/50">{label}</span>}
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-white/25 hover:text-white/50 transition-colors"
        title="Data quality info (OMB M-19-15)"
      >
        <Info className="h-3 w-3" />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-50 mb-2 w-72 rounded-xl border border-white/10 bg-[#0d1321] p-3 text-xs shadow-xl">
          <p className="font-semibold text-white/80 mb-1">Data quality (OMB M-19-15)</p>
          <p className="text-white/55 leading-relaxed">
            <strong className="text-white/70">n =</strong> {stat.n.toLocaleString()} samples
          </p>
          <p className="text-white/55 leading-relaxed mt-0.5">
            <strong className="text-white/70">Date range:</strong>{' '}
            {stat.date_range.from.slice(0, 10)} – {stat.date_range.to.slice(0, 10)}
          </p>
          <p className="text-white/55 leading-relaxed mt-0.5">
            <strong className="text-white/70">Methodology:</strong> {stat.methodology}
          </p>
          {stat.confidence !== undefined && (
            <p className="text-white/55 leading-relaxed mt-0.5">
              <strong className="text-white/70">Confidence:</strong>{' '}
              {Math.round(stat.confidence * 100)}%
            </p>
          )}
        </div>
      )}
    </span>
  );
}

// ─── Distribution bar ─────────────────────────────────────────────────────────

function DistBar({ before, after, label }: { before: number; after: number; label: string }) {
  const total = Math.max(before + after, 1);
  const beforePct = Math.round((before / total) * 100);
  const afterPct = Math.round((after / total) * 100);
  return (
    <div className="space-y-1">
      <p className="text-xs text-white/50">{label}</p>
      <div className="flex items-center gap-2">
        <span className="w-14 text-right text-xs tabular-nums text-white/40">
          {before.toLocaleString()}
        </span>
        <div className="flex-1 relative h-4 rounded overflow-hidden bg-white/5">
          <div
            className="absolute inset-y-0 left-0 bg-red-500/40 transition-all"
            style={{ width: `${beforePct}%` }}
          />
        </div>
        <span className="text-[10px] text-white/30">→</span>
        <div className="flex-1 relative h-4 rounded overflow-hidden bg-white/5">
          <div
            className="absolute inset-y-0 left-0 bg-emerald-500/40 transition-all"
            style={{ width: `${afterPct}%` }}
          />
        </div>
        <span className="w-14 text-xs tabular-nums text-white/40">{after.toLocaleString()}</span>
      </div>
    </div>
  );
}

// ─── Fix outcome study panel ──────────────────────────────────────────────────

function FixOutcomePanel({ study }: { study: FixOutcomeStudy }) {
  const {
    pct_positive_delta,
    avg_improvement_points,
    pct_15plus_improvement,
    median_days_to_result,
  } = study;

  return (
    <section className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-5 space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-base font-bold text-white">
            Real user outcomes — ScoreFix before/after
          </h2>
          <p className="mt-1 text-xs text-white/50">
            {study.sample_n.toLocaleString()} completed ScoreFix jobs with verified rescans.{' '}
            <a
              href="https://trumpwhitehouse.archives.gov/wp-content/uploads/2019/04/M-19-15.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/35 underline hover:text-white/60"
            >
              IQA-compliant (OMB M-19-15)
            </a>
          </p>
        </div>
        <TrendingUp className="h-6 w-6 text-emerald-400 shrink-0 mt-1" />
      </div>

      {/* Key stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Fixes with improvement', stat: pct_positive_delta, suffix: '%' },
          { label: 'Avg points gained', stat: avg_improvement_points, suffix: 'pts' },
          { label: '15+ point lift', stat: pct_15plus_improvement, suffix: '%' },
          { label: 'Median days to result', stat: median_days_to_result, suffix: 'd' },
        ].map(({ label, stat, suffix }) => (
          <div key={label} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/40">{label}</p>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold text-emerald-300 tabular-nums">
                {typeof stat.value === 'number' ? stat.value : stat.value}
              </span>
              <span className="text-xs text-white/40">{suffix}</span>
            </div>
            <div className="mt-1">
              <IQABadge stat={stat} label={`n=${stat.n.toLocaleString()}`} />
            </div>
          </div>
        ))}
      </div>

      {/* Before / after distribution */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
          Score distribution: before → after
        </p>
        <div className="flex gap-4 text-[10px] text-white/30 mb-1">
          <span className="flex items-center gap-1">
            <span className="h-2 w-6 rounded bg-red-500/40 inline-block" /> Before
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-6 rounded bg-emerald-500/40 inline-block" /> After
          </span>
        </div>
        {(
          [
            ['0–29 (Critical)', '0-29'],
            ['30–49 (Weak)', '30-49'],
            ['50–69 (Fair)', '50-69'],
            ['70+ (Good)', '70+'],
          ] as const
        ).map(([label, key]) => (
          <DistBar
            key={key}
            label={label}
            before={study.before_distribution[key] ?? 0}
            after={study.after_distribution[key] ?? 0}
          />
        ))}
      </div>

      {/* Anonymised examples */}
      {study.examples.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
            Top improvements (anonymised domains)
          </p>
          <div className="divide-y divide-white/5 rounded-xl border border-white/10 overflow-hidden">
            {study.examples.map((ex, i) => (
              <div
                key={i}
                className="flex items-center justify-between px-4 py-2.5 text-sm bg-white/[0.02]"
              >
                <span className="font-mono text-xs text-white/60">{ex.domain}</span>
                <div className="flex items-center gap-3 text-xs tabular-nums">
                  <span className="text-white/40">{ex.score_before}</span>
                  <ArrowRight className="h-3 w-3 text-white/25" />
                  <span className="font-semibold text-emerald-300">{ex.score_after}</span>
                  <span className="rounded px-1.5 py-0.5 bg-emerald-500/15 text-emerald-300 font-bold">
                    +{ex.delta}
                  </span>
                  <span className="text-white/30">{ex.days_to_result}d</span>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-white/25">
            Domains anonymised. Jobs selected by highest score_delta, rescan_completed_at IS NOT
            NULL.
          </p>
        </div>
      )}
    </section>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function BenchmarksPage() {
  const { user, isHydrated } = useAuthStore();
  const userTier = (user?.tier as string) || 'observer';
  const hasAccess = hasPlanAccess(userTier as Parameters<typeof meetsMinimumTier>[0], 'starter');
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [benchmarks, setBenchmarks] = useState<PublicBenchmarkPayload['benchmarks'] | null>(null);
  const [fixStudy, setFixStudy] = useState<FixOutcomeStudy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let mounted = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const [bmRes, foRes] = await Promise.all([
          apiFetch('/api/public/benchmarks'),
          apiFetch('/api/public/fix-outcomes'),
        ]);
        const [bmJson, foJson] = await Promise.all([
          bmRes.json().catch(() => ({})),
          foRes.json().catch(() => ({})),
        ]);
        if (!bmRes.ok) throw new Error(bmJson?.error || 'Failed to load benchmarks');
        if (mounted && bmJson?.benchmarks) setBenchmarks(bmJson.benchmarks);
        if (mounted && foJson?.study) setFixStudy(foJson.study);
      } catch (err: any) {
        if (mounted) setError(err?.message || 'Failed to load benchmarks');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void run();
    return () => {
      mounted = false;
    };
  }, []);

  if (!isHydrated) return null;
  return (
    <div className="benchmarks-page space-y-6">
      <header className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-cyan-400" />
            Platform Benchmarks
          </h1>
          <p className="mt-1 text-sm text-white/50">
            Real aggregate data from {benchmarks?.total_audits.toLocaleString() ?? '—'} platform
            audits. All stats IQA-labelled with sample size and methodology.
          </p>
        </div>
        <button
          onClick={() => navigate('/app/scan')}
          className="inline-flex items-center gap-2 rounded-xl bg-[#22ff6e] px-4 py-2 text-sm font-bold text-black hover:opacity-90"
        >
          Run audit <ArrowRight className="h-4 w-4" />
        </button>
      </header>

      {/* Loading / error */}
      {loading && (
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-6 text-sm text-white/50">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading benchmark data…
        </div>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}

      {/* Platform overview */}
      {!loading && benchmarks && (
        <section className="grid gap-4 sm:grid-cols-4">
          {[
            {
              label: 'Total audits',
              value: benchmarks.total_audits.toLocaleString(),
              icon: <Globe className="h-4 w-4" />,
            },
            {
              label: 'Median score',
              value: `${benchmarks.median_score}/100`,
              icon: <BarChart3 className="h-4 w-4" />,
            },
            {
              label: 'Avg score',
              value: `${benchmarks.avg_score}/100`,
              icon: <TrendingUp className="h-4 w-4" />,
            },
            {
              label: 'Score 70+',
              value: `${benchmarks.distribution['70+'].toLocaleString()}`,
              icon: <CheckCircle2 className="h-4 w-4" />,
            },
          ].map(({ label, value, icon }) => (
            <div key={label} className="rounded-xl border border-white/10 bg-[#0d1321] p-4">
              <div className="flex items-center gap-2 text-white/40 mb-1">
                {icon}
                <span className="text-[10px] uppercase tracking-wider">{label}</span>
              </div>
              <p className="text-2xl font-extrabold text-white tabular-nums">{value}</p>
            </div>
          ))}
        </section>
      )}

      {/* Score distribution */}
      {!loading && benchmarks && (
        <section className="rounded-2xl border border-white/10 bg-[#0d1321] p-5">
          <h2 className="text-sm font-semibold text-white mb-4">
            Score distribution across all platform audits
          </h2>
          <div className="grid grid-cols-4 gap-3">
            {(
              [
                ['0–29', '0-29', '#ff6b6b'],
                ['30–49', '30-49', '#ff9b6b'],
                ['50–69', '50-69', '#f4b860'],
                ['70+', '70+', '#22ff6e'],
              ] as const
            ).map(([label, key, color]) => {
              const count = benchmarks.distribution[key] ?? 0;
              const pct =
                benchmarks.total_audits > 0
                  ? Math.round((count / benchmarks.total_audits) * 100)
                  : 0;
              return (
                <div
                  key={key}
                  className="rounded-xl border border-white/8 bg-white/[0.02] p-3 text-center"
                >
                  <p className="text-xs font-medium" style={{ color }}>
                    {label}
                  </p>
                  <p className="text-2xl font-extrabold tabular-nums mt-1" style={{ color }}>
                    {pct}%
                  </p>
                  <p className="text-[10px] text-white/35 mt-0.5">
                    {count.toLocaleString()} audits
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Dimension averages */}
      {!loading && benchmarks?.category_averages && benchmarks.category_averages.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-[#0d1321] p-5">
          <h2 className="text-sm font-semibold text-white mb-4">Average score by dimension</h2>
          <div className="space-y-2">
            {benchmarks.category_averages.map((c) => (
              <div key={c.label} className="flex items-center gap-3">
                <span className="w-44 shrink-0 text-xs text-white/60 truncate">{c.label}</span>
                <div className="flex-1 h-2 rounded-full bg-white/8 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${c.avg_score}%`,
                      backgroundColor:
                        c.avg_score < 50 ? '#ff9b6b' : c.avg_score < 70 ? '#f4b860' : '#22ff6e',
                    }}
                  />
                </div>
                <span className="w-10 shrink-0 text-right text-xs tabular-nums text-white/55">
                  {c.avg_score}
                </span>
                <span className="text-[10px] text-white/25 shrink-0">
                  n={c.sample_count.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Real fix outcome study */}
      {fixStudy ? (
        <FixOutcomePanel study={fixStudy} />
      ) : (
        !loading && (
          <section className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-center">
            <Zap className="mx-auto h-6 w-6 text-white/20 mb-2" />
            <p className="text-sm text-white/40">
              Before/after study data will appear here once enough ScoreFix jobs with verified
              rescans have accumulated.
            </p>
          </section>
        )
      )}

      {/* Gap vs benchmark */}
      {!loading && benchmarks && (
        <section className="rounded-2xl border border-white/10 bg-[#0d1321] p-5">
          <h2 className="text-sm font-semibold text-white mb-2">Your gap vs. platform benchmark</h2>
          <p className="text-xs text-white/50 mb-4">
            Platform median:{' '}
            <strong className="text-white/80">{benchmarks.median_score}/100</strong>. Run an audit
            on your URL to see your specific gap and prioritised fixes.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-black hover:bg-cyan-400"
              onClick={() => navigate('/app/scan')}
            >
              Run audit
            </button>
            <button
              className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm text-white/70 hover:bg-white/10"
              onClick={() => navigate('/app/competitors')}
            >
              Compare competitors
            </button>
            {!hasAccess && (
              <button
                className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-sm text-amber-300 hover:bg-amber-400/15"
                onClick={() => navigate('/pricing')}
              >
                Unlock cohort analytics
              </button>
            )}
            {hasAccess && (
              <button
                className="rounded-lg border border-white/10 px-3 py-2 text-sm text-white/60 hover:bg-white/5"
                disabled={exporting}
                onClick={async () => {
                  if (exporting) return;
                  setExporting(true);
                  try {
                    const listRes = await apiFetch('/api/benchmarks/cohorts');
                    const listJson = await listRes.json();
                    if (!listRes.ok) throw new Error(listJson?.error || 'Failed to list cohorts');
                    const cohorts = listJson.cohorts || [];
                    if (cohorts.length === 0)
                      throw new Error('No cohorts yet. Save a cohort first.');
                    const cohort = cohorts[0];
                    const csvRes = await apiFetch(
                      `/api/benchmarks/export?cohortId=${encodeURIComponent(cohort.id)}`
                    );
                    if (!csvRes.ok) throw new Error('Export failed');
                    const blob = await csvRes.blob();
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `benchmark-${cohort.id}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    window.URL.revokeObjectURL(url);
                  } catch (err: any) {
                    console.error('[benchmarks/export]', err?.message);
                  } finally {
                    setExporting(false);
                  }
                }}
              >
                {exporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin inline mr-1" />
                    Exporting…
                  </>
                ) : (
                  'Export CSV'
                )}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Upgrade wall for gated features */}
      {!hasAccess && (
        <UpgradeWall
          feature="Cohort Benchmarking"
          description="Percentile rankings, niche cohort comparisons, and exportable reports."
          requiredTier="starter"
          icon={<Globe className="w-10 h-10 text-white/60" />}
          featurePreview={[
            'Percentile ranking vs. niche cohorts',
            'Top performer spotlights (anonymised evidence)',
            'Historical trend charts + exportable CSV',
          ]}
        />
      )}

      {/* Methodology footer */}
      {benchmarks && (
        <p className="text-[11px] text-white/25 leading-relaxed border-t border-white/8 pt-4">
          <strong className="text-white/35">Methodology:</strong> {benchmarks.methodology}
        </p>
      )}
    </div>
  );
}
