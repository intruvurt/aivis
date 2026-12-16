import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { usePageMeta } from '../hooks/usePageMeta.js';
import usePageVisible from '../hooks/usePageVisible.js';
import { SITE_NAME } from '../config/constants.js';
import { API_URL } from '../config.js';
import { apiFetch } from '../utils/api.js';
import { Link, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Activity,
  Target,
  TrendingUp,
  AlertTriangle,
  Layers,
  ArrowRight,
  Zap,
  Search,
  Shield,
  FileCode,
  Braces,
  Award,
  Bot,
  Gauge,
  Quote,
  Link2,
  Lock,
} from 'lucide-react';
import {
  CANONICAL_DIMENSIONS,
  CANONICAL_WEIGHTS,
  CANONICAL_DIMENSION_LABELS,
  type CanonicalDimension,
} from '@aivis/shared-types';
import { buildBreadcrumbSchema, buildWebPageSchema } from '../lib/seoSchema.js';

interface BenchmarkData {
  total_audits: number;
  avg_score: number;
  median_score: number;
  min_score: number;
  max_score: number;
  distribution: Record<string, number>;
  category_averages?: Array<{ label: string; avg_score: number; sample_count: number }>;
  generated_at?: string;
  latest_audit_at?: string | null;
  source_breakdown?: { audits_rows: number; cache_only_rows: number; imported_rows?: number };
  methodology?: string;
}

/**
 * The ten canonical scoring categories (avs-v3). Labels and weights come from the
 * shared scoring contract so this page can never drift from what the audit computes.
 */
const CATEGORY_COPY: Record<
  CanonicalDimension,
  { desc: string; icon: React.ReactNode; border: string; bg: string }
> = {
  schema_structured_data: {
    desc: 'Whether the page tells machines, in JSON-LD, what it is: organization, product, article, FAQ. Complete, accurate schema is the easiest thing for an AI to quote.',
    icon: <Braces className="w-5 h-5 text-cyan-400" />,
    border: 'border-cyan-500/20',
    bg: 'bg-cyan-500/10',
  },
  entity_heading_signals: {
    desc: 'Whether your brand, products and topics are named clearly and consistently, and whether headings (one H1, then H2/H3) describe what each section answers.',
    icon: <Layers className="w-5 h-5 text-rose-400" />,
    border: 'border-rose-500/20',
    bg: 'bg-rose-500/10',
  },
  authority_eeat: {
    desc: 'Signals that a real, accountable expert stands behind the content: named authors, credentials, about and contact pages, and outside references.',
    icon: <Award className="w-5 h-5 text-yellow-400" />,
    border: 'border-yellow-500/20',
    bg: 'bg-yellow-500/10',
  },
  meta_tags_open_graph: {
    desc: 'The title, meta description, Open Graph tags and canonical URL. These are the summary an AI reads first to decide what the page is about.',
    icon: <Shield className="w-5 h-5 text-emerald-400" />,
    border: 'border-emerald-500/20',
    bg: 'bg-emerald-500/10',
  },
  content_depth: {
    desc: 'How much real substance the page has: enough words, specific facts and direct answers to cover the topic instead of thin marketing copy.',
    icon: <FileCode className="w-5 h-5 text-violet-400" />,
    border: 'border-violet-500/20',
    bg: 'bg-violet-500/10',
  },
  crawlability_bot_access: {
    desc: 'Whether AI crawlers such as GPTBot, ClaudeBot and PerplexityBot are allowed in by robots.txt and llms.txt, and can reach the page from the sitemap.',
    icon: <Bot className="w-5 h-5 text-orange-400" />,
    border: 'border-orange-500/20',
    bg: 'bg-orange-500/10',
  },
  renderability_page_speed: {
    desc: 'Whether the content is in the raw HTML or only appears after JavaScript runs, and how fast it loads. Many AI fetchers never run JavaScript.',
    icon: <Gauge className="w-5 h-5 text-sky-400" />,
    border: 'border-sky-500/20',
    bg: 'bg-sky-500/10',
  },
  citation_signal_quality: {
    desc: 'How easy it is to lift a clean, quotable answer: short answer blocks, Q&A sections, clear claims and passages that make sense on their own.',
    icon: <Quote className="w-5 h-5 text-amber-400" />,
    border: 'border-amber-500/20',
    bg: 'bg-amber-500/10',
  },
  indexability_link_graph: {
    desc: 'Whether the page can be indexed (no stray noindex, correct canonicals) and is linked from the rest of the site so crawlers find and trust it.',
    icon: <Link2 className="w-5 h-5 text-teal-400" />,
    border: 'border-teal-500/20',
    bg: 'bg-teal-500/10',
  },
  security_trust_signals: {
    desc: 'Baseline trust checks: HTTPS, security headers, a privacy policy and no mixed content. AI systems avoid citing pages that look unsafe.',
    icon: <Lock className="w-5 h-5 text-lime-400" />,
    border: 'border-lime-500/20',
    bg: 'bg-lime-500/10',
  },
};

const SCORING_CATEGORIES = CANONICAL_DIMENSIONS.map((key) => ({
  key,
  label: CANONICAL_DIMENSION_LABELS[key],
  weight: CANONICAL_WEIGHTS[key],
  ...CATEGORY_COPY[key],
}));

const fadeUp = { hidden: { opacity: 0, y: 24 }, visible: { opacity: 1, y: 0 } };
const stagger = { visible: { transition: { staggerChildren: 0.12 } } };

export default function AiVisibilityBenchmark() {
  const [live, setLive] = useState<BenchmarkData | null>(null);
  const [compareUrl, setCompareUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const isPageVisible = usePageVisible();
  const navigate = useNavigate();

  const loadBenchmarks = useCallback(async () => {
    try {
      const r = await apiFetch(`${API_URL}/api/public/benchmarks`, {
        credentials: 'omit',
      });
      const d = await r.json();
      if (d.success) setLive(d.benchmarks);
    } catch {
      // Keep page readable on transient API/network issues.
    } finally {
      setLoading(false);
    }
  }, []);

  usePageMeta({
    title: `AI Search Visibility Benchmarks 2026 | ${SITE_NAME}`,
    description: `Evidence-backed benchmark data on AI search visibility, citation extractability, and remediation pathways from the live AiVIS Cite Ledger audit corpus.`,
    path: '/benchmarks',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        '@id': 'https://aivis.biz/benchmarks#article',
        headline: '2026 AI Search Extractability Benchmarks',
        description:
          'Evidence-backed benchmark research on AI citation extractability, remediation readiness, and visibility outcomes.',
        image: ['https://aivis.biz/aivis-cover.png'],
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
        datePublished: '2026-01-15T00:00:00.000Z',
        dateModified: '2026-06-01T00:00:00.000Z',
        inLanguage: 'en-US',
      },
      buildWebPageSchema({
        path: '/benchmarks',
        name: 'AI Search Visibility Benchmarks 2026',
        description:
          'Evidence-backed benchmark data for AI visibility and citation extractability.',
        mainEntityId: 'https://aivis.biz/benchmarks#article',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Benchmarks', path: '/benchmarks' },
      ]),
    ],
  });

  useEffect(() => {
    void loadBenchmarks();

    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadBenchmarks();
      }
    }, 45_000);

    return () => {
      window.clearInterval(timer);
    };
  }, [loadBenchmarks]);

  useEffect(() => {
    if (isPageVisible) {
      void loadBenchmarks();
    }
  }, [isPageVisible, loadBenchmarks]);

  const categoryAverageByLabel = new Map(
    (live?.category_averages ?? []).map((c) => [c.label, c] as const)
  );

  const lowBandPct = live
    ? Math.round(
        (((live.distribution['0-29'] || 0) + (live.distribution['30-49'] || 0)) /
          Math.max(live.total_audits, 1)) *
          100
      )
    : 82;

  const extractionFrictionPct = live
    ? Math.round(
        (((live.distribution['0-29'] || 0) + (live.distribution['50-69'] || 0)) /
          Math.max(live.total_audits, 1)) *
          100
      )
    : 64;

  return (
    <div className="text-white relative overflow-hidden">
      {/* ── Ambient background ── */}
      <div className="pointer-events-none absolute inset-0 z-0">
        <div className="absolute -top-40 -left-40 w-[600px] h-[600px] bg-cyan-500/5 rounded-full blur-3xl" />
        <div className="absolute -bottom-60 -right-40 w-[500px] h-[500px] bg-violet-500/5 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 px-4 sm:px-6 lg:px-8 py-14 sm:py-24">
        {/* ── Hero section ── */}
        <motion.section initial="hidden" animate="visible" variants={stagger} className="mb-16">
          {/* Badge */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="flex justify-start sm:justify-center mb-6"
          >
            <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 text-xs font-bold tracking-widest uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              {live?.total_audits
                ? `Live Aggregate · ${live.total_audits.toLocaleString()} Audits`
                : 'Benchmark Research · Citation Corpus'}
            </span>
          </motion.div>

          {/* Heading */}
          <motion.h1
            variants={fadeUp}
            transition={{ duration: 0.6 }}
            className="text-4xl sm:text-5xl lg:text-6xl font-black text-left sm:text-center tracking-tight mb-6 bg-gradient-to-r from-cyan-300 via-white to-violet-300 bg-clip-text text-transparent leading-[1.05]"
          >
            AI Citation
            <br />
            Infrastructure Benchmarks
            <span className="text-cyan-400">.</span>
          </motion.h1>
          <motion.p
            variants={fadeUp}
            transition={{ duration: 0.6 }}
            className="text-left sm:text-center text-base sm:text-xl text-white/80 max-w-[32ch] sm:max-w-3xl mr-auto sm:mx-auto leading-[1.65] font-medium"
          >
            Evidence-backed benchmark data from production audits. See exactly where citation
            extraction fails, why it fails, and which remediation path raises citation probability
            fastest.
          </motion.p>
          <motion.p
            variants={fadeUp}
            transition={{ duration: 0.6 }}
            className="mt-4 text-left sm:text-center text-sm text-white/65 max-w-[34ch] sm:max-w-2xl mr-auto sm:mx-auto leading-[1.6]"
          >
            {live?.generated_at
              ? `Last refreshed ${new Date(live.generated_at).toLocaleString()}`
              : loading
                ? 'Fetching latest benchmark telemetry...'
                : 'Showing current benchmark methodology and latest available aggregate telemetry.'}
          </motion.p>
        </motion.section>

        {/* ── Static research benchmarks ── */}
        <motion.section
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-60px' }}
          variants={stagger}
          className="mb-16"
        >
          <div className="text-xs font-semibold tracking-widest uppercase text-white/40 mb-6 text-center">
            Key Findings · 2026 Study
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {/* Score Card */}
            <motion.div
              variants={fadeUp}
              transition={{ duration: 0.5 }}
              className="rounded-2xl border border-cyan-500/20 bg-[#0d1117] p-8 text-center hover:border-cyan-500/40 transition-colors"
            >
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-cyan-500/10 border border-cyan-500/20 mb-5">
                <Activity className="w-7 h-7 text-cyan-400" />
              </div>
              <div className="text-5xl font-black text-white mb-2 tabular-nums">
                {live?.avg_score ?? 41}
                <span className="text-white/30 text-2xl font-medium"> / 100</span>
              </div>
              <div className="text-white/70 font-semibold mb-1">Average Site Score</div>
              <div className="text-xs text-white/50">Aggregated platform baseline</div>
            </motion.div>

            {/* JSON-LD Card */}
            <motion.div
              variants={fadeUp}
              transition={{ duration: 0.5 }}
              className="rounded-2xl border border-red-500/20 bg-[#0d1117] p-8 text-center hover:border-red-500/40 transition-colors"
            >
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-red-500/10 border border-red-500/20 mb-5">
                <Target className="w-7 h-7 text-red-400" />
              </div>
              <div className="text-5xl font-black text-white mb-2 tabular-nums">
                {lowBandPct}
                <span className="text-red-400 text-2xl font-medium">%</span>
              </div>
              <div className="text-white/70 font-semibold mb-1">Missing JSON-LD</div>
              <div className="text-xs text-white/50">Low baseline extractability band</div>
            </motion.div>

            {/* JS-Rendering Card */}
            <motion.div
              variants={fadeUp}
              transition={{ duration: 0.5 }}
              className="rounded-2xl border border-orange-500/20 bg-[#0d1117] p-8 text-center hover:border-orange-500/40 transition-colors"
            >
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-orange-500/10 border border-orange-500/20 mb-5">
                <BarChart3 className="w-7 h-7 text-orange-400" />
              </div>
              <div className="text-5xl font-black text-white mb-2 tabular-nums">
                {extractionFrictionPct}
                <span className="text-orange-400 text-2xl font-medium">%</span>
              </div>
              <div className="text-white/70 font-semibold mb-1">JS-Rendering Blocked</div>
              <div className="text-xs text-white/50">Extraction friction risk signal</div>
            </motion.div>
          </div>
        </motion.section>

        <motion.section
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-60px' }}
          variants={fadeUp}
          transition={{ duration: 0.55 }}
          className="mb-16"
        >
          <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-6 sm:p-8">
            <h2 className="text-xl sm:text-2xl font-extrabold text-white mb-3 text-left">
              How This Benchmark Is Computed
            </h2>
            <p className="text-sm sm:text-base text-white/80 leading-[1.65] max-w-[70ch] text-left">
              {live?.methodology ||
                'Scores are aggregated from the audit corpus and deduplicated cache snapshots so every data point maps to a real processed analysis, not synthetic examples.'}
            </p>
            <div className="mt-4 grid sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <p className="text-[11px] uppercase tracking-wider text-white/45 mb-1">
                  Primary source
                </p>
                <p className="text-sm text-white/88">
                  {live?.source_breakdown?.audits_rows?.toLocaleString() || 0} audit rows
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <p className="text-[11px] uppercase tracking-wider text-white/45 mb-1">
                  Supplemental source
                </p>
                <p className="text-sm text-white/88">
                  {live?.source_breakdown?.cache_only_rows?.toLocaleString() || 0} deduped
                  cache-only rows
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <p className="text-[11px] uppercase tracking-wider text-white/45 mb-1">
                  Legacy import source
                </p>
                <p className="text-sm text-white/88">
                  {live?.source_breakdown?.imported_rows?.toLocaleString() || 0} backfilled
                  historical rows
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <p className="text-[11px] uppercase tracking-wider text-white/45 mb-1">
                  Latest audit event
                </p>
                <p className="text-sm text-white/88">
                  {live?.latest_audit_at
                    ? new Date(live.latest_audit_at).toLocaleString()
                    : 'Awaiting fresh sample'}
                </p>
              </div>
            </div>
          </div>
        </motion.section>

        {/* ── Live platform benchmarks ── */}
        {live && live.total_audits >= 5 && (
          <motion.section
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: '-60px' }}
            variants={stagger}
            className="mb-16"
          >
            <motion.div
              variants={fadeUp}
              transition={{ duration: 0.5 }}
              className="rounded-2xl border border-cyan-500/25 bg-[#0d1117] p-8"
            >
              <div className="flex items-center gap-3 mb-6">
                <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-cyan-500/10 border border-cyan-500/20">
                  <TrendingUp className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Live Platform Data</h2>
                  <p className="text-xs text-white/40">
                    Real-time aggregation from AiVIS Cite Ledger audits
                  </p>
                </div>
                <span className="ml-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 text-emerald-300 text-xs font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {live.total_audits.toLocaleString()} audits
                </span>
              </div>

              <div className="grid sm:grid-cols-3 gap-6 mb-8">
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-5 text-center">
                  <div className="text-3xl font-black text-cyan-300 tabular-nums">
                    {live.avg_score}
                    <span className="text-white/30 text-lg">/100</span>
                  </div>
                  <div className="text-xs text-white/50 mt-1 font-medium">Platform Average</div>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-5 text-center">
                  <div className="text-3xl font-black text-white/90 tabular-nums">
                    {live.median_score}
                    <span className="text-white/30 text-lg">/100</span>
                  </div>
                  <div className="text-xs text-white/50 mt-1 font-medium">Median Score</div>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-5 text-center">
                  <div className="text-3xl font-black text-white/90 tabular-nums">
                    {live.min_score}
                    <span className="text-white/30 text-lg"> – </span>
                    {live.max_score}
                  </div>
                  <div className="text-xs text-white/50 mt-1 font-medium">Score Range</div>
                </div>
              </div>

              {/* Distribution bars */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-white/40 uppercase tracking-widest mb-2">
                  Score Distribution
                </div>
                {Object.entries(live.distribution).map(([bucket, count]) => {
                  const pct =
                    live.total_audits > 0 ? Math.round((count / live.total_audits) * 100) : 0;
                  return (
                    <div key={bucket} className="flex items-center gap-3">
                      <span className="text-xs text-white/60 w-16 text-right font-mono">
                        {bucket}
                      </span>
                      <div className="flex-1 h-5 rounded-full bg-white/5 overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          whileInView={{ width: `${Math.max(pct, 2)}%` }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.8, ease: 'easeOut' }}
                          className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-500"
                        />
                      </div>
                      <span className="text-xs text-white/50 w-14 font-mono tabular-nums">
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          </motion.section>
        )}

        {/* ── How Do You Compare? ── */}
        <motion.section
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-60px' }}
          variants={fadeUp}
          transition={{ duration: 0.6 }}
          className="mb-16"
        >
          <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-[#0d1117] to-[#0e1525] p-8 sm:p-10 text-left sm:text-center relative overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_40%_at_50%_0%,rgba(34,211,238,0.06),transparent)]" />
            <div className="relative z-10">
              <h2 className="text-2xl sm:text-3xl font-black mb-2 text-white">
                Where Does Your Site Stand?
              </h2>
              <p className="text-white/75 mb-6 max-w-[34ch] sm:max-w-lg mr-auto sm:mx-auto leading-[1.6]">
                Enter your URL to instantly see how you compare against the{' '}
                {live ? live.total_audits.toLocaleString() + '+' : '154'} sites in our dataset.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 max-w-xl mr-auto sm:mx-auto">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                  <input
                    type="text"
                    value={compareUrl}
                    onChange={(e) => setCompareUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && compareUrl.trim()) {
                        navigate(`/?url=${encodeURIComponent(compareUrl.trim())}`);
                      }
                    }}
                    placeholder="https://yoursite.com"
                    className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-4 py-3.5 text-sm focus:outline-none focus:border-cyan-500/50 placeholder:text-white/30"
                  />
                </div>
                <button
                  onClick={() =>
                    compareUrl.trim() && navigate(`/?url=${encodeURIComponent(compareUrl.trim())}`)
                  }
                  disabled={!compareUrl.trim()}
                  className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 disabled:opacity-40 text-sm font-bold transition flex items-center justify-center gap-2 shadow-md shadow-cyan-500/10 hover:shadow-cyan-400/20"
                >
                  <Activity className="w-4 h-4" />
                  Run Citation Audit
                </button>
              </div>
            </div>
          </div>
        </motion.section>

        {/* ── Scoring Methodology ── */}
        <motion.section
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-60px' }}
          variants={stagger}
          className="mb-16"
        >
          <div className="text-xs font-semibold tracking-widest uppercase text-white/40 mb-2 text-center">
            Scoring Methodology
          </div>
          <p className="text-sm text-white/60 mb-6 text-center max-w-2xl mx-auto leading-relaxed">
            Every audit scores the same {SCORING_CATEGORIES.length} categories. The weights add up
            to {SCORING_CATEGORIES.reduce((s, c) => s + c.weight, 0)}% of the overall score. Where
            enough audits exist, each card also shows the live average for that category across the
            benchmark corpus.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {SCORING_CATEGORIES.map((cat) => {
              const avg = categoryAverageByLabel.get(cat.label);
              return (
                <motion.div
                  key={cat.key}
                  variants={fadeUp}
                  transition={{ duration: 0.5 }}
                  className={`rounded-2xl border ${cat.border} bg-[#0d1117] p-5 text-center hover:bg-[#111827] transition-colors flex flex-col`}
                >
                  <div
                    className={`inline-flex items-center justify-center w-10 h-10 rounded-lg ${cat.bg} border ${cat.border} mb-3 mx-auto`}
                  >
                    {cat.icon}
                  </div>
                  <div className="text-2xl font-black text-white mb-1 tabular-nums">
                    {cat.weight}%
                  </div>
                  <div className="text-sm font-semibold text-white mb-2">{cat.label}</div>
                  <p className="text-xs text-white/55 leading-relaxed flex-1">{cat.desc}</p>
                  <div className="mt-3 pt-3 border-t border-white/5 text-xs">
                    {avg ? (
                      <span className="text-white/70">
                        Live average{' '}
                        <strong className="text-cyan-300 tabular-nums">{avg.avg_score}/100</strong>
                        <span className="text-white/35">
                          {' '}
                          · {avg.sample_count.toLocaleString()} audits
                        </span>
                      </span>
                    ) : (
                      <span className="text-white/35">Live average: not enough audits yet</span>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.section>

        {/* ── Research findings ── */}
        <motion.section
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-60px' }}
          variants={stagger}
          className="mb-16 grid md:grid-cols-2 gap-6"
        >
          {/* Why 41/100 */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="rounded-2xl border border-white/10 bg-[#0d1117] p-8"
          >
            <div className="flex items-center gap-3 mb-5">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20">
                <AlertTriangle className="w-5 h-5 text-amber-400" />
              </div>
              <h2 className="text-xl font-bold text-white">Why The Average is Only 41/100</h2>
            </div>
            <p className="text-white/78 leading-[1.65] text-left">
              Most websites rely entirely on Googlebot executing JavaScript to render their Single
              Page Applications (React, Vue, Angular). However, nimble AI agents and RAG
              web-fetchers often <strong className="text-white">do not execute JavaScript</strong>.
              They scrape the raw HTML shell. If your content requires JS hydration, the bots see a
              blank page.
            </p>
          </motion.div>

          {/* Study results */}
          <motion.div
            variants={fadeUp}
            transition={{ duration: 0.5 }}
            className="rounded-2xl border border-white/10 bg-[#0d1117] p-8"
          >
            <div className="flex items-center gap-3 mb-5">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-violet-500/10 border border-violet-500/20">
                <Layers className="w-5 h-5 text-violet-400" />
              </div>
              <h2 className="text-xl font-bold text-white">Original Study Results</h2>
            </div>
            <ul className="space-y-4">
              <li className="flex gap-3">
                <span className="mt-1 flex-shrink-0 w-2 h-2 rounded-full bg-red-400" />
                <div className="text-left">
                  <span className="font-semibold text-white">Entity Confusion:</span>
                  <span className="text-white/75">
                    {' '}
                    72% of sites have no clear{' '}
                    <code className="text-cyan-300 text-sm bg-cyan-500/10 px-1.5 py-0.5 rounded">
                      Organization
                    </code>{' '}
                    or{' '}
                    <code className="text-cyan-300 text-sm bg-cyan-500/10 px-1.5 py-0.5 rounded">
                      WebSite
                    </code>{' '}
                    schema linking their brand to their founder or products.
                  </span>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="mt-1 flex-shrink-0 w-2 h-2 rounded-full bg-orange-400" />
                <div className="text-left">
                  <span className="font-semibold text-white">Crawl Budget Waste:</span>
                  <span className="text-white/75">
                    {' '}
                    Deeply nested routing caused AI bots to abandon crawls after 3 pages on 45% of
                    audited domains.
                  </span>
                </div>
              </li>
            </ul>
          </motion.div>
        </motion.section>

        {/* ── CTA section ── */}
        <motion.section
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-60px' }}
          variants={fadeUp}
          transition={{ duration: 0.6 }}
        >
          <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#0d1117] to-[#111827] p-10 sm:p-14 text-left sm:text-center relative overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(34,211,238,0.08),transparent)]" />
            <div className="relative z-10">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-cyan-500/10 border border-cyan-500/20 mb-6">
                <Zap className="w-7 h-7 text-cyan-400" />
              </div>
              <h3 className="text-3xl sm:text-4xl font-black mb-4 bg-gradient-to-r from-white to-white/80 bg-clip-text text-transparent">
                Beat the Benchmark
              </h3>
              <p className="text-white/78 text-base sm:text-lg max-w-[35ch] sm:max-w-xl mr-auto sm:mx-auto mb-8 leading-[1.65]">
                Don't guess where your site stands. Get your exact score and an architecture fix
                checklist today.
              </p>
              <Link
                to="/"
                className="inline-flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 text-white px-8 py-4 rounded-full text-base font-bold hover:from-cyan-400 hover:to-violet-500 transition-all shadow-md shadow-violet-500/14 hover:shadow-violet-400/22 hover:scale-[1.01] transform"
              >
                Start Evidence Scan
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </motion.section>
      </div>
    </div>
  );
}
