/**
 * TierPage, WebPage template for the 5 pricing tier pages.
 *
 * Routes: /observer-tier, /starter-tier, /alignment-tier, /signal-tier, /scorefix-tier
 * Schema: WebPage + Organization
 * AEO: Direct answer first, features list, hub link to /audit-methodology
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, Sparkles, Zap } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import {
  buildWebPageSchema,
  buildBreadcrumbSchema,
  ORGANIZATION_ID,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import { TIER_PAGES_CONFIG } from '../data/sitemapExpansions.js';

const TIER_COLOR: Record<string, { accent: string; border: string; bg: string }> = {
  observer: { accent: 'text-slate-300', border: 'border-slate-500/30', bg: 'bg-slate-500/[0.04]' },
  starter: { accent: 'text-cyan-400', border: 'border-cyan-500/30', bg: 'bg-cyan-500/[0.04]' },
  alignment: {
    accent: 'text-violet-400',
    border: 'border-violet-500/30',
    bg: 'bg-violet-500/[0.04]',
  },
  signal: { accent: 'text-orange-400', border: 'border-orange-500/30', bg: 'bg-orange-500/[0.04]' },
  scorefix: {
    accent: 'text-emerald-400',
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/[0.04]',
  },
};

interface Props {
  slug: string;
}

export default function TierPage({ slug }: Props) {
  const tier = TIER_PAGES_CONFIG.find((t) => t.slug === slug);
  const clr = TIER_COLOR[slug] ?? TIER_COLOR['starter'];

  usePageMeta({
    title: tier?.title ?? 'AiVIS Cite Ledger Pricing Tier',
    description: tier?.directAnswer?.slice(0, 160) ?? '',
    path: tier?.path,
    structuredData: tier
      ? [
          buildWebPageSchema({
            path: tier.path,
            name: tier.title,
            description: tier.directAnswer,
            mainEntityId: ORGANIZATION_ID,
          }),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Pricing', path: '/pricing' },
            { name: tier.tier, path: tier.path },
          ]),
          buildSharedProductSchema(),
        ]
      : undefined,
  });

  if (!tier) {
    return (
      <PublicPageFrame icon={AlertCircle} title="Page Not Found" subtitle="" backTo="/pricing">
        <main id="tier-not-found-main-content" aria-label="Tier not found content">
          <Link to="/pricing" className="text-cyan-400 hover:underline mt-4 inline-block">
            View all pricing tiers →
          </Link>
        </main>
      </PublicPageFrame>
    );
  }

  return (
    <PublicPageFrame
      icon={Zap}
      title={tier.headline}
      subtitle={`${tier.price} · ${tier.scans}`}
      backTo="/pricing"
    >
      <main id="tier-main-content" aria-label="Tier details content">
        {/* Infrastructure Context */}
        <section className="mb-8 p-5 rounded-xl border border-white/10 bg-white/[0.03]">
          <p className="text-sm text-slate-400 leading-relaxed">
            Semantic telemetry isn't marketing. It's{' '}
            <strong className="text-white">infrastructure</strong> for measuring and controlling how
            AI systems interpret your brand. Each tier represents a scaling level of citation
            evidence collection, analysis depth, and remediation automation. The brands that win
            treat AI visibility as non-negotiable operational capability, not a tooling expense.
          </p>
        </section>

        {/* Direct answer */}
        <section className={`mb-8 p-5 rounded-xl border ${clr.border} ${clr.bg}`}>
          <p className="text-sm text-slate-400 mb-2">
            Part of the{' '}
            <Link to="/audit-methodology" className={`${clr.accent} hover:underline font-medium`}>
              AiVIS Cite Ledger AI visibility audit methodology
            </Link>{' '}
            , see how every tier connects to citation evidence.
          </p>
          <p className="text-white text-base font-medium leading-relaxed">{tier.directAnswer}</p>
        </section>

        {/* Positioning & audience */}
        <section className="mb-10 grid sm:grid-cols-2 gap-6">
          <div className={`p-4 rounded-lg border ${clr.border}`}>
            <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">What it is</p>
            <p className="text-slate-300 text-sm leading-relaxed">{tier.positioning}</p>
          </div>
          <div className={`p-4 rounded-lg border ${clr.border}`}>
            <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">Built for</p>
            <p className="text-slate-300 text-sm leading-relaxed">{tier.audience}</p>
          </div>
        </section>

        {/* Features */}
        <section className="mb-10">
          <h2 className="text-xl font-bold text-white mb-5">
            What Is Included in the {tier.tier} Plan?
          </h2>
          <ul className="space-y-3">
            {tier.features.map((f) => (
              <li key={f} className="flex items-start gap-3">
                <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${clr.accent}`} />
                <span className="text-slate-300 text-sm">{f}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Best for */}
        <section className="mb-10">
          <h2 className="text-xl font-bold text-white mb-4">
            Who Is the {tier.tier} Tier Best For?
          </h2>
          <p className="text-slate-300 leading-relaxed">{tier.bestFor}</p>
        </section>

        {/* CTA row */}
        <section className="flex flex-col sm:flex-row gap-4 mt-10">
          <Link
            to={tier.ctaPath}
            className={`inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg border ${clr.border} ${clr.accent} hover:bg-white/5 font-medium transition-colors`}
          >
            <Sparkles className="w-4 h-4" />
            Get started with {tier.tier}
          </Link>
          <Link
            to={tier.comparePath}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg border border-white/10 text-slate-400 hover:text-white hover:border-white/25 text-sm transition-colors"
          >
            Compare all plans <ArrowRight className="w-4 h-4" />
          </Link>
        </section>
      </main>
    </PublicPageFrame>
  );
}
