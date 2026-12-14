import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareClearscopePage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger vs Clearscope: AI Citation Readiness vs Content Grading (2026)',
    description:
      'Clearscope grades content for keyword coverage. AiVIS Cite Ledger audits whether AI answer engines can read, trust, and cite your website. Two different optimization layers.',
    path: '/compare/aivis-vs-clearscope',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: 'AiVIS Cite Ledger vs Clearscope: AI Citation Observability vs Content Grading',
        description:
          'Clearscope uses NLP to grade keyword coverage for Google rankings. AiVIS Cite Ledger audits extractability, entity clarity, and schema completeness for AI answer engines. Different measurement layers for different discovery channels.',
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
            name: 'Is AiVIS Cite Ledger a Clearscope alternative?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. Clearscope grades content for keyword relevance in Google. AiVIS Cite Ledger audits whether ChatGPT, Perplexity, Claude, and Gemini can extract and cite your content. Complementary layers — one for search, one for AI answer engines.',
            },
          },
          {
            '@type': 'Question',
            name: 'Does Clearscope audit AI citation readiness?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. Clearscope optimizes for keyword coverage and content grading in traditional search. It does not audit content extractability for AI systems, verify citations across LLMs, or generate automated schema fixes.',
            },
          },
          {
            '@type': 'Question',
            name: 'Can Clearscope tell me if ChatGPT cites my site?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. Clearscope was built for keyword-based search ranking. AiVIS Cite Ledger runs live citation verification across ChatGPT, Perplexity, Claude, and Gemini, with triple-check consensus validation.',
            },
          },
        ],
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Clearscope', path: '/compare/aivis-vs-clearscope' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Observability vs Content Grading Platform
          </p>

          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs Clearscope
          </h1>

          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              Clearscope grades content for keyword coverage and NLP term density.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger audits whether AI answer engines can read, trust, and cite your
              website.
            </strong>{' '}
            Both matter. They operate on entirely different discovery layers.
          </p>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">
              Why Keyword Grading Misses the AI Layer
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              Clearscope was designed for an era when content quality was measured by keyword
              density relative to top-ranking Google documents. Its NLP grading system tells writers
              which terms to include to match the semantic fingerprint of current SERP winners. That
              signal is real and useful for traditional search.
            </p>
            <p className="text-white/70 leading-relaxed">
              AI answer engines evaluate something structurally different: can they extract a clean,
              attributable answer from your page? They parse DOM structure, JSON-LD schema, heading
              hierarchy, entity clarity, and brand trust signals — not keyword frequency. A page can
              score A+ in Clearscope and still be invisible to ChatGPT if the content is locked in
              JavaScript renders or lacks entity anchoring.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What Clearscope Measures</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              Clearscope is a content optimization platform built around NLP-driven keyword grading.
              It analyzes top-ranking pages for a target keyword and produces a list of related
              terms your content should include. Content receives a letter grade (A+ to F) based on
              term coverage. It integrates with Google Docs, WordPress, and most CMS platforms.
            </p>
            <p className="text-white/70 leading-relaxed">
              Clearscope does not test whether AI systems can parse your content, verify citation
              presence across LLMs, audit schema markup, or measure entity coherence. Its grade
              reflects Google-oriented relevance signals, not AI extractability.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What AiVIS Cite Ledger Measures</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              AiVIS Cite Ledger is AI Citation Observability Infrastructure. It audits eight
              structural dimensions: crawl accessibility, content extractability, schema and
              structured data completeness, AI interpretability, entity clarity, answer block
              density, external authority signals, and citation presence across live AI systems.
              Every finding is hash-locked to a specific evidence artifact — not a confidence score.
            </p>
            <p className="text-white/70 leading-relaxed">
              On the Score Fix tier, AiVIS Cite Ledger generates GitHub pull requests that implement
              structural fixes. It verifies citations live across ChatGPT web search, Perplexity,
              and Google AI Overviews with triple-check consensus validation across three AI models.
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
                      Clearscope
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'NLP keyword grading',
                      'Not a focus',
                      'Letter-grade content scoring vs SERP leaders',
                      false,
                      true,
                    ],
                    [
                      'Content brief generation',
                      'Not a focus',
                      'Term-coverage briefs for writers',
                      false,
                      true,
                    ],
                    [
                      'CMS / Google Docs integration',
                      'GitHub PR generation for fixes',
                      'WordPress, Google Docs, HubSpot plugins',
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
                      'Author, org, and product entity coherence',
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
                      'Score Fix generates evidence-linked GitHub PRs',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Answer block density',
                      'Evaluates quotable answer block structure',
                      'Not measured',
                      true,
                      false,
                    ],
                    [
                      'Free tier',
                      'Observer: 3 audits/mo, full fidelity',
                      'No free tier (paid plans from ~$170/mo)',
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
                      'Every finding hash-locked to evidence artifact',
                      'Grade with term suggestions only',
                      true,
                      false,
                    ],
                  ].map(([feature, aivis, clearscope, aivisYes, clearscopeYes], i) => (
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
                        {clearscopeYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {clearscope as string}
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
                <h3 className="text-lg font-bold text-blue-300 mb-2">Use Clearscope When</h3>
                <ul className="space-y-2 text-sm text-white/70">
                  <li>You need to optimize content for Google keyword rankings</li>
                  <li>Writers need guided briefs with term-coverage targets</li>
                  <li>You want CMS-integrated content scoring workflows</li>
                  <li>Your primary channel is traditional organic search</li>
                </ul>
              </div>
              <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.06] p-5">
                <h3 className="text-lg font-bold text-cyan-300 mb-2">Use AiVIS Cite Ledger When</h3>
                <ul className="space-y-2 text-sm text-white/70">
                  <li>You need to know if AI systems can extract and cite your content</li>
                  <li>You want live citation verification across ChatGPT, Perplexity, Claude</li>
                  <li>You need schema and entity clarity auditing for AI consumption</li>
                  <li>You want automated fixes pushed directly to your repository</li>
                  <li>You need evidence-locked findings, not confidence scores</li>
                </ul>
              </div>
            </div>
            <p className="text-sm text-white/55 mt-4">
              The practical stack: Clearscope for content writers targeting Google rankings. AiVIS
              Cite Ledger for technical teams and content strategists targeting AI answer engine
              citations. These tools address different moments in the content lifecycle.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-4 text-white">Frequently Asked Questions</h2>
            <div className="space-y-4">
              {[
                {
                  q: 'Is AiVIS Cite Ledger a Clearscope alternative?',
                  a: 'No. Clearscope optimizes content for keyword coverage in Google. AiVIS Cite Ledger audits structural readiness for AI answer engines — extractability, entity clarity, schema completeness, and live citation verification. They target different discovery channels and solve different problems.',
                },
                {
                  q: 'Can Clearscope help me get cited by ChatGPT or Perplexity?',
                  a: 'Clearscope does not measure AI extractability, run citation verification across LLMs, or audit structured data for machine consumption. Keyword coverage that satisfies Google does not guarantee AI systems can parse and cite your content.',
                },
                {
                  q: 'What does AiVIS Cite Ledger do that Clearscope cannot?',
                  a: 'AiVIS Cite Ledger audits DOM structure for AI extraction, validates JSON-LD schema completeness, scores entity clarity, runs live citation tests across ChatGPT, Perplexity, and Google, applies triple-check consensus validation, and generates GitHub PRs with evidence-backed fixes.',
                },
                {
                  q: 'Do I need both Clearscope and AiVIS Cite Ledger?',
                  a: 'If you want to win both in traditional search and AI answer engines, yes. Clearscope tells you how to write content Google will rank. AiVIS Cite Ledger tells you whether ChatGPT, Perplexity, and Claude will cite it. The optimization signals are different at each layer.',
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
              See What Clearscope Cannot Measure
            </h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              Run a free AI visibility audit. Find out exactly how ChatGPT, Perplexity, Claude, and
              Gemini read your site — with evidence-linked findings and prioritized structural
              fixes.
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
                ['vs Profound', '/compare/aivis-vs-profound'],
                ['vs Otterly', '/compare/aivis-vs-otterly'],
                ['vs Peec.ai', '/compare/aivis-vs-peec-ai'],
                ['vs HubSpot', '/compare/aivis-vs-hubspot'],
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
            Clearscope is a trademark of Clearscope Inc. This comparison reflects publicly available
            feature information as of June 2026. AiVIS Cite Ledger is not affiliated with
            Clearscope.
          </p>
        </div>
      </section>
    </div>
  );
}
