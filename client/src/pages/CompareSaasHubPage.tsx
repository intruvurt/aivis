import React from 'react';
import { CheckCircle2, XCircle, Minus, ArrowRight, ExternalLink } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Link } from 'react-router-dom';
import { buildBreadcrumbSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

export default function CompareSaasHubPage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger vs SaaSHub: AI Citation Audit vs Software Discovery Platform (2026)',
    description:
      'SaaSHub is a software discovery and comparison platform. AiVIS Cite Ledger is AI Citation Observability Infrastructure. One lists tools; the other audits AI visibility for your content.',
    path: '/compare/aivis-vs-saashub',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: 'AiVIS Cite Ledger vs SaaSHub: What They Do and How They Differ',
        description:
          'SaaSHub is a software discovery marketplace where users compare tools. AiVIS Cite Ledger is an AI Citation Observability Infrastructure product listed on SaaSHub. They are not competitors — they operate on entirely different sides of the software ecosystem.',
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
            name: 'What is the difference between AiVIS Cite Ledger and SaaSHub?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'SaaSHub is a software discovery platform where users find and compare SaaS tools. AiVIS Cite Ledger is an AI Citation Observability Infrastructure product that audits whether AI answer engines can extract and cite your content. AiVIS Cite Ledger is listed on SaaSHub — they are not competitors.',
            },
          },
          {
            '@type': 'Question',
            name: 'Is AiVIS Cite Ledger listed on SaaSHub?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Yes. AiVIS Cite Ledger is listed on SaaSHub as an AEO and AI citation readiness platform. SaaSHub aggregates user reviews, alternatives, and comparisons across thousands of software products including AiVIS Cite Ledger.',
            },
          },
          {
            '@type': 'Question',
            name: 'Can SaaSHub tell me if AI search engines cite my website?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. SaaSHub is a software discovery and comparison platform — it does not audit websites. AiVIS Cite Ledger audits content extractability, entity clarity, schema completeness, and runs live citation verification across ChatGPT, Perplexity, and Google AI Overviews.',
            },
          },
        ],
      },
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs SaaSHub', path: '/compare/aivis-vs-saashub' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-8 border border-white/10">
          <p className="text-sm font-semibold uppercase tracking-wider text-cyan-400 mb-4">
            AI Citation Infrastructure vs Software Discovery Marketplace
          </p>

          <h1 className="text-3xl sm:text-4xl font-extrabold mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-400">
            AiVIS Cite Ledger vs SaaSHub
          </h1>

          <p className="text-lg text-white/75 mb-8 leading-relaxed">
            <strong className="text-white">
              SaaSHub is a software discovery platform where teams find, compare, and review SaaS
              products.
            </strong>{' '}
            <strong className="text-white">
              AiVIS Cite Ledger is AI Citation Observability Infrastructure that audits whether AI
              answer engines cite your website.
            </strong>{' '}
            AiVIS Cite Ledger is listed on SaaSHub — they are not competitors.
          </p>

          {/* Context card */}
          <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.05] p-5 mb-10">
            <p className="text-sm text-amber-300/90 leading-relaxed">
              <strong>Why this page exists:</strong> Users searching "AiVIS vs SaaSHub" are
              typically trying to understand two things: (1) what AiVIS Cite Ledger actually does
              versus what SaaSHub is, or (2) whether they can find AI visibility tools on SaaSHub.
              This page answers both.
            </p>
          </div>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What SaaSHub Is</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              SaaSHub is a software comparison and discovery marketplace. It aggregates listings for
              thousands of SaaS products across categories — project management, marketing,
              developer tools, analytics, and more. Users browse alternatives, read community
              reviews, compare pricing tiers, and track products they are evaluating. SaaSHub is not
              a software product itself — it is a platform for discovering software products.
            </p>
            <p className="text-white/70 leading-relaxed">
              AiVIS Cite Ledger is listed on SaaSHub in the AEO, AI visibility, and citation
              readiness categories. If you found AiVIS Cite Ledger through SaaSHub, that is SaaSHub
              doing exactly what it is designed to do.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-3 text-white">What AiVIS Cite Ledger Is</h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              AiVIS Cite Ledger is AI Citation Observability Infrastructure. It audits the
              structural reasons why AI answer engines do or do not cite a website: content
              extractability, JSON-LD schema completeness, entity clarity, answer block density, and
              brand trust signals. It then verifies actual citation presence across ChatGPT,
              Perplexity, and Google AI Overviews using triple-check consensus validation.
            </p>
            <p className="text-white/70 leading-relaxed">
              Every audit finding is hash-locked to a specific evidence artifact in the AiVIS Cite
              Ledger. The Score Fix tier generates GitHub pull requests that implement structural
              fixes. The MCP protocol allows AI agents to invoke AiVIS Cite Ledger tools
              programmatically. This is infrastructure — not a discovery platform.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-4 text-white">What Each Platform Does</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse bg-white/[0.03] rounded-lg overflow-hidden">
                <thead className="bg-white/[0.06]">
                  <tr>
                    <th className="p-4 border-b border-white/10 font-semibold text-white/80 border-r border-r-white/10">
                      Function
                    </th>
                    <th className="p-4 border-b border-white/10 font-semibold text-cyan-300 border-r border-r-white/10">
                      AiVIS Cite Ledger
                    </th>
                    <th className="p-4 border-b border-white/10 font-semibold text-white/70">
                      SaaSHub
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {[
                    [
                      'Purpose',
                      'Audit and fix AI citation readiness',
                      'Discover and compare SaaS products',
                      false,
                      false,
                    ],
                    [
                      'Primary user',
                      'Marketing, content, and technical teams',
                      'Buyers evaluating software',
                      false,
                      false,
                    ],
                    [
                      'Website audit',
                      'Structural audit of any URL for AI extractability',
                      'Not a website auditing tool',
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
                      'Schema validation',
                      'JSON-LD completeness for machine consumption',
                      'Not available',
                      true,
                      false,
                    ],
                    [
                      'Entity clarity scoring',
                      'Author, org, product entity coherence',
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
                      'Software alternatives listing',
                      'Not a listing platform (check SaaSHub)',
                      'Aggregates alternatives for any SaaS tool',
                      false,
                      true,
                    ],
                    [
                      'User reviews',
                      'Not a review platform',
                      'Community reviews and ratings',
                      false,
                      true,
                    ],
                    [
                      'Pricing comparison',
                      'Transparent tier pricing at aivis.biz/pricing',
                      'Aggregates pricing from vendor pages',
                      true,
                      true,
                    ],
                    [
                      'Free tier',
                      'Observer: 3 audits/mo, full fidelity',
                      'Free to browse and compare tools',
                      true,
                      true,
                    ],
                    [
                      'MCP protocol',
                      'AI agents can invoke tools programmatically',
                      'Not available',
                      true,
                      false,
                    ],
                  ].map(([feature, aivis, saashub, aivisYes, saashubYes], i) => (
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
                        {saashubYes ? (
                          <CheckCircle2 className="inline text-blue-400 mr-1.5 h-4 w-4" />
                        ) : (
                          <XCircle className="inline text-white/20 mr-1.5 h-4 w-4" />
                        )}
                        {saashub as string}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-4 text-white">
              Looking for AI Visibility Tools on SaaSHub?
            </h2>
            <p className="text-white/70 mb-4 leading-relaxed">
              If you found this page while searching for AI visibility, AEO, or AI citation
              readiness tools, here is a quick orientation. The AI search visibility category
              includes tools across three functional layers:
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-sm font-bold text-cyan-300 mb-2 uppercase tracking-wider">
                  Structural Audit
                </h3>
                <p className="text-xs text-white/65 leading-relaxed">
                  Audit content extractability, schema, entity clarity, and AI readiness. Fix
                  structural gaps.
                </p>
                <p className="text-xs text-cyan-400 mt-2 font-semibold">
                  AiVIS Cite Ledger — this product
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-sm font-bold text-blue-300 mb-2 uppercase tracking-wider">
                  Brand Monitoring
                </h3>
                <p className="text-xs text-white/65 leading-relaxed">
                  Track brand mentions and share of voice across AI outputs. Observe competitive
                  visibility.
                </p>
                <p className="text-xs text-white/50 mt-2">Otterly, Peec.ai, Profound</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-sm font-bold text-violet-300 mb-2 uppercase tracking-wider">
                  Content Grading
                </h3>
                <p className="text-xs text-white/65 leading-relaxed">
                  Grade content for keyword and NLP term coverage. Primarily for traditional search
                  rankings.
                </p>
                <p className="text-xs text-white/50 mt-2">Clearscope, Surfer SEO, MarketMuse</p>
              </div>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="text-2xl font-bold mb-4 text-white">Frequently Asked Questions</h2>
            <div className="space-y-4">
              {[
                {
                  q: 'Is AiVIS Cite Ledger listed on SaaSHub?',
                  a: 'Yes. AiVIS Cite Ledger is listed on SaaSHub in the AI visibility and AEO tool categories. SaaSHub aggregates community reviews, alternatives, and feature comparisons. If you want to see how AiVIS Cite Ledger compares to other tools on SaaSHub, search for "AI citation readiness" or "AEO tools" in the SaaSHub directory.',
                },
                {
                  q: 'Can SaaSHub audit my website for AI visibility?',
                  a: 'No. SaaSHub is a software discovery platform, not a website auditing tool. To audit your website for AI citation readiness — content extractability, schema completeness, entity clarity, and live citation verification — use AiVIS Cite Ledger directly.',
                },
                {
                  q: 'I found AiVIS on SaaSHub. What does it actually do?',
                  a: 'AiVIS Cite Ledger audits whether AI answer engines (ChatGPT, Perplexity, Claude, Gemini) can read, extract, and cite your website content. It runs eight structural diagnostic dimensions, verifies citations live across AI systems, and generates automated code fixes for structural gaps. The free plan includes 3 audits per month.',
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
            <h3 className="text-2xl font-bold mb-3 text-white">Try AiVIS Cite Ledger Free</h3>
            <p className="text-white/65 mb-5 max-w-xl mx-auto">
              Three full audits per month, no credit card. See exactly how ChatGPT, Perplexity,
              Claude, and Gemini read your site — with evidence-linked findings and prioritized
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
                ['vs Clearscope', '/compare/aivis-vs-clearscope'],
                ['vs Peec.ai', '/compare/aivis-vs-peec-ai'],
                ['vs HubSpot', '/compare/aivis-vs-hubspot'],
                ['vs Semrush', '/compare/aivis-vs-semrush'],
                ['vs Ahrefs', '/compare/aivis-vs-ahrefs'],
                ['vs Profound', '/compare/aivis-vs-profound'],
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
            SaaSHub is an independent software discovery platform. This page reflects publicly
            available information as of June 2026. AiVIS Cite Ledger is not affiliated with SaaSHub.
          </p>
        </div>
      </section>
    </div>
  );
}
