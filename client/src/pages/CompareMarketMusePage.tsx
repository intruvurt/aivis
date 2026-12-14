import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareMarketMusePage() {
  usePageMeta({
    title:
      'AiVIS Cite Ledger vs MarketMuse: AI Citation Readiness vs Semantic Content Planning (2026)',
    description:
      'MarketMuse provides semantic content planning and topic authority scoring. AiVIS Cite Ledger audits whether AI answer engines can extract and cite your content. Complementary tools, different layers.',
    path: '/compare/aivis-vs-marketmuse',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline:
          'AiVIS Cite Ledger vs MarketMuse: AI Citation Infrastructure vs Semantic Content Planning',
        description:
          'MarketMuse uses AI to plan content strategy and score topic authority for traditional search. AiVIS Cite Ledger audits the structural layer that determines whether AI answer engines can actually extract and cite content that content strategy produced.',
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
        datePublished: '2026-06-27',
        dateModified: '2026-06-27',
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs MarketMuse', path: '/compare/aivis-vs-marketmuse' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs Semantic Content Planning Platform
          </p>
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-500/10 border border-amber-400/20 px-3 py-1 text-xs text-amber-300 font-semibold mb-4">
            Second-ring competitor · 0.85 similarity
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs MarketMuse
          </h1>
          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              MarketMuse uses AI to build content strategy, score topic authority, and plan content
              that ranks in Google.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger audits whether the content that strategy produces is structurally
              readable by AI answer engines.
            </strong>{' '}
            Content strategy and AI extraction infrastructure are sequential, not competitive.
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">
              Content Planning vs. Extraction Auditing
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              MarketMuse's content intelligence platform analyzes your site's topical authority,
              identifies content gaps relative to competitors, and produces AI-generated content
              briefs that target ranking opportunities. Its AI models evaluate semantic depth and
              topic coverage. The output is a content plan oriented toward Google's traditional
              ranking signals.
            </p>
            <p className="text-white/70 leading-relaxed">
              A well-executed MarketMuse content brief produces content that ranks in Google. But
              ranking and being cited by AI answer engines require different structural properties.
              AiVIS Cite Ledger audits those extraction-layer properties: DOM structure, JSON-LD
              schema, entity coherence, answer block density. The content strategy comes first. The
              extraction audit comes after. Both steps are necessary.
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
                      MarketMuse
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'Content strategy and topic planning',
                      'Not a focus',
                      'Core product: topic authority and content briefs',
                      false,
                      true,
                    ],
                    [
                      'Content gap analysis',
                      'Not a focus',
                      'Identifies topic coverage gaps vs. competitors',
                      false,
                      true,
                    ],
                    [
                      'AI-generated content briefs',
                      'Not a focus',
                      'AI-assisted brief generation with NLP targets',
                      false,
                      true,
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
                      'Author, org, product coherence for AI',
                      'Semantic topic modeling (different layer)',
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
                      'Very limited free access',
                      true,
                      false,
                    ],
                  ].map(([feature, aivis, mm, aivisYes, mmYes], i) => (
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
                        {mmYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {mm as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center mb-10">
            <h3 className="text-2xl font-bold mb-3 text-white">
              Audit What Happens After the Content Brief
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              MarketMuse plans the content. AiVIS Cite Ledger audits whether AI answer engines can
              actually read and cite it once it is published.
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
                ['vs Clearscope', '/compare/aivis-vs-clearscope'],
                ['vs Semrush', '/compare/aivis-vs-semrush'],
                ['vs Ahrefs', '/compare/aivis-vs-ahrefs'],
                ['vs HubSpot', '/compare/aivis-vs-hubspot'],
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
            MarketMuse is a trademark of MarketMuse Inc. This comparison reflects publicly available
            feature information as of June 2026. AiVIS Cite Ledger is not affiliated with
            MarketMuse.
          </p>
        </div>
      </section>
    </div>
  );
}
