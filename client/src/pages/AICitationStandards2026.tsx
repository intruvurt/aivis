import React from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { getInsightBySlug } from '../content/insights.js';
import FAQSchema from '../components/FAQSchema.js';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';

const ARTICLE = getInsightBySlug('ai-citation-standards-2026-cite-ledger-optimization');

const ENGINE_ROWS = [
  {
    engine: 'ChatGPT',
    style: 'Inline references + source panels',
    preference: 'Consensus sources, encyclopedia coverage, stable publisher pages',
    behavior:
      'Leans toward broad consensus and recent supporting evidence when browse tools are active.',
    frequency: 'Moderate',
  },
  {
    engine: 'Perplexity',
    style: 'Inline numeric references + source list',
    preference: 'High-refresh web sources, forum threads, niche publications',
    behavior: 'Retrieval-heavy workflow; factual claims usually map to explicit source slots.',
    frequency: 'Very high',
  },
  {
    engine: 'Claude',
    style: 'Footnote-style references in long-form reasoning',
    preference: 'Technical documentation, policy docs, research PDFs, structured pages',
    behavior: 'Selects depth and coherence over quantity, especially for technical prompts.',
    frequency: 'Selective',
  },
  {
    engine: 'Google AI Overviews',
    style: 'End-of-summary source cards',
    preference: 'Top indexed sources with clear structure and authority signals',
    behavior: 'Pulls compressed evidence from high-confidence sections and structured snippets.',
    frequency: 'Variable',
  },
] as const;

const CITATION_DRIVERS = [
  'Crawlability and accessibility: if the URL cannot be reached reliably, citation probability collapses immediately.',
  'Structured data quality: JSON-LD for Organization, Article, FAQPage, and related entities improves parse confidence.',
  'Answer-first structure: lead each section with concise declarative claims before deep elaboration.',
  'Chunk extractability: short, stand-alone blocks with clear headings are easier for models to quote safely.',
  'Evidence transparency: publication dates, source links, and named authors reduce trust ambiguity.',
  'Topical authority continuity: repeated, coherent coverage across connected pages compounds citation likelihood.',
] as const;

const CITATION_FORMATS = [
  'FAQ blocks with self-contained answers',
  'Comparison matrices with explicit criteria',
  'Numbered procedures and checklists',
  'Declarative claims paired with source anchors',
] as const;

const CITE_LEDGER_ENHANCEMENTS = [
  'Add sub-scores for schema compliance, answer-first structure, source transparency, and chunk extractability.',
  'Surface platform-specific remediation hints by engine (ChatGPT, Perplexity, Claude, Google AI Overviews).',
  'Track citation probability deltas after each fix, not just absolute scores.',
  'Attach cite:add evidence hashes to claim-level explanation blocks for auditable traceability.',
] as const;

const ACTIONS = [
  'Implement complete Schema.org coverage on high-value pages and verify markup parity with visible copy.',
  'Rewrite key sections into modular, answer-first blocks with explicit claim boundaries.',
  'Add clear author attribution, update timestamps, and source links where factual claims are made.',
  'Publish reference-grade chunks: short, quotable statements that survive extraction without context loss.',
  'Monitor external mention surfaces so citation authority is not isolated to your own domain.',
] as const;

export default function AICitationStandards2026() {
  // Hooks can't follow an early return, so render the page body only once
  // the article is known to exist.
  return ARTICLE ? <AICitationStandards2026Content article={ARTICLE} /> : null;
}

function AICitationStandards2026Content({ article }: { article: NonNullable<typeof ARTICLE> }) {

  usePageMeta({
    title: article.title,
    description: article.description,
    path: article.path,
    ogTitle: article.title,
    structuredData: [
      buildArticleSchema({
        title: article.title,
        description: article.description,
        path: article.path,
        datePublished: article.publishedAt,
        keywords: article.keywords,
        mentions: [
          { name: 'AiVIS Cite Ledger', url: 'https://aivis.biz' },
          { name: 'CITE LEDGER', url: 'https://aivis.biz/methodology/cite-ledger' },
          { name: 'BRAG', url: 'https://aivis.biz/methodology/cite-ledger' },
          { name: 'ChatGPT' },
          { name: 'Perplexity' },
          { name: 'Claude' },
          { name: 'Google AI Overviews' },
        ],
        isBasedOn: [
          'https://aivis.biz/methodology/cite-ledger',
          'https://aivis.biz/evidence/ledger-index',
          'https://aivis.biz/audit-methodology',
        ],
        citation: [
          {
            '@type': 'CreativeWork',
            name: 'AiVIS Cite Ledger Methodology',
            url: 'https://aivis.biz/methodology/cite-ledger',
          },
          {
            '@type': 'CreativeWork',
            name: 'AiVIS Evidence Ledger Index',
            url: 'https://aivis.biz/evidence/ledger-index',
          },
          {
            '@type': 'CreativeWork',
            name: 'AiVIS Audit Methodology',
            url: 'https://aivis.biz/audit-methodology',
          },
        ],
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Insights', path: '/insights' },
        { name: article.title, path: article.path },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white">
      <FAQSchema count={8} path={article.path} />
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <header className="mb-8 rounded-2xl border border-white/10 bg-white/[0.04] p-8">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300">
            2026 Citation Standards
          </p>
          <h1 className="text-3xl font-semibold leading-tight sm:text-4xl">{article.title}</h1>
          <p className="mt-4 text-white/75">{article.description}</p>
        </header>

        <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-2xl font-semibold">Gap - Evidence - Fix framework</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3 text-sm">
            <article className="rounded-xl border border-red-400/20 bg-red-500/5 p-4">
              <p className="text-xs uppercase tracking-[0.12em] text-red-300">Gap</p>
              <p className="mt-2 text-white/80">
                There is no universal public standard for AI citations; teams operate on guesswork.
              </p>
            </article>
            <article className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-4">
              <p className="text-xs uppercase tracking-[0.12em] text-amber-300">Evidence</p>
              <p className="mt-2 text-white/80">
                Cross-engine behavior consistently rewards extractability, trust signals, and
                machine-readable structure.
              </p>
            </article>
            <article className="rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-4">
              <p className="text-xs uppercase tracking-[0.12em] text-emerald-300">Fix</p>
              <p className="mt-2 text-white/80">
                Optimize for citation probability with CITE LEDGER evidence paths and BRAG-gated
                remediation.
              </p>
            </article>
          </div>
        </section>

        <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-2xl font-semibold">How major engines handle citations</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-white/60">
                  <th className="px-3 py-2 font-semibold">Engine</th>
                  <th className="px-3 py-2 font-semibold">Citation style</th>
                  <th className="px-3 py-2 font-semibold">Preferred source profile</th>
                  <th className="px-3 py-2 font-semibold">Observed 2026 behavior</th>
                  <th className="px-3 py-2 font-semibold">Frequency</th>
                </tr>
              </thead>
              <tbody>
                {ENGINE_ROWS.map((row) => (
                  <tr key={row.engine} className="border-b border-white/5 align-top text-white/80">
                    <td className="px-3 py-3 font-semibold text-white/90">{row.engine}</td>
                    <td className="px-3 py-3">{row.style}</td>
                    <td className="px-3 py-3">{row.preference}</td>
                    <td className="px-3 py-3">{row.behavior}</td>
                    <td className="px-3 py-3">{row.frequency}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-white/65">
            Common thread: all engines prioritize extractability, trust continuity, and structure
            that can be cited without ambiguity.
          </p>
        </section>

        <section className="mb-8 grid gap-6 md:grid-cols-2">
          <article className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
            <h2 className="text-xl font-semibold">Core citation drivers</h2>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-white/80 marker:text-cyan-300">
              {CITATION_DRIVERS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
          <article className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
            <h2 className="text-xl font-semibold">Formats AI systems quote most</h2>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-white/80 marker:text-cyan-300">
              {CITATION_FORMATS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="mt-4 text-white/65">
              These formats reduce synthesis loss and make attribution safer for answer engines.
            </p>
          </article>
        </section>

        <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-2xl font-semibold">CITE LEDGER + BRAG optimization map</h2>
          <p className="mt-3 text-white/75">
            CITE LEDGER converts citation behavior into auditable evidence states. BRAG keeps
            unknown claims out of scoring so remediation remains deterministic.
          </p>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-white/80 marker:text-cyan-300">
            {CITE_LEDGER_ENHANCEMENTS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </section>

        <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-2xl font-semibold">
            Academic citation of AI output (operational note)
          </h2>
          <p className="mt-3 text-white/75">
            When teams cite AI output in reports, include model/provider, date, and shareable
            conversation context where possible. Disclosure improves reviewability and aligns with
            traceability expectations.
          </p>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-white/80 marker:text-cyan-300">
            <li>
              APA-style usage generally treats the model provider as author with model designation.
            </li>
            <li>
              MLA/Chicago variants should include prompt context and access date for
              reproducibility.
            </li>
            <li>Always disclose AI assistance in client-facing methodology notes.</li>
          </ul>
        </section>

        <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-2xl font-semibold">Actionable recommendations</h2>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-white/80 marker:text-cyan-300">
            {ACTIONS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </section>

        <section className="mb-8">
          <h2 className="mb-4 text-2xl font-semibold">Q/A reference</h2>
          <div className="space-y-4">
            {article.faq.map((item) => (
              <article
                key={item.question}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-5"
              >
                <h3 className="text-lg font-semibold text-white/90">Q: {item.question}</h3>
                <p className="mt-2 text-white/75">A: {item.answer}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-xl font-semibold">Continue the cluster</h2>
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            <Link
              to="/ai-search-visibility-2026"
              className="rounded-lg border border-white/20 px-3 py-2 text-white/80 hover:text-white"
            >
              AI Search Visibility 2026
            </Link>
            <Link
              to="/aeo-playbook-2026"
              className="rounded-lg border border-white/20 px-3 py-2 text-white/80 hover:text-white"
            >
              AEO Playbook 2026
            </Link>
            <Link
              to="/insights"
              className="rounded-lg border border-white/20 px-3 py-2 text-white/80 hover:text-white"
            >
              Insights Hub
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
