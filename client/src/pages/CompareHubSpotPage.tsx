import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareHubSpotPage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger vs HubSpot: AI Citation Readiness vs Marketing Suite (2026)',
    description:
      'HubSpot is a CRM and marketing platform with basic SEO tools. AiVIS Cite Ledger audits whether AI answer engines can read, trust, and cite your website. Different tools, different layers.',
    path: '/compare/aivis-vs-hubspot',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: 'AiVIS Cite Ledger vs HubSpot: AI Citation Infrastructure vs Marketing Platform',
        description:
          'HubSpot provides CRM, email marketing, landing pages, and basic on-page SEO suggestions. AiVIS Cite Ledger audits the structural layer that determines whether AI answer engines cite your content. These tools operate on different layers.',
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
            name: 'Does HubSpot measure AI citation readiness?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. HubSpot provides on-page SEO suggestions, content optimization recommendations, and Google Search Console integration. It does not audit content extractability for AI systems, verify citation presence across LLMs, validate JSON-LD schema for AI consumption, or run multi-model consensus validation.',
            },
          },
          {
            '@type': 'Question',
            name: 'Is AiVIS Cite Ledger a HubSpot alternative?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. HubSpot is a comprehensive CRM and marketing platform. AiVIS Cite Ledger is specialized AI Citation Observability Infrastructure. They solve different problems and serve different workflows. HubSpot manages your marketing operations; AiVIS Cite Ledger audits your AI visibility infrastructure.',
            },
          },
        ],
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs HubSpot', path: '/compare/aivis-vs-hubspot' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs All-in-One Marketing Suite
          </p>

          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs HubSpot
          </h1>

          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              HubSpot is a CRM and inbound marketing platform with SEO and content tools.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger is AI Citation Observability Infrastructure that audits why AI
              answer engines do or do not cite your content.
            </strong>{' '}
            HubSpot manages your marketing operations. AiVIS Cite Ledger audits your AI extraction
            layer.
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">
              What HubSpot's SEO Tools Actually Cover
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              HubSpot's SEO tools are part of its broader Content Hub. They provide on-page
              optimization recommendations, topic cluster mapping, internal link suggestions, Google
              Search Console integration, and basic content grading. These signals are oriented
              entirely toward Google's traditional ranking algorithm — they tell you whether a page
              follows on-page SEO best practices.
            </p>
            <p className="text-white/70 leading-relaxed">
              HubSpot's AI tools focus on content generation, email personalization, and CRM
              automation. None of HubSpot's AI features audit the structural layer that determines
              whether ChatGPT, Perplexity, or Claude can parse and cite your content. The gap
              between "optimized for Google" and "extractable by AI answer engines" is where AiVIS
              Cite Ledger operates.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What HubSpot Is Built For</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              HubSpot is a CRM and marketing platform covering contacts, deals, email campaigns,
              landing pages, blog publishing, social scheduling, ad management, and reporting
              dashboards. Its Content Hub provides AI-assisted writing, SEO recommendations, and
              content strategy tooling. It integrates across the full marketing and sales funnel.
            </p>
            <p className="text-white/70 leading-relaxed">
              HubSpot is excellent at managing the operational side of content marketing. It is not
              designed to audit content extractability for AI systems, validate JSON-LD schema for
              machine consumption, run live citation verification across LLMs, or generate automated
              code fixes for structural AI visibility gaps.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What AiVIS Cite Ledger Adds</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              AiVIS Cite Ledger audits the structural preconditions for AI citation: DOM
              extractability, JSON-LD schema completeness, entity graph coherence, answer block
              density, and brand trust signals. It then verifies actual citation presence across
              ChatGPT, Perplexity, and Google AI Overviews using triple-check consensus validation
              across three AI models simultaneously.
            </p>
            <p className="text-white/70 leading-relaxed">
              Every finding is hash-locked to a specific evidence artifact in the AiVIS Cite Ledger.
              Score Fix tier generates GitHub PRs that implement structural fixes. This is not
              content marketing tooling — it is infrastructure for the AI answer engine layer that
              sits upstream of traditional search.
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
                      HubSpot
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'CRM and contact management',
                      'Not in scope',
                      'Core product: contacts, deals, pipelines',
                      false,
                      true,
                    ],
                    [
                      'Email marketing',
                      'Not in scope',
                      'Full email campaigns with automation',
                      false,
                      true,
                    ],
                    [
                      'Landing page builder',
                      'Not in scope',
                      'Drag-and-drop landing page creation',
                      false,
                      true,
                    ],
                    [
                      'Social media scheduling',
                      'Not in scope',
                      'Multi-channel social publishing',
                      false,
                      true,
                    ],
                    [
                      'On-page SEO recommendations',
                      'Not a focus (AI layer differs from Google)',
                      'Topic clusters, keyword suggestions, meta guidance',
                      false,
                      true,
                    ],
                    [
                      'AI content generation',
                      'Not a focus (audits existing content)',
                      'AI-assisted writing for blogs, emails, CTAs',
                      false,
                      true,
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
                      'Author, org, product entity coherence for AI',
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
                      'Multi-model validation',
                      'Triple-Check: 3 AI models, peer critique, gate',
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
                      'MCP protocol',
                      'AI agents can invoke tools programmatically',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Evidence trail',
                      'Every finding hash-locked to artifact',
                      'Content performance analytics',
                      true,
                      false,
                    ],
                    [
                      'Free tier',
                      'Observer: 3 audits/mo, full fidelity',
                      'Free CRM tier with limited marketing tools',
                      true,
                      true,
                    ],
                  ].map(([feature, aivis, hubspot, aivisYes, hubspotYes], i) => (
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
                        {hubspotYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {hubspot as string}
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
                <h3 className="text-lg font-bold text-blue-300 mb-2">Use HubSpot When</h3>
                <ul className="space-y-2 text-sm text-white/70">
                  <li>You need CRM, contact management, and sales pipeline tools</li>
                  <li>You want integrated email, social, and ad campaign management</li>
                  <li>Your team needs AI-assisted content generation workflows</li>
                  <li>You want an all-in-one platform for inbound marketing</li>
                  <li>You're optimizing for traditional search via topic clusters</li>
                </ul>
              </div>
              <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.06] p-5">
                <h3 className="text-lg font-bold text-cyan-300 mb-2">Use AiVIS Cite Ledger When</h3>
                <ul className="space-y-2 text-sm text-white/70">
                  <li>You need to audit AI extractability of your existing content</li>
                  <li>You want live citation verification across ChatGPT, Perplexity, Claude</li>
                  <li>You need schema and entity clarity auditing for AI consumption</li>
                  <li>You want evidence-locked findings with automated code fixes</li>
                  <li>You're competing for AI answer engine citations, not just Google rankings</li>
                </ul>
              </div>
            </div>
            <p className="text-sm text-white/55 mt-4">
              HubSpot and AiVIS Cite Ledger are not competitive — they serve fundamentally different
              functions. HubSpot runs your marketing operations. AiVIS Cite Ledger audits whether
              the content those operations produce is structurally ready to be cited by AI answer
              engines.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-4 text-white">Frequently Asked Questions</h2>
            <div className="space-y-4">
              {[
                {
                  q: 'Does HubSpot have AI visibility or AEO features?',
                  a: "HubSpot's AI tools focus on content generation, personalization, and CRM automation. HubSpot does not audit content extractability for AI answer engines, run citation verification across ChatGPT or Perplexity, validate JSON-LD schema for AI consumption, or generate automated structural fixes. Its SEO features are oriented toward Google's traditional ranking algorithm.",
                },
                {
                  q: 'Can HubSpot replace AiVIS Cite Ledger for AI visibility?',
                  a: 'No. HubSpot is a marketing platform. AiVIS Cite Ledger is AI Citation Observability Infrastructure. They do not overlap in function. HubSpot helps you create and distribute content. AiVIS Cite Ledger audits whether that content is structurally ready to be parsed and cited by ChatGPT, Perplexity, Claude, and Gemini.',
                },
                {
                  q: 'I already use HubSpot. Do I still need AiVIS Cite Ledger?',
                  a: 'If AI answer engine citations matter to your business — and they increasingly do, as AI search displaces traditional blue-link clicks — yes. HubSpot does not audit the AI extraction layer. AiVIS Cite Ledger audits exactly that layer and fixes the structural gaps that prevent AI citation.',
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
              Audit What HubSpot Cannot Measure
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              HubSpot optimizes your marketing operations. AiVIS Cite Ledger audits whether the
              content it produces is actually being cited by AI answer engines — and fixes it when
              it is not.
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
                ['vs Semrush', '/compare/aivis-vs-semrush'],
                ['vs Ahrefs', '/compare/aivis-vs-ahrefs'],
                ['vs Clearscope', '/compare/aivis-vs-clearscope'],
                ['vs Peec.ai', '/compare/aivis-vs-peec-ai'],
                ['vs Profound', '/compare/aivis-vs-profound'],
                ['vs Otterly', '/compare/aivis-vs-otterly'],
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
            HubSpot is a trademark of HubSpot, Inc. This comparison reflects publicly available
            feature information as of June 2026. AiVIS Cite Ledger is not affiliated with HubSpot.
          </p>
        </div>
      </section>
    </div>
  );
}
