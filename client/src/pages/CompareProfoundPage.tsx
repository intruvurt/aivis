import React from 'react';
import { CheckCircle2, XCircle, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { SITE_NAME } from '../config/constants.js';
import { Link } from 'react-router-dom';
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';

const PROFOUND_FAQ = [
  {
    question: 'Is AiVIS Cite Ledger an enterprise narrative platform like Profound?',
    answer:
      'No. AiVIS Cite Ledger is a citation-readiness and remediation engine that prioritizes page-level structural clarity and evidence-linked fixes.',
  },
  {
    question: 'Where does Profound remain stronger?',
    answer:
      'Profound is stronger in enterprise narrative monitoring and executive-level reporting workflows.',
  },
];

export default function CompareProfoundPage() {
  usePageMeta({
    title: `AiVIS Cite Ledger vs Profound AI: AI Visibility Comparison`,
    description: `AiVIS Cite Ledger compared against Profound AI. Discover the differences in cost, speed, code-level execution, and agency scalability for AEO.`,
    path: '/compare/aivis-vs-profound',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: `AiVIS Cite Ledger vs Profound AI: Which is better?`,
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
      },
      buildFaqSchema(PROFOUND_FAQ, { path: '/compare/aivis-vs-profound' }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Profound', path: '/compare/aivis-vs-profound' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="max-w-4xl mx-auto py-12 px-6">
      <h1 className="text-4xl font-extrabold mb-6 tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-indigo-400">
        AiVIS Cite Ledger vs. Profound AI
      </h1>
      <p className="text-xl text-gray-700 dark:text-gray-300 mb-8 leading-relaxed">
        Profound is consultative narrative analysis.{' '}
        <strong>AiVIS Cite Ledger is AI Citation Observability Infrastructure</strong>,a
        self-service Detect-Verify-Remediate engine for developers who want immediate,
        evidence-backed fixes without consulting overhead.
      </p>

      <section className="mb-8 rounded-xl border border-indigo-200/60 dark:border-white/10 bg-indigo-50 dark:bg-white/[0.03] p-5">
        <h2 className="text-lg font-bold text-indigo-700 dark:text-white mb-3">
          Why Traditional Tools Miss Invisible AI Losses
        </h2>
        <p className="text-sm text-gray-700 dark:text-white/70 leading-relaxed mb-3">
          Traditional competitive intelligence tools measure SEO outcomes: backlinks, keyword
          rankings, domain authority. They excel at answering: "How does competitor X rank in
          Google?" But they're fundamentally blind to a newer, more costly question: "Does ChatGPT,
          Perplexity, or Claude recommend competitor X instead of us?"
        </p>
        <p className="text-sm text-gray-700 dark:text-white/70 leading-relaxed mb-3">
          AI models don't rank documents like Google does. They interpret, rewrite, and choose who
          to cite based on extractability, entity clarity, and brand integrity signals. If you can't
          measure it in that layer, you can't control it. Traditional tools measure downstream
          signals. AiVIS Cite Ledger measures the upstream extraction layer where semantic control
          begins.
        </p>
        <p className="text-sm text-gray-700 dark:text-white/70 leading-relaxed">
          This comparison explains what each platform measures, and where they operate on entirely
          different levels. The brands that win treat AI visibility as infrastructure, not an
          afterthought.
        </p>
      </section>

      <section className="mb-8 rounded-xl border border-indigo-200/60 dark:border-white/10 bg-indigo-50 dark:bg-white/[0.03] p-5">
        <h2 className="text-xl font-bold text-indigo-700 dark:text-white mb-2">Quick answer</h2>
        <p className="text-sm text-gray-700 dark:text-white/70 leading-relaxed">
          Choose Profound for enterprise narrative intelligence. Choose AiVIS Cite Ledger when your
          primary objective is to increase citation probability through deterministic structural
          fixes, evidence-linked scoring, and repeatable remediation loops.
        </p>
      </section>

      <section className="mb-12">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="p-4 border-b dark:border-gray-700 font-semibold border-r">
                  Attribute
                </th>
                <th className="p-4 border-b dark:border-gray-700 font-semibold border-r">
                  AiVIS Cite Ledger
                </th>
                <th className="p-4 border-b dark:border-gray-700 font-semibold">Profound AI</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Time to Value
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> &lt; 2 Minutes per audit
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <XCircle className="inline text-gray-400 mr-2" /> Discovery call setup
                </td>
              </tr>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Focus Area
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Code, Schema & Structure
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <CheckCircle2 className="inline text-gray-400 mr-2" /> Brand alignment & Narrative
                </td>
              </tr>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Pricing Model
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Transparent Hybrid SaaS
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <XCircle className="inline text-gray-400 mr-2" /> Custom Enterprise Pricing
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-blue-50 dark:bg-blue-900/20 p-8 rounded-2xl border border-blue-100 dark:border-blue-800">
        <h3 className="text-2xl font-bold mb-3">The Speed of Execution</h3>
        <p className="mb-4 text-gray-700 dark:text-gray-300">
          AiVIS Cite Ledger is built to be embedded directly into agency tools and technical
          workflows via API, or used seamlessly via the dashboard to audit a page in under 60
          seconds.
        </p>
        <Link
          to="/"
          className="inline-flex items-center font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700"
        >
          Start your audit now <ArrowRight className="ml-1 w-4 h-4" />
        </Link>
      </section>

      <section className="mt-8">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-white/80 mb-4">
          Compare AiVIS Cite Ledger with other tools
        </h3>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/compare/aivis-vs-ahrefs"
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.03] px-4 py-2 text-sm text-gray-600 dark:text-white/70 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
          >
            vs Ahrefs
          </Link>
          <Link
            to="/compare/aivis-vs-semrush"
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.03] px-4 py-2 text-sm text-gray-600 dark:text-white/70 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
          >
            vs Semrush
          </Link>
          <Link
            to="/compare/aivis-vs-rankscale"
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.03] px-4 py-2 text-sm text-gray-600 dark:text-white/70 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
          >
            vs RankScale
          </Link>
          <Link
            to="/compare/aivis-vs-otterly"
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.03] px-4 py-2 text-sm text-gray-600 dark:text-white/70 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
          >
            vs Otterly
          </Link>
          <Link
            to="/compare/aivis-vs-reaudit"
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.03] px-4 py-2 text-sm text-gray-600 dark:text-white/70 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
          >
            vs Reaudit
          </Link>
        </div>
      </section>
    </div>
  );
}
