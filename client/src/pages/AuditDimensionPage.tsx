/**
 * AuditDimensionPage, TechArticle template for the 8 audit dimension pages.
 *
 * Route pattern: /entity-resolution-audit, /indexation-audit, etc.
 * Schema: TechArticle + FAQPage + BreadcrumbList
 * AEO: Direct answer first, question-style headings, hub link to /audit-methodology
 */
import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, BookOpen, CheckCircle2, HelpCircle, Layers } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import {
  buildTechArticleSchema,
  buildFaqSchema,
  buildBreadcrumbSchema,
  buildWebPageSchema,
} from '../lib/seoSchema.js';
import { AUDIT_DIMENSIONS } from '../data/sitemapExpansions.js';

const DIM_COLOR: Record<string, string> = {
  'entity-resolution': 'violet',
  indexation: 'cyan',
  'semantic-consistency': 'blue',
  'citation-likelihood': 'orange',
  'structured-data': 'green',
  'distributed-signals': 'pink',
  'ai-parsability': 'yellow',
  'trust-vectors': 'teal',
};

function colorClass(color: string, variant: 'text' | 'border' | 'bg'): string {
  const map: Record<string, Record<string, string>> = {
    text: {
      violet: 'text-violet-400',
      cyan: 'text-cyan-400',
      blue: 'text-blue-400',
      orange: 'text-orange-400',
      green: 'text-emerald-400',
      pink: 'text-pink-400',
      yellow: 'text-yellow-400',
      teal: 'text-teal-400',
    },
    border: {
      violet: 'border-violet-500/30',
      cyan: 'border-cyan-500/30',
      blue: 'border-blue-500/30',
      orange: 'border-orange-500/30',
      green: 'border-emerald-500/30',
      pink: 'border-pink-500/30',
      yellow: 'border-yellow-500/30',
      teal: 'border-teal-500/30',
    },
    bg: {
      violet: 'bg-violet-500/[0.04]',
      cyan: 'bg-cyan-500/[0.04]',
      blue: 'bg-blue-500/[0.04]',
      orange: 'bg-orange-500/[0.04]',
      green: 'bg-emerald-500/[0.04]',
      pink: 'bg-pink-500/[0.04]',
      yellow: 'bg-yellow-500/[0.04]',
      teal: 'bg-teal-500/[0.04]',
    },
  };
  return map[variant][color] ?? map[variant]['cyan'];
}

// Props-based version (for named routes)
interface Props {
  slug?: string;
}

export default function AuditDimensionPage({ slug: propSlug }: Props) {
  const params = useParams<{ slug?: string }>();
  const slug = propSlug ?? params.slug ?? '';

  const dim = AUDIT_DIMENSIONS.find((d) => d.slug === slug);

  usePageMeta({
    title: dim?.title ?? 'AI Visibility Audit | AiVIS Cite Ledger',
    description: dim?.directAnswer?.slice(0, 160) ?? '',
    path: dim?.path,
    structuredData: dim
      ? [
          buildTechArticleSchema({
            title: dim.title,
            description: dim.directAnswer,
            path: dim.path,
            datePublished: dim.schemaDate,
            dateModified: dim.schemaDate,
            proficiencyLevel: dim.proficiencyLevel,
          }),
          buildWebPageSchema({
            path: dim.path,
            name: dim.title,
            description: dim.directAnswer,
            significantLinks: [
              '/audit-methodology',
              '/what-is-cite-ledger',
              '/methodology/brag-evidence-trails',
            ],
          }),
          buildFaqSchema(
            dim.faq.map((f) => ({ question: f.q, answer: f.a })),
            { path: dim.path }
          ),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Audit Methodology', path: '/audit-methodology' },
            { name: dim.headline, path: dim.path },
          ]),
        ]
      : undefined,
  });

  if (!dim) {
    return (
      <PublicPageFrame
        icon={AlertCircle}
        title="Page Not Found"
        subtitle=""
        backTo="/audit-methodology"
      >
        <p className="text-slate-400">This audit dimension page does not exist.</p>
        <Link to="/audit-methodology" className="text-cyan-400 hover:underline mt-4 inline-block">
          View all audit dimensions →
        </Link>
      </PublicPageFrame>
    );
  }

  const color = DIM_COLOR[dim.slug] ?? 'cyan';

  return (
    <PublicPageFrame
      icon={Layers}
      title={dim.headline}
      subtitle="AiVIS Cite Ledger Audit Dimension, Evidence-backed citation readiness measurement"
      backTo="/audit-methodology"
    >
      {/* ─── Hub link (pillar → cluster, first paragraph) ─── */}
      <section
        className={`mb-8 p-5 rounded-xl border ${colorClass(color, 'border')} ${colorClass(color, 'bg')}`}
      >
        <p className="text-sm text-slate-400 mb-2">
          Part of the{' '}
          <Link
            to="/audit-methodology"
            className={`${colorClass(color, 'text')} hover:underline font-medium`}
          >
            AiVIS Cite Ledger AI visibility audit methodology
          </Link>{' '}
          through the ten-family citation readiness framework.
        </p>
        {/* Direct answer, 40–60 words for AEO extraction */}
        <p className="text-white text-base font-medium leading-relaxed">{dim.directAnswer}</p>
      </section>

      {/* ─── Quad-pipeline GraphRAG overlay ─── */}
      <section className="mb-8 flex flex-col sm:flex-row items-start gap-4 p-4 rounded-xl border border-white/10 bg-white/[0.02]">
        <img
          src="/quad-pipeline-graphrag-overlay.svg"
          alt="Quad-pipeline GraphRAG overlay — Visibility, Intelligence, Audit, Fixes"
          className="w-full sm:w-56 shrink-0 rounded-lg border border-white/10 bg-[rgba(13,18,16,0.7)] p-1 shadow-md shadow-black/30"
          loading="lazy"
        />
        <div className="flex flex-col justify-center gap-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#5dcaa5]/70">
            Quad-pipeline GraphRAG Overlay
          </p>
          <p className="text-sm text-slate-400 leading-relaxed">
            Each audit dimension feeds one of four GraphRAG pipeline layers — Visibility,
            Intelligence, Audit, and Fixes — which collectively update your Niche Authority Score.
          </p>
        </div>
      </section>

      {/* ─── What Is X ─── */}
      <section className="mb-10" id="what-is">
        <h2 className="text-xl font-bold text-white mb-4">What Is a {dim.headline}?</h2>
        <p className="text-slate-300 leading-relaxed">{dim.what}</p>
      </section>

      {/* ─── Why It Matters ─── */}
      <section className="mb-10" id="why-it-matters">
        <h2 className="text-xl font-bold text-white mb-4">
          Why Does {dim.headline} Matter for AI Citation?
        </h2>
        <p className="text-slate-300 leading-relaxed">{dim.why}</p>
      </section>

      {/* ─── How AiVIS Cite Ledger Measures ─── */}
      <section className="mb-10" id="how-aivis-measures">
        <h2 className="text-xl font-bold text-white mb-4">
          How Does AiVIS Cite Ledger Measure {dim.headline}?
        </h2>
        <p className="text-slate-300 leading-relaxed">{dim.howAiVISCiteLedgerMeasures}</p>
      </section>

      {/* ─── Signals ─── */}
      <section className="mb-10" id="signals">
        <h2 className="text-xl font-bold text-white mb-5">
          What Signals Does the {dim.headline} Check?
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {dim.signals.map((sig) => (
            <div
              key={sig.label}
              className={`p-4 rounded-lg border ${colorClass(color, 'border')} ${colorClass(color, 'bg')}`}
            >
              <dt className={`text-sm font-semibold ${colorClass(color, 'text')} mb-1`}>
                {sig.label}
              </dt>
              <dd className="text-slate-400 text-sm leading-relaxed">{sig.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* ─── FAQ ─── */}
      <section className="mb-10" id="faq">
        <h2 className="text-xl font-bold text-white mb-5">Frequently Asked Questions</h2>
        <div className="space-y-5">
          {dim.faq.map((item) => (
            <div key={item.q} className="border-b border-white/10 pb-5 last:border-0">
              <h3 className="text-white font-semibold mb-2 flex items-start gap-2">
                <HelpCircle className={`w-4 h-4 mt-0.5 shrink-0 ${colorClass(color, 'text')}`} />
                {item.q}
              </h3>
              <p className="text-slate-400 text-sm leading-relaxed pl-6">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mb-10" id="schema-proof">
        <h2 className="text-xl font-bold text-white mb-4">Schema Emitted on This Page</h2>
        <p className="text-slate-300 leading-relaxed">
          This page publishes machine-readable JSON-LD for WebPage, TechArticle, FAQPage, and
          BreadcrumbList. The graph is emitted through page metadata so extraction systems can
          verify structure, intent, and question-answer coverage directly from rendered output.
        </p>
      </section>

      {/* ─── Related dimensions ─── */}
      <section className="mb-10" id="related">
        <h2 className="text-xl font-bold text-white mb-4">Related Audit Dimensions</h2>
        <div className="flex flex-wrap gap-3">
          {dim.relatedDimensions.map((path) => {
            const related = AUDIT_DIMENSIONS.find((d) => d.path === path);
            if (!related) return null;
            return (
              <Link
                key={path}
                to={path}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/25 text-sm transition-colors"
              >
                {related.headline} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            );
          })}
        </div>
      </section>

      {/* ─── CTA ─── */}
      <section className="mt-10 p-6 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <BookOpen className={`w-6 h-6 shrink-0 ${colorClass(color, 'text')}`} />
        <div className="flex-1">
          <p className="text-white font-medium">Run a {dim.headline} on your site</p>
          <p className="text-slate-400 text-sm mt-1">
            AiVIS Cite Ledger probes real AI systems, records results in the{' '}
            <Link
              to="/what-is-cite-ledger"
              className={`${colorClass(color, 'text')} hover:underline`}
            >
              CITE LEDGER
            </Link>
            , and returns prioritized fixes backed by evidence.
          </p>
        </div>
        <Link
          to="/auth?mode=signup"
          className={`shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg ${colorClass(color, 'text')} border ${colorClass(color, 'border')} hover:bg-white/5 text-sm font-medium transition-colors`}
        >
          Start free audit <CheckCircle2 className="w-4 h-4" />
        </Link>
      </section>
    </PublicPageFrame>
  );
}
