import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareOmniaPage() {
  usePageMeta({
    title:
      'AiVIS Cite Ledger vs Omnia: AI Visibility Infrastructure vs Tracking + Action Plans (2026)',
    description:
      'Omnia tracks AI visibility and provides action plans. AiVIS Cite Ledger audits structural root causes, verifies citations with triple-check consensus, and remediates with automated code fixes.',
    path: '/compare/aivis-vs-omnia',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline:
          'AiVIS Cite Ledger vs Omnia: AI Citation Infrastructure vs AI Visibility Workflow',
        description:
          'Omnia combines AI visibility tracking with guided action plans. AiVIS Cite Ledger goes deeper: eight structural diagnostic dimensions, triple-check consensus validation, hash-locked evidence artifacts, and automated GitHub PR remediation.',
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
        datePublished: '2026-06-27',
        dateModified: '2026-06-27',
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'What is the difference between AiVIS Cite Ledger and Omnia?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Omnia provides AI visibility tracking combined with guided action plans. AiVIS Cite Ledger is structural infrastructure: it audits extractability, entity clarity, schema completeness, and runs triple-check consensus validation across three AI models simultaneously, then generates automated code fixes via GitHub PR. AiVIS goes deeper on diagnosis and has a full automated remediation pipeline.',
            },
          },
          {
            '@type': 'Question',
            name: 'Does Omnia fix structural AI visibility gaps?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Omnia provides action plans and workflow guidance. AiVIS Cite Ledger goes further: it generates GitHub pull requests with evidence-backed structural fixes. For teams who need automated remediation rather than manual action plans, AiVIS Cite Ledger provides a complete fix pipeline.',
            },
          },
        ],
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Omnia', path: '/compare/aivis-vs-omnia' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs AI Visibility Workflow Platform
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs Omnia
          </h1>
          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              Omnia combines AI visibility tracking with guided action plans and workflow tools.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger audits the structural root causes and closes them with automated
              code fixes.
            </strong>{' '}
            Both operate in the AI visibility layer. The difference is depth of diagnosis and
            automated remediation.
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">Action Plans vs. Automated Fixes</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              Omnia's workflow approach — tracking AI visibility metrics and producing prioritized
              action plans — is genuinely useful for marketing and content teams that want
              structured guidance on improving AI presence. The action plan model works well for
              teams with developers who can implement recommendations.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger eliminates the implementation gap entirely. Its Score Fix tier
              generates GitHub pull requests with evidence-locked structural fixes — the action plan
              becomes a merged PR. For engineering-led teams or agencies managing multiple clients,
              that pipeline replaces a manual handoff with automated remediation.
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
                      Omnia
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'AI visibility tracking',
                      'Per-audit citation history + drift detection',
                      'Core product: ongoing AI visibility tracking',
                      true,
                      true,
                    ],
                    [
                      'Competitive benchmarking',
                      'Competitor scans available',
                      'Cross-brand AI visibility comparison',
                      true,
                      true,
                    ],
                    [
                      'Action plans / recommendations',
                      'Evidence-linked findings per diagnostic dimension',
                      'Guided action plans with prioritization',
                      true,
                      true,
                    ],
                    [
                      'Content extractability audit',
                      'Full DOM + JSON-LD parsing for AI extraction',
                      'General optimization guidance',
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
                      'Every finding hash-locked to artifact in Cite Ledger',
                      'Workflow-level reporting',
                      true,
                      false,
                    ],
                    [
                      'Automated code fixes',
                      'Score Fix: evidence-linked GitHub PRs',
                      'Action plans require manual implementation',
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
                      'Agency / multi-tenant',
                      'Agency tier with multi-site management',
                      'Agency workflow tooling',
                      true,
                      true,
                    ],
                    [
                      'Free tier',
                      'Observer: 3 audits/mo, full fidelity',
                      'Varies by plan',
                      true,
                      false,
                    ],
                  ].map(([feature, aivis, omnia, aivisYes, omniaYes], i) => (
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
                        {omniaYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {omnia as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center mb-10">
            <h3 className="text-2xl font-bold mb-3 text-white">From Action Plan to Merged PR</h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              AiVIS Cite Ledger audits the structural causes and generates the fix. Run a free audit
              and see evidence-locked findings across eight AI visibility dimensions.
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
                ['vs xSeek', '/compare/aivis-vs-xseek'],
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
            Omnia is an independent product. This comparison reflects publicly available feature
            information as of June 2026. AiVIS Cite Ledger is not affiliated with Omnia.
          </p>
        </div>
      </section>
    </div>
  );
}
