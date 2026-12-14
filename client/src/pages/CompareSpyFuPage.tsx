import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareSpyFuPage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger vs SpyFu: AI Citation Readiness vs Competitor Intelligence (2026)',
    description:
      'SpyFu provides competitor keyword and PPC intelligence. AiVIS Cite Ledger audits whether AI answer engines can extract and cite your content. Different tools for different discovery channels.',
    path: '/compare/aivis-vs-spyfu',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline:
          'AiVIS Cite Ledger vs SpyFu: AI Citation Infrastructure vs Competitor Intelligence',
        description:
          'SpyFu is a competitor intelligence tool focused on keyword research, PPC analysis, and backlink discovery for traditional search. AiVIS Cite Ledger audits the AI extraction layer — a different optimization channel entirely.',
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
        datePublished: '2026-06-27',
        dateModified: '2026-06-27',
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs SpyFu', path: '/compare/aivis-vs-spyfu' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs Competitor Intelligence Platform
          </p>
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-500/10 border border-amber-400/20 px-3 py-1 text-xs text-amber-300 font-semibold mb-4">
            Second-ring competitor · 0.83 similarity
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs SpyFu
          </h1>
          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              SpyFu is a competitor intelligence platform focused on keyword research, PPC ad
              history, and backlink analysis for traditional search.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger audits the AI extraction layer — whether ChatGPT, Perplexity,
              Claude, and Gemini can read, trust, and cite your content.
            </strong>{' '}
            These tools answer different questions.
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">
              Competitor Intelligence vs. AI Extraction Infrastructure
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              SpyFu's core value proposition is competitive intelligence for traditional search:
              what keywords are your competitors ranking for, what ads have they run for years
              (indicating profitability), and where are their backlinks coming from. For teams
              running paid and organic search campaigns, SpyFu provides deep historical data.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger operates on a fundamentally different layer. AI answer engines do
              not rank by keyword relevance — they extract from content that is structurally
              parseable. SpyFu's competitive intelligence signals do not translate into the AI
              extraction layer. Knowing your competitor's top keywords does not explain why ChatGPT
              cites them and not you. AiVIS Cite Ledger does.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-4 text-white">Feature Comparison</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse bg-white/[0.03] rounded-lg overflow-hidden">
                <thead className="bg-white/[0.06]">
                  <tr>
                    <th className="p-4 border-b border-white/10 font-semibold text-white/80 border-r border-r-white/10">
                      Capability
                    </th>
                    <th className="p-4 border-b border-white/10 font-semibold text-cyan-300 border-r border-r-white/10">
                      AiVIS Cite Ledger
                    </th>
                    <th className="p-4 border-b border-white/10 font-semibold text-white/70">
                      SpyFu
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'Competitor keyword research',
                      'Not a focus',
                      'Core: competitor keyword and ranking history',
                      false,
                      true,
                    ],
                    [
                      'PPC ad intelligence',
                      'Not a focus',
                      'Years of competitor ad history and spend estimates',
                      false,
                      true,
                    ],
                    [
                      'Backlink analysis',
                      'Not a focus',
                      'Link gap and backlink discovery',
                      false,
                      true,
                    ],
                    [
                      'AI competitor analysis',
                      'Competitor scans to compare AI citation readiness',
                      'No AI visibility features',
                      true,
                      false,
                    ],
                    [
                      'Content extractability audit',
                      'Full DOM + JSON-LD parsing for AI extraction',
                      'Not measured',
                      true,
                      false,
                    ],
                    [
                      'Schema completeness audit',
                      'JSON-LD validation for machine consumption',
                      'Not measured',
                      true,
                      false,
                    ],
                    [
                      'Entity clarity scoring',
                      'Author, org, product coherence for AI systems',
                      'Not measured',
                      true,
                      false,
                    ],
                    [
                      'AI citation testing',
                      'Live verification across ChatGPT, Perplexity, Google',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Triple-check consensus validation',
                      '3 AI models, peer critique, validation gate',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Automated code fixes',
                      'Score Fix: evidence-linked GitHub PRs',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Free tier',
                      'Observer: 3 audits/mo, full fidelity',
                      'Limited free lookups',
                      true,
                      false,
                    ],
                  ].map(([feature, aivis, spyfu, aivisYes, spyfuYes], i) => (
                    <tr key={i} className="border-b border-white/5 last:border-b-0">
                      <td className="p-3 border-r border-r-white/10 font-medium text-white/80">
                        {feature as string}
                      </td>
                      <td className="p-3 border-r border-r-white/10 text-white/70">
                        {aivisYes ? (
                          <CheckCircle2 className="inline text-emerald-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <Minus className="inline text-white/30 mr-1.5 h-4 w-4" />
                        )}
                        {aivis as string}
                      </td>
                      <td className="p-3 text-white/60">
                        {spyfuYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {spyfu as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center mb-10">
            <h3 className="text-2xl font-bold mb-3 text-white">
              Why Competitors Rank in AI — Not Just Google
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              SpyFu tells you their keywords. AiVIS Cite Ledger tells you why AI systems cite them
              and not you — and fixes each structural gap.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-6 py-3 font-bold text-white shadow-lg hover:bg-cyan-400 transition"
            >
              Run Free AI Visibility Audit <ArrowRight className="h-4 w-4" />
            </Link>
          </section>

          <section>
            <h3 className="text-lg font-semibold text-white/80 mb-4">
              Compare AiVIS Cite Ledger with other tools
            </h3>
            <div className="flex flex-wrap gap-3">
              {[
                ['vs Semrush', '/compare/aivis-vs-semrush'],
                ['vs Ahrefs', '/compare/aivis-vs-ahrefs'],
                ['vs MarketMuse', '/compare/aivis-vs-marketmuse'],
                ['vs Clearscope', '/compare/aivis-vs-clearscope'],
                ['vs Profound', '/compare/aivis-vs-profound'],
                ['vs Peec.ai', '/compare/aivis-vs-peec-ai'],
                ['vs Otterly', '/compare/aivis-vs-otterly'],
                ['vs RankScale', '/compare/aivis-vs-rankscale'],
              ].map(([label, to]) => (
                <Link
                  key={label}
                  to={to}
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
                >
                  {label}
                </Link>
              ))}
            </div>
          </section>
          <p className="text-xs text-white/40 mt-6">
            SpyFu is a trademark of SpyFu Inc. This comparison reflects publicly available feature
            information as of June 2026. AiVIS Cite Ledger is not affiliated with SpyFu.
          </p>
        </div>
      </section>
    </div>
  );
}
