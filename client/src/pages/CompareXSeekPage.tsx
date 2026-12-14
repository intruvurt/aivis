import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareXSeekPage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger vs xSeek: AI Citation Infrastructure vs Bot Crawl Analytics (2026)',
    description:
      'xSeek provides AI citation tracking and bot crawl analytics. AiVIS Cite Ledger adds structural auditing, triple-check consensus validation, and automated GitHub PR remediation.',
    path: '/compare/aivis-vs-xseek',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: 'AiVIS Cite Ledger vs xSeek: AI Citation Infrastructure vs Bot Crawl Analytics',
        description:
          'xSeek tracks AI citations and provides analytics on how AI bots crawl your site. AiVIS Cite Ledger audits structural causes at the DOM and schema level, validates with triple-check consensus, and fixes gaps with automated code changes.',
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
        datePublished: '2026-06-27',
        dateModified: '2026-06-27',
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs xSeek', path: '/compare/aivis-vs-xseek' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs AI Citation + Bot Crawl Analytics
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs xSeek
          </h1>
          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              xSeek tracks AI citations and provides analytics on how AI crawlers access your site.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger audits the structural reasons those crawlers can or cannot extract
              your content, then fixes the gaps with automated code.
            </strong>
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">
              Crawl Analytics vs. Structural Remediation
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              xSeek's bot crawl analytics layer is genuinely differentiated — seeing exactly how
              GPTBot, PerplexityBot, ClaudeBot, and other AI crawlers access your pages reveals
              crawl budget issues, blocked paths, and access patterns that are invisible to
              traditional web analytics. That data is actionable for technical SEO teams.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger complements that crawl layer with a structural audit of what happens
              after the bot arrives: can it extract clean content from the DOM? Is the JSON-LD
              schema complete and machine-readable? Are entities coherent across the page? Are there
              quotable answer blocks? And when structural gaps are found, Score Fix generates GitHub
              PRs that fix them — closing the loop from crawl observation to deployed remediation.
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
                      xSeek
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'AI citation tracking',
                      'Live citation verification per audit',
                      'Ongoing AI citation monitoring',
                      true,
                      true,
                    ],
                    [
                      'AI bot crawl analytics',
                      'Crawlability audit as part of structural scan',
                      'Core: bot-by-bot crawl access analytics',
                      true,
                      true,
                    ],
                    [
                      'Content extractability audit',
                      'Full DOM + JSON-LD parsing for AI extraction',
                      'Crawl analytics, not structural content audit',
                      true,
                      false,
                    ],
                    [
                      'Schema completeness audit',
                      'JSON-LD validation for machine consumption',
                      'Not a dedicated feature',
                      true,
                      false,
                    ],
                    [
                      'Entity clarity scoring',
                      'Author, org, product coherence for AI',
                      'Not measured at structural level',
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
                      'Evidence trail',
                      'Hash-locked artifact per finding',
                      'Crawl logs and citation data',
                      true,
                      false,
                    ],
                    [
                      'Automated code fixes',
                      'Score Fix: evidence-linked GitHub PRs',
                      'Optimization guidance only',
                      true,
                      false,
                    ],
                    [
                      'llms.txt analysis',
                      'Part of crawlability audit dimension',
                      'Bot access path analysis',
                      true,
                      true,
                    ],
                    [
                      'MCP protocol',
                      'AI agents invoke tools programmatically',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Free tier',
                      'Observer: 3 audits/mo, full fidelity',
                      'Varies by plan',
                      true,
                      false,
                    ],
                  ].map(([feature, aivis, xseek, aivisYes, xseekYes], i) => (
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
                        {xseekYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {xseek as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center mb-10">
            <h3 className="text-2xl font-bold mb-3 text-white">
              From Crawl Observation to Deployed Fix
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              Know that a bot visited your page. Know that it could extract your content. AiVIS Cite
              Ledger audits what the crawl analytics cannot — and fixes what it finds.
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
                ['vs Profound', '/compare/aivis-vs-profound'],
                ['vs Peec.ai', '/compare/aivis-vs-peec-ai'],
                ['vs Otterly', '/compare/aivis-vs-otterly'],
                ['vs AthenaHQ', '/compare/aivis-vs-athenahq'],
                ['vs Omnia', '/compare/aivis-vs-omnia'],
                ['vs Elmo', '/compare/aivis-vs-elmo'],
                ['vs Semrush', '/compare/aivis-vs-semrush'],
                ['vs Clearscope', '/compare/aivis-vs-clearscope'],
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
            xSeek is an independent product. This comparison reflects publicly available feature
            information as of June 2026. AiVIS Cite Ledger is not affiliated with xSeek.
          </p>
        </div>
      </section>
    </div>
  );
}
