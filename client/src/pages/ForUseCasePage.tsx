/**
 * ForUseCasePage, Audience-specific landing page template.
 *
 * Routes: /for-agencies, /for-seo-professionals, /for-content-teams, etc.
 * Schema: WebPage + BreadcrumbList
 * AEO: Direct answer first, pain/solution framing, hub link
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, Target } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../lib/seoSchema.js';
import { USE_CASES } from '../data/sitemapExpansions.js';

interface Props {
  slug: string;
}

export default function ForUseCasePage({ slug }: Props) {
  const uc = USE_CASES.find((u) => u.slug === slug);

  usePageMeta({
    title: uc?.title ?? 'AiVIS Cite Ledger Use Case',
    description: uc?.directAnswer?.slice(0, 160) ?? '',
    path: uc?.path,
    structuredData: uc
      ? [
          buildWebPageSchema({
            path: uc.path,
            name: uc.title,
            description: uc.directAnswer,
          }),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: uc.audience, path: uc.path },
          ]),
        ]
      : undefined,
  });

  if (!uc) {
    return (
      <PublicPageFrame icon={AlertCircle} title="Page Not Found" subtitle="" backTo="/">
        <Link to="/" className="text-cyan-400 hover:underline mt-4 inline-block">
          Back to home →
        </Link>
      </PublicPageFrame>
    );
  }

  return (
    <PublicPageFrame
      icon={Target}
      title={`AiVIS Cite Ledger for ${uc.audience}`}
      subtitle="AI citation readiness, built for your workflow"
      backTo="/pricing"
    >
      {/* Direct answer */}
      <section className="mb-8 p-5 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.04]">
        <p className="text-sm text-slate-400 mb-2">
          Powered by the{' '}
          <Link to="/audit-methodology" className="text-cyan-400 hover:underline font-medium">
            AiVIS Cite Ledger AI visibility audit methodology
          </Link>
        </p>
        <p className="text-white text-base font-medium leading-relaxed">{uc.directAnswer}</p>
      </section>

      {/* Pain / Solution */}
      <section className="mb-10 grid sm:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-red-500/20 bg-red-500/[0.03]">
          <p className="text-xs text-red-400/70 uppercase tracking-wider mb-2">The Problem</p>
          <p className="text-slate-300 text-sm leading-relaxed">{uc.pain}</p>
        </div>
        <div className="p-5 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.03]">
          <p className="text-xs text-emerald-400/70 uppercase tracking-wider mb-2">
            The AiVIS Cite Ledger Solution
          </p>
          <p className="text-slate-300 text-sm leading-relaxed">{uc.solution}</p>
        </div>
      </section>

      {/* Key features */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-5">
          What Does AiVIS Cite Ledger Give {uc.audience}?
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {uc.keyFeatures.map((feat) => (
            <div key={feat.label} className="p-4 rounded-lg border border-white/10 bg-white/[0.02]">
              <dt className="text-sm font-semibold text-cyan-400 mb-1">{feat.label}</dt>
              <dd className="text-slate-400 text-sm leading-relaxed">{feat.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Testimonial context */}
      <section className="mb-10 italic text-slate-500 text-sm border-l-2 border-white/10 pl-4">
        {uc.testimonialContext}
      </section>

      {/* Related links */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">Recommended Next Steps</h2>
        <div className="flex flex-wrap gap-3">
          {uc.relatedPaths.map((rel) => (
            <Link
              key={rel.path}
              to={rel.path}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/25 text-sm transition-colors"
            >
              {rel.label} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="mt-10 p-6 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <div className="flex-1">
          <p className="text-white font-medium">Start your first AI visibility audit, free</p>
          <p className="text-slate-400 text-sm mt-1">
            Recommended for {uc.audience}: {uc.recommendedTier} plan.
          </p>
        </div>
        <Link
          to="/auth?mode=signup"
          className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-cyan-400 border border-cyan-500/30 hover:bg-white/5 text-sm font-medium transition-colors"
        >
          Get started free <CheckCircle2 className="w-4 h-4" />
        </Link>
      </section>
    </PublicPageFrame>
  );
}
