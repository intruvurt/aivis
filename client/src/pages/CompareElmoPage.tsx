import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareElmoPage() {
  usePageMeta({
    title:
      'AiVIS Cite Ledger vs Elmo: AI Citation Infrastructure vs Multi-Model AI Visibility (2026)',
    description:
      'Elmo provides multi-model AI visibility and citation analysis. AiVIS Cite Ledger adds structural auditing of DOM and schema, triple-check consensus validation, and automated code remediation.',
    path: '/compare/aivis-vs-elmo',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline:
          'AiVIS Cite Ledger vs Elmo: AI Citation Infrastructure vs Multi-Model AI Visibility',
        description:
          'Elmo runs queries across multiple AI models to measure brand citation presence. AiVIS Cite Ledger combines multi-model validation (triple-check with peer critique) with structural auditing and automated GitHub PR remediation.',
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
        datePublished: '2026-06-27',
        dateModified: '2026-06-27',
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Elmo', path: '/compare/aivis-vs-elmo' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs Multi-Model AI Visibility Platform
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs Elmo
          </h1>
          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              Elmo measures brand citation presence across multiple AI models and provides
              comparative visibility analysis.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger adds structural auditing of the extraction layer, triple-check
              consensus validation with peer critique, and automated GitHub PR remediation.
            </strong>
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">
              Multi-Model Tracking vs. Triple-Check Infrastructure
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              Elmo's multi-model approach — running the same prompts across ChatGPT, Claude, Gemini,
              and Perplexity to measure citation presence — is the correct methodology for AI
              visibility measurement. Single-model tracking creates false positives and misses
              model-specific citation patterns. Elmo applies this correctly.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger applies a similar multi-model philosophy but extends it into a
              formal validation protocol: Triple-Check runs your content through three AI models
              with cross-model peer critique and a validation gate before scoring. This eliminates
              single-model hallucination from audit findings. Combined with structural auditing
              (DOM, schema, entity) and Score Fix automated PRs, it forms a complete infrastructure
              layer rather than a monitoring dashboard.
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
                      Elmo
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'Multi-model AI visibility',
                      'Triple-check across 3 models with peer critique + gate',
                      'Citation tracking across multiple AI models',
                      true,
                      true,
                    ],
                    [
                      'Competitive brand comparison',
                      'Competitor scans available',
                      'Cross-brand AI visibility comparison',
                      true,
                      true,
                    ],
                    [
                      'Structural extractability audit',
                      'Full DOM + JSON-LD parsing for AI extraction',
                      'Visibility measurement, not structural audit',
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
                      'Peer critique validation gate',
                      'Models critique each other before scoring',
                      'Multi-model parallel queries without critique gate',
                      true,
                      false,
                    ],
                    [
                      'Evidence trail',
                      'Hash-locked artifact per finding in Cite Ledger',
                      'Visibility scores and trend dashboards',
                      true,
                      false,
                    ],
                    [
                      'Automated code fixes',
                      'Score Fix: evidence-linked GitHub PRs',
                      'Recommendations require manual implementation',
                      true,
                      false,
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
                  ].map(([feature, aivis, elmo, aivisYes, elmoYes], i) => (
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
                        {elmoYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {elmo as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center mb-10">
            <h3 className="text-2xl font-bold mb-3 text-white">
              Multi-Model Validation That Fixes, Not Just Scores
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              Triple-Check consensus validation with peer critique. Eight structural dimensions.
              Automated GitHub PRs. Run a free audit and see the difference.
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
                ['vs xSeek', '/compare/aivis-vs-xseek'],
                ['vs Analyze AI', '/compare/aivis-vs-analyze-ai'],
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
            Elmo is an independent product. This comparison reflects publicly available feature
            information as of June 2026. AiVIS Cite Ledger is not affiliated with Elmo.
          </p>
        </div>
      </section>
    </div>
  );
}
