import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareAthenaHQPage() {
  usePageMeta({
    title:
      'AiVIS Cite Ledger vs AthenaHQ: AI Citation Infrastructure vs Multi-Engine Visibility (2026)',
    description:
      'AthenaHQ provides multi-engine AI visibility for agencies. AiVIS Cite Ledger adds structural auditing, triple-check consensus validation, and automated GitHub PR remediation.',
    path: '/compare/aivis-vs-athenahq',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline:
          'AiVIS Cite Ledger vs AthenaHQ: AI Citation Infrastructure vs Agency AI Visibility',
        description:
          'AthenaHQ targets SEO agencies with multi-engine AI visibility and workflow tools. AiVIS Cite Ledger provides deeper structural auditing with evidence-locked findings and automated code fixes, with its own Agency tier for multi-site management.',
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
            name: 'What is the difference between AiVIS Cite Ledger and AthenaHQ?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'AthenaHQ focuses on multi-engine AI visibility for SEO agencies — tracking citation presence and providing workflow tools for client reporting. AiVIS Cite Ledger audits structural root causes (DOM extractability, schema, entity clarity) with triple-check consensus validation, and generates automated GitHub PRs for remediation. AiVIS provides deeper structural diagnosis and a full fix pipeline.',
            },
          },
        ],
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs AthenaHQ', path: '/compare/aivis-vs-athenahq' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs Agency AI Visibility Platform
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs AthenaHQ
          </h1>
          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              AthenaHQ is an AI visibility platform built for SEO agencies, with multi-engine
              tracking and client reporting workflows.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger combines deep structural auditing with triple-check consensus
              validation and automated code remediation — including an Agency tier for multi-site
              management.
            </strong>
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">
              Agency-First vs. Infrastructure-First
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              AthenaHQ was designed from the ground up for agency workflows: client seat management,
              white-label reporting, and multi-engine AI visibility dashboards. For agencies that
              need to demonstrate AI visibility ROI to clients and track performance across many
              domains, AthenaHQ's reporting layer is a meaningful differentiator.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger also has an Agency tier with multi-site management. Its structural
              advantage is the audit depth — DOM extractability parsing, JSON-LD schema validation,
              entity coherence scoring, and triple-check consensus across three AI models — combined
              with Score Fix automated PR generation. Agencies that need to show clients not just
              where they stand but exactly what is preventing AI citation and an automated fix for
              each gap will find AiVIS Cite Ledger's evidence-chain depth difficult to replicate.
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
                      AthenaHQ
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'Multi-engine AI visibility tracking',
                      'Per-audit across ChatGPT, Perplexity, Google, Claude',
                      'Core: multi-engine tracking for agencies',
                      true,
                      true,
                    ],
                    [
                      'Agency / multi-site management',
                      'Agency tier with multi-tenant governance',
                      'Agency-first with client seat management',
                      true,
                      true,
                    ],
                    [
                      'Client reporting',
                      'Audit reports with evidence chains',
                      'White-label client reporting dashboards',
                      true,
                      true,
                    ],
                    [
                      'Structural extractability audit',
                      'Full DOM + JSON-LD for AI extraction layer',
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
                      'Author, org, product entity coherence',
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
                      'Every finding hash-locked to artifact',
                      'Performance metrics and trend data',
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
                  ].map(([feature, aivis, athena, aivisYes, athenaYes], i) => (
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
                        {athenaYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {athena as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center mb-10">
            <h3 className="text-2xl font-bold mb-3 text-white">Go Beyond the Dashboard</h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              Run a free structural audit. Evidence-locked findings, diagnostic dimensions, and
              automated fixes your team can merge.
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
                ['vs Omnia', '/compare/aivis-vs-omnia'],
                ['vs xSeek', '/compare/aivis-vs-xseek'],
                ['vs Elmo', '/compare/aivis-vs-elmo'],
                ['vs Semrush', '/compare/aivis-vs-semrush'],
                ['vs Ahrefs', '/compare/aivis-vs-ahrefs'],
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
            AthenaHQ is an independent product. This comparison reflects publicly available feature
            information as of June 2026. AiVIS Cite Ledger is not affiliated with AthenaHQ.
          </p>
        </div>
      </section>
    </div>
  );
}
