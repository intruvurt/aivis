/**
 * AuditForPage, BlogPosting template for dimension × use-case pages.
 *
 * Routes: /entity-resolution-audit-for-agencies, /indexation-audit-for-brands, etc.
 * Schema: Article + BreadcrumbList
 * AEO: Direct answer, dimension + audience framing, hub link
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, BarChart2, CheckCircle2 } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildWebPageSchema,
} from '../lib/seoSchema.js';
import { AUDIT_DIMENSIONS, AUDIT_USE_CASES } from '../data/sitemapExpansions.js';

interface Props {
  dimension: string; // e.g. "entity-resolution"
  useCase: string; // e.g. "agencies"
}

export default function AuditForPage({ dimension, useCase }: Props) {
  const dim = AUDIT_DIMENSIONS.find((d) => d.slug === dimension);
  const uc = AUDIT_USE_CASES.find((u) => u.slug === useCase);

  const path = dim && uc ? `/${dimension}-audit-for-${useCase}` : null;
  const title =
    dim && uc
      ? `${dim.headline} for ${uc.label}, AiVIS Cite Ledger`
      : 'AI Visibility Audit | AiVIS Cite Ledger';
  const directAnswer =
    dim && uc
      ? `This page explains how the AiVIS Cite Ledger ${dim.headline} applies specifically to ${uc.label}. ${dim.directAnswer}`
      : '';

  const faqItems =
    dim && uc
      ? [
          {
            question: `Why does ${dim.headline} matter for ${uc.label}?`,
            answer: dim.why,
          },
          {
            question: `What signals are used in this ${dim.headline} audit?`,
            answer: dim.signals.map((signal) => `${signal.label}: ${signal.detail}`).join(' '),
          },
          {
            question: `How does AiVIS Cite Ledger measure ${dim.headline} for ${uc.label}?`,
            answer: dim.howAiVISCiteLedgerMeasures,
          },
        ]
      : [];

  usePageMeta({
    title,
    description: directAnswer.slice(0, 160),
    path: path ?? undefined,
    structuredData:
      dim && uc && path
        ? [
            buildArticleSchema({
              title,
              description: directAnswer,
              path,
              datePublished: '2026-04-28',
              dateModified: '2026-04-28',
              keywords: [
                dim.headline,
                `${dim.slug} audit`,
                `${uc.label} AI visibility audit`,
                'AiVIS Cite Ledger',
                'citation readiness',
              ],
              mentions: [
                { name: 'AiVIS Cite Ledger', url: 'https://aivis.biz' },
                { name: 'CITE LEDGER', url: 'https://aivis.biz/methodology/cite-ledger' },
                { name: 'BRAG', url: 'https://aivis.biz/methodology/cite-ledger' },
                { name: dim.headline, url: `https://aivis.biz${dim.path}` },
              ],
              isBasedOn: [
                `https://aivis.biz${dim.path}`,
                'https://aivis.biz/audit-methodology',
                'https://aivis.biz/methodology/cite-ledger',
                'https://aivis.biz/evidence/ledger-index',
              ],
              citation: [
                {
                  '@type': 'CreativeWork',
                  name: 'AiVIS Audit Methodology',
                  url: 'https://aivis.biz/audit-methodology',
                },
                {
                  '@type': 'CreativeWork',
                  name: 'AiVIS Cite Ledger Methodology',
                  url: 'https://aivis.biz/methodology/cite-ledger',
                },
                {
                  '@type': 'CreativeWork',
                  name: `${dim.headline} Dimension Guide`,
                  url: `https://aivis.biz${dim.path}`,
                },
              ],
            }),
            buildWebPageSchema({
              path,
              name: title,
              description: directAnswer,
              significantLinks: [dim.path, '/audit-methodology', '/what-is-cite-ledger'],
            }),
            buildFaqSchema(faqItems, { path }),
            buildBreadcrumbSchema([
              { name: 'Home', path: '/' },
              { name: dim.headline, path: dim.path },
              { name: `For ${uc.label}`, path },
            ]),
          ]
        : undefined,
  });

  if (!dim || !uc) {
    return (
      <PublicPageFrame
        icon={AlertCircle}
        title="Page Not Found"
        subtitle=""
        backTo="/audit-methodology"
      >
        <Link to="/audit-methodology" className="text-cyan-400 hover:underline mt-4 inline-block">
          View all audit dimensions →
        </Link>
      </PublicPageFrame>
    );
  }

  return (
    <PublicPageFrame
      icon={BarChart2}
      title={`${dim.headline} for ${uc.label}`}
      subtitle="AiVIS Cite Ledger targeted audit guide, dimension × audience"
      backTo={dim.path}
    >
      {/* Direct answer */}
      <section className="mb-8 p-5 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.04]">
        <p className="text-sm text-slate-400 mb-2">
          Part of the{' '}
          <Link to="/audit-methodology" className="text-cyan-400 hover:underline font-medium">
            AiVIS Cite Ledger AI visibility audit methodology
          </Link>
        </p>
        <p className="text-white text-base font-medium leading-relaxed">
          This guide shows how {uc.label} can apply the {dim.headline} to identify and fix specific
          AI citation failures in their content, schema, and crawl configuration. {dim.directAnswer}
        </p>
      </section>

      {/* Summary */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">
          Why Should {uc.label} Run a {dim.headline}?
        </h2>
        <p className="text-slate-300 leading-relaxed">{dim.summary}</p>
      </section>

      {/* What it measures */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">What Does the {dim.headline} Measure?</h2>
        <p className="text-slate-300 leading-relaxed">{dim.what}</p>
      </section>

      {/* Signals */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-5">Signals Checked in the {dim.headline}</h2>
        <ul className="space-y-3">
          {dim.signals.map((sig) => (
            <li key={sig.label} className="flex items-start gap-3">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-cyan-400" />
              <div>
                <span className="text-white text-sm font-medium">{sig.label}: </span>
                <span className="text-slate-400 text-sm">{sig.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* How AiVIS Cite Ledger measures */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">
          How Does AiVIS Cite Ledger Run This Audit for {uc.label}?
        </h2>
        <p className="text-slate-300 leading-relaxed">{dim.howAiVISCiteLedgerMeasures}</p>
      </section>

      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">Schema Emitted on This Page</h2>
        <p className="text-slate-300 leading-relaxed">
          This audit guide emits JSON-LD for WebPage, Article, FAQPage, and BreadcrumbList so
          crawlers can validate both topical framing and evidence-oriented Q&A structure from
          rendered metadata.
        </p>
      </section>

      {/* Related */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">Related Audit Dimensions</h2>
        <div className="flex flex-wrap gap-3">
          {dim.relatedDimensions.map((relPath) => {
            const rel = AUDIT_DIMENSIONS.find((d) => d.path === relPath);
            if (!rel) return null;
            return (
              <Link
                key={relPath}
                to={relPath}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/25 text-sm transition-colors"
              >
                {rel.headline} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            );
          })}
          <Link
            to={dim.path}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-cyan-500/30 text-cyan-400 hover:bg-white/5 text-sm transition-colors"
          >
            Full {dim.headline} guide <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      {/* CTA */}
      <section className="mt-10 p-6 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <div className="flex-1">
          <p className="text-white font-medium">
            Run a {dim.headline}, optimized for {uc.label}
          </p>
          <p className="text-slate-400 text-sm mt-1">
            Evidence stored in CITE LEDGER. Prioritized fix actions included.
          </p>
        </div>
        <Link
          to="/auth?mode=signup"
          className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-cyan-400 border border-cyan-500/30 hover:bg-white/5 text-sm font-medium transition-colors"
        >
          Start free <CheckCircle2 className="w-4 h-4" />
        </Link>
      </section>
    </PublicPageFrame>
  );
}
