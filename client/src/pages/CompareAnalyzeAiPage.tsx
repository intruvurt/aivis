import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareAnalyzeAiPage() {
  usePageMeta({
    title:
      'AiVIS Cite Ledger vs Analyze AI: AI Citation Infrastructure vs Visibility + Attribution (2026)',
    description:
      'Analyze AI combines AI visibility with attribution analytics. AiVIS Cite Ledger audits structural root causes and fixes them with automated GitHub PRs. Different depth of diagnosis and remediation.',
    path: '/compare/aivis-vs-analyze-ai',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline:
          'AiVIS Cite Ledger vs Analyze AI: AI Citation Infrastructure vs AI Visibility Analytics',
        description:
          'Analyze AI focuses on AI visibility tracking and attribution analytics. AiVIS Cite Ledger audits the structural layer — DOM extractability, schema, entity clarity — and generates automated fixes. Visibility analytics vs. structural infrastructure.',
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
        datePublished: '2026-06-27',
        dateModified: '2026-06-27',
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Analyze AI', path: '/compare/aivis-vs-analyze-ai' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs AI Visibility + Attribution Analytics
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs Analyze AI
          </h1>
          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              Analyze AI tracks AI visibility and adds attribution analytics — connecting AI
              mentions to traffic and conversion signals.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger audits the structural reasons AI systems cite or skip your content,
              and generates automated code fixes for each gap.
            </strong>
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">Attribution vs. Structural Audit</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              Analyze AI's attribution layer is genuinely differentiated — connecting AI mention
              visibility to downstream traffic and conversion signals is a meaningful capability for
              teams that need to demonstrate business ROI from AI presence. If your primary need is
              reporting the business impact of AI citations to stakeholders, Analyze AI's analytics
              depth serves that goal well.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger operates upstream. Before attribution can be measured, content must
              be structurally extractable. AiVIS Cite Ledger audits those structural preconditions —
              DOM parsability, JSON-LD schema completeness, entity clarity, answer block density —
              and closes the gaps with automated GitHub PRs. For teams asking "why are AI systems
              not citing us," AiVIS provides the causal chain, not just the outcome metrics.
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
                      Analyze AI
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'AI citation / mention tracking',
                      'Live citation verification per audit',
                      'Ongoing AI mention tracking',
                      true,
                      true,
                    ],
                    [
                      'Attribution analytics',
                      'Audit history; business attribution not primary focus',
                      'AI mention → traffic/conversion attribution',
                      false,
                      true,
                    ],
                    [
                      'Competitive visibility',
                      'Competitor scans available',
                      'Cross-brand AI visibility benchmarking',
                      true,
                      true,
                    ],
                    [
                      'Structural extractability audit',
                      'Full DOM + JSON-LD for AI extraction',
                      'Optimization guidance, not structural audit',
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
                      '3 AI models, peer critique, gate',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Evidence trail',
                      'Hash-locked artifact per finding',
                      'Analytics dashboards and reports',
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
                  ].map(([feature, aivis, analyze, aivisYes, analyzeYes], i) => (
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
                        {analyzeYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {analyze as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center mb-10">
            <h3 className="text-2xl font-bold mb-3 text-white">
              Audit the Cause, Not Just the Outcome
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              Attribution shows you the result. AiVIS Cite Ledger shows you why — and closes each
              structural gap with automated, evidence-backed fixes.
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
                ['vs Clearscope', '/compare/aivis-vs-clearscope'],
                ['vs HubSpot', '/compare/aivis-vs-hubspot'],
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
            Analyze AI (TryAnalyze) is an independent product. This comparison reflects publicly
            available feature information as of June 2026. AiVIS Cite Ledger is not affiliated with
            Analyze AI.
          </p>
        </div>
      </section>
    </div>
  );
}
