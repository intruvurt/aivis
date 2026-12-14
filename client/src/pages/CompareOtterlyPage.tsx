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

const OTTERLY_FAQ = [
  {
    question: 'Is Otterly enough for citation recovery?',
    answer:
      'Otterly helps with mention monitoring, but citation recovery typically requires structural diagnostics and implementation-level fixes that AiVIS Cite Ledger emphasizes.',
  },
  {
    question: 'What does AiVIS Cite Ledger add beyond mention tracking?',
    answer:
      'AiVIS Cite Ledger adds deterministic scoring, evidence-linked recommendations, and corrective action paths for extraction and trust blockers.',
  },
];

export default function CompareOtterlyPage() {
  usePageMeta({
    title: `AiVIS Cite Ledger vs Otterly: Better AI SEO & Visibility Auditing (2026 Comparison)`,
    description:
      'AiVIS Cite Ledger vs Otterly AI: compare LLM response parsing, entity-trust metrics, and un-gated AEO recommendations side by side.',
    path: '/compare/aivis-vs-otterly',
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: `AiVIS Cite Ledger vs Otterly: Which AI Visibility Tool Wins?`,
        author: { '@id': 'https://aivis.biz/#author' },
        publisher: { '@id': 'https://aivis.biz/#organization' },
      },
      buildFaqSchema(OTTERLY_FAQ, { path: '/compare/aivis-vs-otterly' }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
        { name: 'AiVIS Cite Ledger vs Otterly', path: '/compare/aivis-vs-otterly' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="max-w-4xl mx-auto py-12 px-6">
      <h1 className="text-4xl font-extrabold mb-6 tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-indigo-400">
        AiVIS Cite Ledger vs. Otterly
      </h1>
      <p className="text-xl text-gray-700 dark:text-gray-300 mb-8 leading-relaxed">
        Otterly helped popularize mention tracking in AI search. However,{' '}
        <strong>AiVIS Cite Ledger</strong> is infrastructure-grade: it detects extraction blockers,
        verifies citation readiness with triple-check consensus, and automates remediation
        workflows. You don't just see mentions,you control extraction and measure impact.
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
          Otterly reports on mentions. AiVIS Cite Ledger is Infrastructure that Detects → Verifies →
          Remediates. You see not just whether AI cites you, but why extraction fails, what
          consensus models agree on, and how to fix it measurably.
        </p>
      </section>

      <section className="mb-12">
        <h2 className="text-2xl font-bold mb-4 text-indigo-700 dark:text-indigo-300">
          Feature Comparison
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                <th className="p-4 border-b dark:border-gray-700 font-semibold border-r">
                  Feature
                </th>
                <th className="p-4 border-b dark:border-gray-700 font-semibold border-r">
                  AiVIS Cite Ledger
                </th>
                <th className="p-4 border-b dark:border-gray-700 font-semibold">Otterly</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Extractability Auditing
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Full DOM & JSON-LD parsing
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <CheckCircle2 className="inline text-gray-400 mr-2" /> Basic URL mention tracking
                </td>
              </tr>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Model Triple-Check Algorithm
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Yes (Anti-Hallucination)
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <XCircle className="inline text-red-400 mr-2" /> Single-pass LLM scoring
                </td>
              </tr>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Actionable Code Fixes
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Generates Schema & Header
                  fixes
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <XCircle className="inline text-red-400 mr-2" /> Dashboard metrics only
                </td>
              </tr>
              <tr>
                <td className="p-4 border-b border-r dark:border-gray-700 font-medium">
                  Evidence-Backed Recommendations
                </td>
                <td className="p-4 border-b border-r dark:border-gray-700 bg-green-50/50 dark:bg-green-900/10">
                  <CheckCircle2 className="inline text-green-500 mr-2" /> Structured 8-12
                  recommendations per audit
                </td>
                <td className="p-4 border-b dark:border-gray-700">
                  <XCircle className="inline text-red-400 mr-2" /> Often broad guidance without
                  implementation detail
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-blue-50 dark:bg-blue-900/20 p-8 rounded-2xl border border-blue-100 dark:border-blue-800">
        <h3 className="text-2xl font-bold mb-3 text-blue-800 dark:text-blue-200">
          The AiVIS Cite Ledger Advantage
        </h3>
        <p className="mb-4 text-gray-700 dark:text-gray-300">
          If you want to know <em>how often</em> you appear in conversational search, Otterly is
          fine. But if you want to know{' '}
          <strong>why you aren't appearing, and precisely what code to change to fix it</strong>,
          AiVIS Cite Ledger provides a structural analysis workflow built for that use case.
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
            to="/compare/aivis-vs-profound"
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/[0.03] px-4 py-2 text-sm text-gray-600 dark:text-white/70 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.06] transition"
          >
            vs Profound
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
