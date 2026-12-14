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

const REAUDIT_FAQ = [
  {
    question: 'What is the core difference between AiVIS Cite Ledger and Reaudit?',
    answer:
      'Reaudit provides directional GEO scoring. AiVIS Cite Ledger ties citation outcomes to evidence and returns corrective action paths for structural blockers.',
  },
  {
    question: 'When should I pick AiVIS Cite Ledger first?',
    answer:
      'Pick AiVIS Cite Ledger when you need deterministic evidence mapping, page-level remediation, and repeatable citation-state verification.',
  },
];

export default function CompareReauditPage() {
  usePageMeta({
    title: `AiVIS Cite Ledger vs Reaudit: Evidence-Backed AI Visibility Comparison`,
    description: `Detailed comparison of ${SITE_NAME} vs Reaudit with answer-first differentiation, citation-state logic, and structural remediation depth.`,
    path: '/compare/aivis-vs-reaudit',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: `AiVIS Cite Ledger vs Reaudit for Technical AEO`,
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
      },
      buildFaqSchema(REAUDIT_FAQ, { path: '/compare/aivis-vs-reaudit' }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Reaudit', path: '/compare/aivis-vs-reaudit' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="max-w-4xl mx-auto py-12 px-6">
      <h1 className="text-4xl font-extrabold mb-6 tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-indigo-400">
        AiVIS Cite Ledger vs. Reaudit
      </h1>
      <p className="text-xl text-gray-700 dark:text-gray-300 mb-8 leading-relaxed">
        Reaudit provides GEO scoring.{' '}
        <strong>AiVIS Cite Ledger is AI Citation Observability Infrastructure</strong>,it detects
        extraction blockers, verifies with consensus checks, and routes evidence-backed remediation.
        Not inspection-only; infrastructure-grade.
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
          Reaudit gives directional visibility scoring. AiVIS Cite Ledger is built for
          evidence-backed citation recovery: it identifies structural blockers, maps them to
          deterministic reason codes, and outputs remediation actions tied to traceable evidence.
        </p>
      </section>

      <section className="mb-12">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="p-4 border-b dark:border-gray-700 font-semibold border-r">
                  Feature Focus
                </th>
                <th className="p-4 border-b dark:border-gray-700 font-semibold border-r">
                  AiVIS Cite Ledger
                </th>
                <th className="p-4 border-b dark:border-gray-700 font-semibold">Reaudit</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Headless Extractability Score
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Scanned as Headless Bot
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <CheckCircle2 className="inline text-gray-400 mr-2" /> Yes
                </td>
              </tr>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Entity & Trust Signal Output
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Full Payload Review
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <XCircle className="inline text-red-400 mr-2" /> Limited Entity Support
                </td>
              </tr>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Generated JSON-LD Fixes
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Actionable Code Provided
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <XCircle className="inline text-red-400 mr-2" /> Guidelines Only
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-blue-50 dark:bg-blue-900/20 p-8 rounded-2xl border border-blue-100 dark:border-blue-800">
        <h3 className="text-2xl font-bold mb-3">Why Developers Choose AiVIS Cite Ledger</h3>
        <p className="mb-4 text-gray-700 dark:text-gray-300">
          We don't just tell you that your site is unreadable. We provide targeted structured data
          patterns and ARIA landmark guidance that can improve how Perplexity and ChatGPT parse your
          site.
        </p>
        <Link
          to="/"
          className="inline-flex items-center font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700"
        >
          Run your free audit now <ArrowRight className="ml-1 w-4 h-4" />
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
            to="/compare/aivis-vs-profound"
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.03] px-4 py-2 text-sm text-gray-600 dark:text-white/70 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
          >
            vs Profound
          </Link>
        </div>
      </section>
    </div>
  );
}
