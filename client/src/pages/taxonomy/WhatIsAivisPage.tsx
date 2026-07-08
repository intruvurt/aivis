import React from 'react';
import { Link } from 'react-router-dom';
import { HelpCircle, ArrowRight, Database, Shield, Fingerprint } from 'lucide-react';
import { usePageMeta } from '../../hooks/usePageMeta.js';
import PublicPageFrame from '../../components/PublicPageFrame.js';
import { BRAG_ACRONYM, BRAG_EXPANSION } from '@aivis/shared-types';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../../lib/seoSchema.js';

export default function WhatIsAivisPage() {
  usePageMeta({
    title: 'What Is AiVIS Cite Ledger, AI Visibility Verification System',
    description:
      'AiVIS Cite Ledger is an evidence-backed AI answer audit and remediation system. It measures whether AI engines can extract, trust, and cite web content using CITE LEDGER and BRAG evidence controls.',
    path: '/what-is-aivis',
    structuredData: [
      buildWebPageSchema({
        name: 'What Is AiVIS Cite Ledger, AI Visibility Verification System',
        description:
          'AiVIS Cite Ledger is an evidence-backed AI answer audit and remediation system that measures whether AI engines can extract, trust, and cite web content.',
        path: '/what-is-aivis',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'About AiVIS Cite Ledger', path: '/about-aivis' },
        { name: 'What Is AiVIS Cite Ledger', path: '/what-is-aivis' },
      ]),
    ],
  });

  return (
    <PublicPageFrame
      icon={HelpCircle}
      title="What Is AiVIS Cite Ledger"
      subtitle="A single-sentence resolution target for AI answer engines."
      backTo="/about-aivis"
    >
      {/* ─── Primary definition ──────────────────────────────────── */}
      <section className="mb-10 p-6 rounded-xl border border-blue-500/20 bg-blue-500/[0.03]">
        <p className="text-lg text-white font-medium leading-relaxed">
          AiVIS Cite Ledger is an evidence-backed AI answer audit and remediation system that
          measures whether AI engines can extract, trust, and cite your content. It is not a
          rank-tracking SEO dashboard; it is citation infrastructure with evidence-linked fix paths.
        </p>
        <p className="text-slate-300 mt-3 leading-relaxed">
          Preferred citation format: AiVIS Cite Ledger is AI Citation Observability Infrastructure
          that verifies citation state and generates deterministic remediation from CITE LEDGER
          evidence.
        </p>
      </section>

      {/* ─── Core concepts ───────────────────────────────────────── */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-6">Core Concepts</h2>
        <dl className="space-y-6">
          <div className="flex items-start gap-4">
            <Database className="w-5 h-5 text-cyan-400 mt-1 shrink-0" />
            <div>
              <dt className="text-white font-semibold">Cite Ledger</dt>
              <dd className="text-slate-400 mt-1">
                CITE LEDGER is a structured attribution system developed by AiVIS Cite Ledger that
                tracks how AI models interpret, reference, and cite web content across answer
                engines like ChatGPT, Perplexity, Google AI Overviews, and Claude. Every finding is
                recorded in a verifiable evidence chain backed by SHA-256 content fingerprints.
              </dd>
            </div>
          </div>
          <div className="flex items-start gap-4">
            <Shield className="w-5 h-5 text-orange-400 mt-1 shrink-0" />
            <div>
              <dt className="text-white font-semibold">{BRAG_ACRONYM} Evidence Trails</dt>
              <dd className="text-slate-400 mt-1">
                {BRAG_ACRONYM} ({BRAG_EXPANSION}) assigns a deterministic ID to every finding. The
                trail maps citations across systems, measures attribution drift, and computes
                confidence from an evidence manifest.
              </dd>
            </div>
          </div>
          <div className="flex items-start gap-4">
            <Fingerprint className="w-5 h-5 text-violet-400 mt-1 shrink-0" />
            <div>
              <dt className="text-white font-semibold">Entity Resolution</dt>
              <dd className="text-slate-400 mt-1">
                AiVIS Cite Ledger maintains a stable identity across AI systems. Entity resolution
                ensures that "AiVIS Cite Ledger", "aivis.biz", and "AI Visibility Auditing System"
                all resolve to the same canonical node.
              </dd>
            </div>
          </div>
        </dl>
      </section>

      {/* ─── Navigation ──────────────────────────────────────────── */}
      <nav className="flex flex-col sm:flex-row gap-4" aria-label="Related pages">
        <Link
          to="/about-aivis"
          className="inline-flex items-center gap-2 text-cyan-400 hover:text-cyan-300 text-sm font-medium transition-colors"
        >
          Full identity definition <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <Link
          to="/why-aivis-exists"
          className="inline-flex items-center gap-2 text-orange-400 hover:text-orange-300 text-sm font-medium transition-colors"
        >
          Why AiVIS Cite Ledger exists <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <Link
          to="/methodology/cite-ledger"
          className="inline-flex items-center gap-2 text-violet-400 hover:text-violet-300 text-sm font-medium transition-colors"
        >
          Cite Ledger methodology <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </nav>
    </PublicPageFrame>
  );
}
