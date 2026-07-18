import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Info, Loader2, ExternalLink } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import apiFetch from '../utils/api.js';
import {
  buildBreadcrumbSchema,
  buildTechArticleSchema,
  buildFaqSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';

const PATH = '/research/ai-citation-patterns-2026';
const TITLE = 'Original Research: AI Citation Readiness Outcomes 2026';
const DESCRIPTION =
  'AiVIS Cite Ledger original dataset: real before/after visibility scores from completed remediation jobs, score distribution across audited sites, and the structural blockers that most often prevent AI citation. Methodology documented to OMB M-19-15 standards.';
const BASE_URL = 'https://aivis.biz';

// ─── Types (mirror server payloads) ───────────────────────────────────────────

interface IQAStat {
  value: number | string;
  unit: string;
  n: number;
  date_range: { from: string; to: string };
  methodology: string;
  confidence?: number;
}

interface FixOutcomeStudy {
  sample_n: number;
  pct_positive_delta: IQAStat;
  avg_improvement_points: IQAStat;
  pct_15plus_improvement: IQAStat;
  pct_30plus_improvement: IQAStat;
  median_days_to_result: IQAStat;
  before_distribution: Record<string, number>;
  after_distribution: Record<string, number>;
  examples: Array<{
    domain: string;
    score_before: number;
    score_after: number;
    delta: number;
    days_to_result: number;
  }>;
  latest_job_at: string | null;
  methodology: string;
}

interface BenchmarkData {
  total_audits: number;
  avg_score: number;
  median_score: number;
  distribution: Record<string, number>;
  category_averages: Array<{ label: string; avg_score: number; sample_count: number }>;
  methodology: string;
}

// Qualitative structural blockers — observational, NOT presented as measured percentages.
const STRUCTURAL_BLOCKERS = [
  {
    family: 'Definition queries',
    blocker: 'Entity ambiguity in opening blocks — brand not named in title, H1, or first 50 words',
    fix: 'State full brand + category + use case in the first paragraph',
  },
  {
    family: 'Comparison queries',
    blocker: 'Missing side-by-side claim framing — no explicit "X vs Y" structure',
    fix: 'Add comparison tables with named alternatives and concrete differences',
  },
  {
    family: 'Implementation queries',
    blocker: 'Weak step structure and sparse evidence anchors',
    fix: 'Use ordered steps; cite sources and dates inline',
  },
  {
    family: 'Proof / "is it real" queries',
    blocker: 'Insufficient methodology traceability — claims without sources',
    fix: 'Expose methodology, sample sizes, and dated evidence in visible copy + schema',
  },
] as const;

const RESEARCH_FAQ = [
  {
    question: 'What does this dataset measure?',
    answer:
      'It measures real visibility score changes from completed remediation jobs (before vs after a verified rescan), plus the score distribution across all audited sites. Every statistic is labelled with its sample size, date range, and computation method.',
  },
  {
    question: 'How is the data collected?',
    answer:
      'Scores come from the deterministic CITE LEDGER scoring engine applied to live page evidence. Before/after pairs require a completed ScoreFix job with a verified post-merge rescan. No projected or simulated values are included.',
  },
  {
    question: 'Can I cite this research?',
    answer:
      'Yes. The dataset is published with a schema.org/Dataset descriptor and methodology documented to OMB M-19-15 §3 standards for influential statistical information. A CSV export is available for independent verification.',
  },
];

// ─── Dataset schema (makes the page citable as a dataset) ─────────────────────

function buildDatasetSchema(study: FixOutcomeStudy | null, benchmarks: BenchmarkData | null) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': `${BASE_URL}${PATH}#dataset`,
    name: 'AiVIS Cite Ledger — AI Citation Readiness Outcomes 2026',
    description: DESCRIPTION,
    url: `${BASE_URL}${PATH}`,
    license: 'https://creativecommons.org/licenses/by/4.0/',
    creator: { '@type': 'Organization', name: 'AiVIS Cite Ledger', url: BASE_URL },
    isAccessibleForFree: true,
    keywords: [
      'AI citation readiness',
      'answer engine optimization',
      'visibility score',
      'before after remediation',
      'ChatGPT citation',
      'Perplexity citation',
    ],
    variableMeasured: [
      'Visibility score (0-100)',
      'score delta after remediation',
      'days to verified result',
      'score distribution across audited sites',
    ],
    measurementTechnique:
      'Deterministic evidence-based scoring across ten scoring families applied to live page DOM.',
    ...(benchmarks ? { size: `${benchmarks.total_audits} audited sites` } : {}),
    ...(study?.latest_job_at ? { dateModified: study.latest_job_at } : {}),
    distribution: [
      {
        '@type': 'DataDownload',
        encodingFormat: 'text/csv',
        contentUrl: `${BASE_URL}/api/public/fix-outcomes`,
      },
    ],
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function IQATip({ stat }: { stat: IQAStat }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-white/30 hover:text-white/60 ml-1"
        aria-label="Data quality info"
      >
        <Info className="h-3 w-3" />
      </button>
      {open && (
        <span className="absolute bottom-full left-0 z-50 mb-1 w-64 rounded-lg border border-white/15 bg-[#0d1321] p-2.5 text-[11px] leading-relaxed text-white/60">
          <strong className="text-white/80">n = {stat.n.toLocaleString()}</strong> ·{' '}
          {stat.date_range.from.slice(0, 10)} – {stat.date_range.to.slice(0, 10)}
          <br />
          {stat.methodology}
        </span>
      )}
    </span>
  );
}

function downloadCsv(study: FixOutcomeStudy) {
  const rows = [
    ['metric', 'value', 'unit', 'n', 'date_from', 'date_to'],
    [
      'pct_positive_delta',
      study.pct_positive_delta.value,
      study.pct_positive_delta.unit,
      study.pct_positive_delta.n,
      study.pct_positive_delta.date_range.from,
      study.pct_positive_delta.date_range.to,
    ],
    [
      'avg_improvement_points',
      study.avg_improvement_points.value,
      study.avg_improvement_points.unit,
      study.avg_improvement_points.n,
      study.avg_improvement_points.date_range.from,
      study.avg_improvement_points.date_range.to,
    ],
    [
      'pct_15plus_improvement',
      study.pct_15plus_improvement.value,
      study.pct_15plus_improvement.unit,
      study.pct_15plus_improvement.n,
      study.pct_15plus_improvement.date_range.from,
      study.pct_15plus_improvement.date_range.to,
    ],
    [
      'pct_30plus_improvement',
      study.pct_30plus_improvement.value,
      study.pct_30plus_improvement.unit,
      study.pct_30plus_improvement.n,
      study.pct_30plus_improvement.date_range.from,
      study.pct_30plus_improvement.date_range.to,
    ],
    [
      'median_days_to_result',
      study.median_days_to_result.value,
      study.median_days_to_result.unit,
      study.median_days_to_result.n,
      study.median_days_to_result.date_range.from,
      study.median_days_to_result.date_range.to,
    ],
  ];
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'aivis-citation-outcomes-2026.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function OriginalResearchCitationPatterns2026Page() {
  const [study, setStudy] = useState<FixOutcomeStudy | null>(null);
  const [benchmarks, setBenchmarks] = useState<BenchmarkData | null>(null);
  const [loading, setLoading] = useState(true);

  usePageMeta({
    title: TITLE,
    description: DESCRIPTION,
    path: PATH,
    structuredData: [
      buildTechArticleSchema({ title: TITLE, description: DESCRIPTION, path: PATH }),
      buildDatasetSchema(study, benchmarks),
      buildFaqSchema(RESEARCH_FAQ, { path: PATH }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Insights', path: '/insights' },
        { name: 'Original Research', path: PATH },
      ]),
      buildSharedProductSchema(),
    ],
  });

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [foRes, bmRes] = await Promise.all([
          apiFetch('/api/public/fix-outcomes'),
          apiFetch('/api/public/benchmarks'),
        ]);
        const [fo, bm] = await Promise.all([
          foRes.json().catch(() => ({})),
          bmRes.json().catch(() => ({})),
        ]);
        if (!mounted) return;
        if (fo?.study) setStudy(fo.study);
        if (bm?.benchmarks) setBenchmarks(bm.benchmarks);
      } catch {
        /* graceful */
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="text-white py-10">
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <header className="rounded-2xl border border-white/10 bg-charcoal p-7">
          <p className="text-xs uppercase tracking-widest text-cyan-300 mb-2">
            Original research · open dataset
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4">{TITLE}</h1>
          <p className="text-white/70 leading-relaxed">
            A live, evidence-backed dataset of real CITE LEDGER outcomes: how scores change after
            structural remediation, how the broader audited population is distributed, and the page
            structures that most often determine whether AI answer engines cite or skip a source.
          </p>
          <p className="mt-3 text-xs text-white/40">
            Every figure below carries its sample size and computation method.{' '}
            <a
              href="https://trumpwhitehouse.archives.gov/wp-content/uploads/2019/04/M-19-15.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-white/70"
            >
              Documented to OMB M-19-15 standards <ExternalLink className="inline h-3 w-3" />
            </a>
          </p>
        </header>

        {/* Real remediation outcomes */}
        <section className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-7">
          <div className="flex items-start justify-between mb-4">
            <h2 className="text-2xl font-bold">Measured remediation outcomes</h2>
            {study && (
              <button
                onClick={() => downloadCsv(study)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:text-white"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            )}
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-sm text-white/40">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading live dataset…
            </div>
          ) : study ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                {[
                  { label: 'Fixes that improved', stat: study.pct_positive_delta, suffix: '%' },
                  { label: 'Avg points gained', stat: study.avg_improvement_points, suffix: 'pts' },
                  { label: '15+ point lift', stat: study.pct_15plus_improvement, suffix: '%' },
                  {
                    label: 'Median days to result',
                    stat: study.median_days_to_result,
                    suffix: 'd',
                  },
                ].map(({ label, stat, suffix }) => (
                  <div
                    key={label}
                    className="rounded-xl border border-white/10 bg-white/[0.03] p-3"
                  >
                    <p className="text-[10px] uppercase tracking-wider text-white/40 flex items-center">
                      {label}
                      <IQATip stat={stat} />
                    </p>
                    <p className="mt-1 text-2xl font-extrabold text-emerald-300 tabular-nums">
                      {stat.value}
                      <span className="text-xs text-white/40 ml-0.5">{suffix}</span>
                    </p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-white/40">{study.methodology}</p>
            </>
          ) : (
            <p className="text-sm text-white/50">
              The measured-outcomes dataset becomes available once enough remediation jobs have
              completed verified rescans (minimum sample threshold not yet reached). The methodology
              and structural findings below stand independently.
            </p>
          )}
        </section>

        {/* Score distribution across audited population */}
        {benchmarks && benchmarks.total_audits > 0 && (
          <section className="rounded-2xl border border-white/10 bg-charcoal p-7">
            <h2 className="text-2xl font-bold mb-3">
              Score distribution across {benchmarks.total_audits.toLocaleString()} audited sites
            </h2>
            <p className="text-white/60 mb-4 text-sm">
              Platform median:{' '}
              <strong className="text-white/85">{benchmarks.median_score}/100</strong>. Most sites
              cluster below the citation-ready threshold (70+).
            </p>
            <div className="grid grid-cols-4 gap-3">
              {(['0-29', '30-49', '50-69', '70+'] as const).map((bucket, i) => {
                const count = benchmarks.distribution[bucket] ?? 0;
                const pct =
                  benchmarks.total_audits > 0
                    ? Math.round((count / benchmarks.total_audits) * 100)
                    : 0;
                const colors = ['#ff6b6b', '#ff9b6b', '#f4b860', '#22ff6e'];
                return (
                  <div
                    key={bucket}
                    className="rounded-xl border border-white/8 bg-white/[0.02] p-3 text-center"
                  >
                    <p className="text-xs font-medium" style={{ color: colors[i] }}>
                      {bucket}
                    </p>
                    <p
                      className="text-2xl font-extrabold tabular-nums mt-1"
                      style={{ color: colors[i] }}
                    >
                      {pct}%
                    </p>
                    <p className="text-[10px] text-white/35 mt-0.5">{count.toLocaleString()}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Structural blockers — qualitative, honestly labelled */}
        <section className="rounded-2xl border border-white/10 bg-charcoal p-7">
          <h2 className="text-2xl font-bold mb-1">Structural blockers by query family</h2>
          <p className="text-white/50 mb-4 text-sm">
            Observational findings from audit evidence — the recurring page structures that
            correlate with citation exclusion. Qualitative, not a controlled experiment.
          </p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm text-white/80 border border-white/10 rounded-lg overflow-hidden">
              <thead className="bg-white/5 text-left">
                <tr>
                  <th className="px-4 py-3">Query family</th>
                  <th className="px-4 py-3">Primary blocker</th>
                  <th className="px-4 py-3">Corrective action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {STRUCTURAL_BLOCKERS.map((row) => (
                  <tr key={row.family}>
                    <td className="px-4 py-3 font-semibold text-white">{row.family}</td>
                    <td className="px-4 py-3 text-white/70">{row.blocker}</td>
                    <td className="px-4 py-3 text-emerald-300/90">{row.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-7">
          <h2 className="text-xl font-bold mb-2">Run the same audit on your site</h2>
          <p className="text-white/75 mb-4">
            Every figure here comes from the same deterministic scoring engine that audits your
            pages. See where your site falls in the distribution above.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/scan"
              className="rounded-lg bg-[#22ff6e] px-5 py-2.5 text-sm font-bold text-black hover:opacity-90"
            >
              Run a free audit
            </Link>
            <Link
              to="/methodology"
              className="rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white/80 hover:text-white"
            >
              Read the methodology
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
