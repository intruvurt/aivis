import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function ComparePeecAiPage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger vs Peec.ai: AI Visibility Audit vs AI Brand Monitoring (2026)',
    description:
      'Peec.ai monitors AI brand mentions across LLMs. AiVIS Cite Ledger audits the structural root causes — extractability, schema, entity clarity — and fixes them. Monitoring vs. remediation.',
    path: '/compare/aivis-vs-peec-ai',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: 'AiVIS Cite Ledger vs Peec.ai: AI Citation Infrastructure vs AI Brand Monitoring',
        description:
          'Peec.ai tells you where your brand appears across AI outputs. AiVIS Cite Ledger diagnoses why you are or are not being cited and fixes the structural causes. Observation vs. infrastructure.',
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
            name: 'What is the difference between AiVIS Cite Ledger and Peec.ai?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Peec.ai monitors AI brand mentions — it shows where your brand appears across AI outputs. AiVIS Cite Ledger is structural infrastructure: it audits extractability, entity clarity, and schema, then generates evidence-backed fixes. Monitoring tells you the score. Infrastructure changes it.',
            },
          },
          {
            '@type': 'Question',
            name: 'Does Peec.ai audit content extractability for AI?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. Peec.ai monitors AI output mentions. It does not audit DOM structure for AI consumption, validate JSON-LD schema, score entity clarity, run triple-check consensus validation, or generate automated code fixes for structural gaps.',
            },
          },
        ],
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Peec.ai', path: '/compare/aivis-vs-peec-ai' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs AI Brand Monitoring
          </p>

          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs Peec.ai
          </h1>

          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              Peec.ai monitors where your brand appears in AI-generated outputs.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger audits why — and fixes the structural causes.
            </strong>{' '}
            Both are in the AI visibility category. The difference is observation versus
            infrastructure.
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">Monitoring vs. Infrastructure</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              Peec.ai and AiVIS Cite Ledger both operate in the AI brand visibility space, which
              makes this comparison meaningful. Peec.ai queries AI systems on your behalf and
              reports whether your brand was mentioned. That data is valuable — knowing your share
              of voice across ChatGPT, Perplexity, and Gemini tells you where you stand relative to
              competitors.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger starts one layer upstream. Before your brand can appear in AI
              outputs, your content must be structurally parseable by AI systems — correct DOM
              structure, clean JSON-LD schema, coherent entity graph, answer blocks AI extractors
              can quote cleanly. AiVIS Cite Ledger audits and remediates those structural
              preconditions, then verifies the result with live citation testing. Monitoring shows
              the gap. Infrastructure closes it.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What Peec.ai Does</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              Peec.ai is an AI search monitoring platform. It tracks brand visibility across AI
              systems by running structured queries and measuring where brands are mentioned,
              recommended, or cited. It provides share-of-voice metrics, competitive comparison
              across brands, and trend tracking over time. The primary output is observational: a
              dashboard showing your AI visibility score relative to competitors.
            </p>
            <p className="text-white/70 leading-relaxed">
              Peec.ai does not diagnose the structural reasons behind a visibility gap, does not
              audit content extractability, validate schema, or score entity clarity. It reports the
              outcome — not the cause.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What AiVIS Cite Ledger Does</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              AiVIS Cite Ledger is AI Citation Observability Infrastructure. It audits eight
              structural dimensions that determine whether AI systems can extract and cite your
              content: crawlability, DOM extractability, schema completeness, AI interpretability,
              entity clarity, answer block density, external authority signals, and live citation
              presence. Every finding is hash-locked to a specific evidence artifact in the AiVIS
              Cite Ledger.
            </p>
            <p className="text-white/70 leading-relaxed">
              The Score Fix tier generates GitHub pull requests that implement structural fixes
              directly. Triple-Check consensus validation runs your audit through three AI models
              with peer critique and a validation gate before scoring. The result is not a brand
              mention count — it is a causal map of what prevents AI citation and a remediation
              pipeline to close each gap.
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
                      Peec.ai
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'AI brand mention monitoring',
                      'Via live citation verification per audit',
                      'Core product: share-of-voice dashboard',
                      true,
                      true,
                    ],
                    [
                      'Competitive brand comparison',
                      'Competitor scans available',
                      'Cross-brand visibility benchmarking',
                      true,
                      true,
                    ],
                    [
                      'Trend tracking over time',
                      'Audit history and drift detection',
                      'Ongoing AI mention trend graphs',
                      true,
                      true,
                    ],
                    [
                      'Root cause diagnosis',
                      'Structural audit: DOM, schema, entity, extractability',
                      'Not available — monitors output, not cause',
                      true,
                      false,
                    ],
                    [
                      'Content extractability audit',
                      'Full DOM + JSON-LD parsing for AI consumption',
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
                      'Author, org, product entity coherence',
                      'Not measured',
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
                      'Evidence trail',
                      'Every finding hash-locked to evidence artifact',
                      'Mention counts and share-of-voice metrics',
                      true,
                      false,
                    ],
                    [
                      'MCP protocol',
                      'AI agents can invoke tools programmatically',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Free tier',
                      'Observer: 3 audits/mo, full fidelity',
                      'Limited free access',
                      true,
                      false,
                    ],
                  ].map(([feature, aivis, peec, aivisYes, peecYes], i) => (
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
                        {peecYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {peec as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">When to Use Each</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-blue-400/20 bg-blue-500/[0.06] p-5">
                <h3 className="text-lg font-bold text-blue-300 mb-2">Use Peec.ai When</h3>
                <ul className="space-y-2 text-sm text-white/70">
                  <li>You need ongoing share-of-voice tracking across AI platforms</li>
                  <li>You want competitive brand visibility benchmarking</li>
                  <li>Your primary need is monitoring output, not diagnosing causes</li>
                  <li>You want trend dashboards for executive reporting</li>
                </ul>
              </div>
              <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.06] p-5">
                <h3 className="text-lg font-bold text-cyan-300 mb-2">Use AiVIS Cite Ledger When</h3>
                <ul className="space-y-2 text-sm text-white/70">
                  <li>You need to understand why AI systems are not citing you</li>
                  <li>You want structural fixes — not just scores</li>
                  <li>You need evidence-locked audit findings per page</li>
                  <li>You want automated code changes that close structural gaps</li>
                  <li>You need citation validation across multiple AI models simultaneously</li>
                </ul>
              </div>
            </div>
            <p className="text-sm text-white/55 mt-4">
              The best teams use both: Peec.ai for continuous monitoring of AI share-of-voice, AiVIS
              Cite Ledger for structural audits when visibility gaps appear. Monitoring finds the
              problem. Infrastructure solves it.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-4 text-white">Frequently Asked Questions</h2>
            <div className="space-y-4">
              {[
                {
                  q: 'What is the difference between AiVIS Cite Ledger and Peec.ai?',
                  a: 'Peec.ai monitors where your brand appears in AI-generated outputs — share of voice, mention frequency, competitive positioning. AiVIS Cite Ledger audits the structural reasons behind those results: content extractability, schema completeness, entity clarity, and generates automated fixes. One is a dashboard. The other is infrastructure.',
                },
                {
                  q: 'Can I use Peec.ai and AiVIS Cite Ledger together?',
                  a: 'Yes — and this is the recommended stack. Use Peec.ai for ongoing share-of-voice monitoring. When Peec.ai shows a visibility gap, use AiVIS Cite Ledger to diagnose the structural cause and remediate with evidence-backed fixes. Monitoring surfaces the gap; infrastructure closes it.',
                },
                {
                  q: 'Does AiVIS Cite Ledger track AI brand mentions over time?',
                  a: 'AiVIS Cite Ledger runs live citation verification as part of each audit and stores findings in the AiVIS Cite Ledger. Trend tracking and continuous monitoring are available at higher tiers. The primary product is structural auditing with remediation, not continuous mention tracking.',
                },
              ].map((faq, i) => (
                <div key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
                  <h3 className="font-bold text-white mb-2">{faq.q}</h3>
                  <p className="text-sm text-white/65 leading-relaxed">{faq.a}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-r from-cyan-500/[0.08] to-violet-500/[0.08] p-8 text-center">
            <h3 className="text-2xl font-bold mb-3 text-white">
              Find Out Why You Are Not Being Cited
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              Monitoring shows the gap. AiVIS Cite Ledger closes it. Run a free structural audit and
              see exactly what prevents ChatGPT, Perplexity, and Claude from citing your content.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-6 py-3 font-bold text-white shadow-lg hover:bg-cyan-400 transition"
            >
              Run Free AI Visibility Audit <ArrowRight className="h-4 w-4" />
            </Link>
          </section>

          <section className="mt-10">
            <h3 className="text-lg font-semibold text-white/80 mb-4">
              Compare AiVIS Cite Ledger with other tools
            </h3>
            <div className="flex flex-wrap gap-3">
              {[
                ['vs Otterly', '/compare/aivis-vs-otterly'],
                ['vs Profound', '/compare/aivis-vs-profound'],
                ['vs Clearscope', '/compare/aivis-vs-clearscope'],
                ['vs Semrush', '/compare/aivis-vs-semrush'],
                ['vs HubSpot', '/compare/aivis-vs-hubspot'],
                ['vs Ahrefs', '/compare/aivis-vs-ahrefs'],
                ['vs RankScale', '/compare/aivis-vs-rankscale'],
                ['vs Reaudit', '/compare/aivis-vs-reaudit'],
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
            Peec.ai is an independent product. This comparison reflects publicly available feature
            information as of June 2026. AiVIS Cite Ledger is not affiliated with Peec.ai.
          </p>
        </div>
      </section>
    </div>
  );
}
