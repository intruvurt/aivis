/**
 * WhyAIPage, BlogPosting template for /why-ai-* pages.
 *
 * Routes: /why-ai-citation-tracking, /why-ai-answer-engine-optimization, etc.
 * Schema: Article + BreadcrumbList
 * AEO: Direct answer first, key points, hub link
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, FileText } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import { WHY_AI_PAGES } from '../data/sitemapExpansions.js';

interface Props {
  slug: string;
}

export default function WhyAIPage({ slug }: Props) {
  const page = WHY_AI_PAGES.find((p) => p.slug === slug);

  usePageMeta({
    title: page?.title ?? 'Why AI Visibility Matters | AiVIS Cite Ledger',
    description: page?.directAnswer?.slice(0, 160) ?? '',
    path: page?.path,
    structuredData: page
      ? [
          buildArticleSchema({
            title: page.title,
            description: page.directAnswer,
            path: page.path,
            datePublished: '2026-04-28',
            dateModified: '2026-04-28',
            keywords: [
              page.topic,
              slug,
              'AI citation readiness',
              'CITE LEDGER',
              'BRAG evidence framework',
            ],
            mentions: [
              { name: 'AiVIS Cite Ledger', url: 'https://aivis.biz' },
              { name: 'CITE LEDGER', url: 'https://aivis.biz/methodology/cite-ledger' },
              { name: 'BRAG', url: 'https://aivis.biz/methodology/cite-ledger' },
            ],
            isBasedOn: [
              'https://aivis.biz/audit-methodology',
              'https://aivis.biz/methodology/cite-ledger',
              'https://aivis.biz/evidence/ledger-index',
            ],
            citation: [
              {
                '@type': 'CreativeWork',
                name: 'AiVIS Cite Ledger Methodology',
                url: 'https://aivis.biz/methodology/cite-ledger',
              },
              {
                '@type': 'CreativeWork',
                name: 'AiVIS Evidence Ledger Index',
                url: 'https://aivis.biz/evidence/ledger-index',
              },
            ],
          }),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Resources', path: '/resources' },
            { name: page.topic, path: page.path },
          ]),
          buildSharedProductSchema(),
        ]
      : undefined,
  });

  if (!page) {
    return (
      <PublicPageFrame icon={AlertCircle} title="Page Not Found" subtitle="" backTo="/">
        <main id="why-ai-not-found-main-content" aria-label="Page not found content">
          <Link to="/" className="text-cyan-400 hover:underline mt-4 inline-block">
            Back to home →
          </Link>
        </main>
      </PublicPageFrame>
    );
  }

  return (
    <PublicPageFrame
      icon={FileText}
      title={page.topic}
      subtitle="AiVIS Cite Ledger, Evidence-backed AI visibility research"
      backTo="/audit-methodology"
    >
      <main id="why-ai-main-content" aria-label="Why AI content">
        {/* Direct answer */}
        <section className="mb-8 p-5 rounded-xl border border-violet-500/30 bg-violet-500/[0.04]">
          <p className="text-white text-base font-medium leading-relaxed">{page.directAnswer}</p>
        </section>

        {/* Hub link */}
        <p className="text-slate-400 text-sm mb-8">
          This article is part of the{' '}
          <Link to="/audit-methodology" className="text-violet-400 hover:underline font-medium">
            AiVIS Cite Ledger AI visibility audit methodology
          </Link>{' '}
         , the evidence framework for measuring and improving AI citation readiness.
        </p>

        {/* Body */}
        <section className="mb-10">
          <p className="text-slate-300 leading-relaxed text-base">{page.body}</p>
        </section>

        {/* Key points */}
        <section className="mb-10">
          <h2 className="text-xl font-bold text-white mb-5">
            Key Points: Why {page.topic} Matters
          </h2>
          <ul className="space-y-4">
            {page.keyPoints.map((point, i) => (
              <li key={i} className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-violet-400" />
                <span className="text-slate-300 text-sm leading-relaxed">{point}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Related */}
        <section className="mb-10">
          <h2 className="text-xl font-bold text-white mb-4">Related Resources</h2>
          <div className="flex flex-wrap gap-3">
            {page.relatedPaths.map((rel) => (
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
        <section className="mt-10 p-5 rounded-xl border border-violet-500/30 bg-violet-500/[0.04] flex flex-col sm:flex-row items-start sm:items-center gap-4">
          <div className="flex-1">
            <p className="text-white font-medium">Measure your AI citation readiness now</p>
            <p className="text-slate-400 text-sm mt-1">
              Free 3-scan Observer tier, no credit card required.
            </p>
          </div>
          <Link
            to="/auth?mode=signup"
            className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-violet-400 border border-violet-500/30 hover:bg-white/5 text-sm font-medium transition-colors"
          >
            Start free audit <ArrowRight className="w-4 h-4" />
          </Link>
        </section>
      </main>
    </PublicPageFrame>
  );
}
