/**
 * HowToAiPage, HowTo schema template for /how-* guide pages.
 *
 * Routes: /how-ai-answer-engines-cite-sources, /how-improve-ai-visibility, etc.
 * Schema: HowTo + FAQPage + BreadcrumbList
 * AEO: Direct answer first, numbered steps, FAQ, hub link
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, HelpCircle, ListOrdered } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import {
  buildHowToSchema,
  buildFaqSchema,
  buildBreadcrumbSchema,
  BASE_URL,
} from '../lib/seoSchema.js';
import { HOW_TO_GUIDES } from '../data/sitemapExpansions.js';

interface Props {
  slug: string;
}

const HOWTO_CAPABILITY_SURFACES = [
  {
    label: 'Audit trigger',
    path: '/app/analyze',
    detail: 'Runs baseline and retest scans for the selected URL.',
  },
  {
    label: 'Fix trigger',
    path: '/app/score-fix',
    detail: 'Executes remediation workflow from evidence-linked findings.',
  },
  {
    label: 'Report trigger',
    path: '/app/reports',
    detail: 'Verifies score deltas and category movement after changes.',
  },
  {
    label: 'API contract',
    path: '/api-docs',
    detail: 'Reference response payloads, status codes, and auth requirements.',
  },
  {
    label: 'MCP/WebMCP discovery',
    path: '/mcp',
    detail: 'Maps tool discovery and integration endpoints for assistant-based workflows.',
  },
] as const;

export default function HowToAiPage({ slug }: Props) {
  const guide = HOW_TO_GUIDES.find((g) => g.slug === slug);

  usePageMeta({
    title: guide?.title ?? 'AI Visibility Guide | AiVIS Cite Ledger',
    description: guide?.directAnswer?.slice(0, 160) ?? '',
    path: guide?.path,
    structuredData: guide
      ? [
          buildHowToSchema({
            name: guide.title,
            description: guide.directAnswer,
            url: `${BASE_URL}${guide.path}`,
            steps: guide.steps.map((s) => ({ name: s.name, text: s.detail })),
          }),
          buildFaqSchema(
            guide.faq.map((f) => ({ question: f.q, answer: f.a })),
            { path: guide.path }
          ),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Guides', path: '/resources' },
            { name: guide.topic, path: guide.path },
          ]),
        ]
      : undefined,
  });

  if (!guide) {
    return (
      <PublicPageFrame icon={AlertCircle} title="Guide Not Found" subtitle="" backTo="/">
        <Link to="/" className="text-cyan-400 hover:underline mt-4 inline-block">
          Back to home →
        </Link>
      </PublicPageFrame>
    );
  }

  return (
    <PublicPageFrame
      icon={ListOrdered}
      title={guide.topic}
      subtitle="Step-by-step AiVIS Cite Ledger guide, evidence-backed"
      backTo="/audit-methodology"
    >
      {/* Direct answer */}
      <section className="mb-8 p-5 rounded-xl border border-orange-500/30 bg-orange-500/[0.04]">
        <p className="text-white text-base font-medium leading-relaxed">{guide.directAnswer}</p>
      </section>

      {/* Hub link */}
      <p className="text-slate-400 text-sm mb-8">
        This guide is part of the{' '}
        <Link to="/audit-methodology" className="text-orange-400 hover:underline font-medium">
          AiVIS Cite Ledger AI visibility audit methodology
        </Link>{' '}
        , the citation readiness framework behind every recommendation.
      </p>

      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">
          Platform capabilities used in this guide
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {HOWTO_CAPABILITY_SURFACES.map((surface) => (
            <article
              key={surface.path}
              className="rounded-lg border border-white/10 bg-white/[0.02] px-4 py-3"
            >
              <p className="text-white text-sm font-semibold mb-1">{surface.label}</p>
              <p className="text-slate-400 text-xs leading-relaxed mb-2">{surface.detail}</p>
              <Link
                to={surface.path}
                className="text-orange-400 hover:underline text-xs font-medium"
              >
                {surface.path}
              </Link>
            </article>
          ))}
        </div>
      </section>

      {/* Steps */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-5">How To: {guide.topic}</h2>
        <ol className="space-y-6">
          {guide.steps.map((step, i) => (
            <li key={step.name} className="flex gap-4">
              <span className="shrink-0 w-7 h-7 rounded-full border border-orange-500/40 text-orange-400 flex items-center justify-center text-sm font-bold">
                {i + 1}
              </span>
              <div>
                <p className="text-white font-medium mb-1">{step.name}</p>
                <p className="text-slate-400 text-sm leading-relaxed">{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQ */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-5">Frequently Asked Questions</h2>
        <div className="space-y-5">
          {guide.faq.map((item) => (
            <div key={item.q} className="border-b border-white/10 pb-5 last:border-0">
              <h3 className="text-white font-semibold mb-2 flex items-start gap-2">
                <HelpCircle className="w-4 h-4 mt-0.5 shrink-0 text-orange-400" />
                {item.q}
              </h3>
              <p className="text-slate-400 text-sm leading-relaxed pl-6">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Related */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">Related Guides & Audits</h2>
        <div className="flex flex-wrap gap-3">
          {guide.relatedPaths.map((rel) => (
            <Link
              key={rel.path}
              to={rel.path}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/25 text-sm transition-colors"
            >
              {rel.label} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ))}
        </div>
      </section>
    </PublicPageFrame>
  );
}
