/**
 * WhatIsTermPage, Glossary/DefinedTerm template for /what-is-* pages.
 *
 * Routes: /what-is-entity-resolution, /what-is-aeo, etc.
 * Schema: DefinedTerm + WebPage + BreadcrumbList
 * AEO: Definition first (40–60 words), elaboration, related links
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, BookOpen } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { buildWebPageSchema, buildBreadcrumbSchema, BASE_URL } from '../lib/seoSchema.js';
import { ONTOLOGY_TERMS } from '../data/sitemapExpansions.js';

interface Props {
  slug: string;
}

function buildDefinedTermSchema(
  term: string,
  description: string,
  path: string
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    '@id': `${BASE_URL}${path}#term`,
    name: term,
    description,
    inDefinedTermSet: {
      '@type': 'DefinedTermSet',
      '@id': `${BASE_URL}/glossary#termset`,
      name: 'AiVIS Cite Ledger AI Visibility Glossary',
      url: `${BASE_URL}/glossary`,
    },
    url: `${BASE_URL}${path}`,
  };
}

export default function WhatIsTermPage({ slug }: Props) {
  const entry = ONTOLOGY_TERMS.find((t) => t.slug === slug);

  usePageMeta({
    title: entry?.title ?? 'AiVIS Cite Ledger Glossary',
    description: entry?.definition?.slice(0, 160) ?? '',
    path: entry?.path,
    structuredData: entry
      ? [
          buildDefinedTermSchema(entry.term, entry.definition, entry.path),
          buildWebPageSchema({
            path: entry.path,
            name: entry.title,
            description: entry.definition,
          }),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Glossary', path: '/glossary' },
            { name: entry.term, path: entry.path },
          ]),
        ]
      : undefined,
  });

  if (!entry) {
    return (
      <PublicPageFrame icon={AlertCircle} title="Term Not Found" subtitle="" backTo="/glossary">
        <main id="term-not-found-main-content" aria-label="Term not found content">
          <Link to="/glossary" className="text-cyan-400 hover:underline mt-4 inline-block">
            View full glossary →
          </Link>
        </main>
      </PublicPageFrame>
    );
  }

  return (
    <PublicPageFrame
      icon={BookOpen}
      title={`What Is ${entry.term}?`}
      subtitle="AiVIS Cite Ledger AI Visibility Glossary, Evidence-backed definitions"
      backTo="/glossary"
    >
      <main id="what-is-term-main-content" aria-label="Glossary term content">
        {/* Definition block, AEO direct answer */}
        <section className="mb-8 p-5 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.04]">
          <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Definition</p>
          <p className="text-white text-base font-medium leading-relaxed">{entry.definition}</p>
        </section>

        {/* Hub link */}
        <p className="text-slate-400 text-sm mb-8">
          This term is part of the{' '}
          <Link to="/audit-methodology" className="text-cyan-400 hover:underline font-medium">
            AiVIS Cite Ledger AI visibility audit methodology
          </Link>
          . Understanding it helps you improve your citation readiness score.
        </p>

        {/* Elaboration */}
        <section className="mb-10">
          <h2 className="text-xl font-bold text-white mb-4">
            Why Does {entry.term} Matter for AI Citation?
          </h2>
          <p className="text-slate-300 leading-relaxed">{entry.elaboration}</p>
        </section>

        {/* Related concepts */}
        <section className="mb-10">
          <h2 className="text-xl font-bold text-white mb-4">Related Concepts</h2>
          <div className="flex flex-wrap gap-3">
            {entry.relatedPaths.map((rel) => (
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

        {/* Glossary CTA */}
        <div className="mt-8 text-center">
          <Link
            to="/glossary"
            className="text-slate-500 hover:text-slate-300 text-sm transition-colors"
          >
            ← Browse the full AiVIS Cite Ledger AI Visibility Glossary
          </Link>
        </div>
      </main>
    </PublicPageFrame>
  );
}

