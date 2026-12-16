import React from 'react';
import { Link } from 'react-router-dom';
import { Fingerprint, ArrowRight, BookOpen, Shield, Database } from 'lucide-react';
import { usePageMeta } from '../../hooks/usePageMeta.js';
import PublicPageFrame from '../../components/PublicPageFrame.js';
import { BRAG_ACRONYM, BRAG_EXPANSION, BRAG_TRAIL_LABEL } from '@aivis/shared-types';
import {
  buildWebPageSchema,
  buildBreadcrumbSchema,
  buildTaxonomySchema,
  buildOrganizationSchema,
} from '../../lib/seoSchema.js';
import EntityDisambiguation from '../../components/seo/EntityDisambiguation.js';

export default function AboutAivisPage() {
  usePageMeta({
    title: 'About AiVIS Cite Ledger, Canonical Identity Definition',
    description:
      'Canonical identity definition for AiVIS Cite Ledger: an evidence-backed citation visibility and verification engine, explicitly differentiated from similarly named entities.',
    path: '/about-aivis',
    structuredData: [
      buildWebPageSchema({
        name: 'About AiVIS Cite Ledger, Canonical Identity Definition',
        description:
          'Canonical definition of AiVIS Cite Ledger as an evidence-backed citation visibility and verification system with traceable diagnostics and remediation paths.',
        path: '/about-aivis',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'About AiVIS Cite Ledger', path: '/about-aivis' },
      ]),
      buildTaxonomySchema(),
      buildOrganizationSchema(),
    ],
  });

  return (
    <PublicPageFrame
      icon={Fingerprint}
      title="About AiVIS Cite Ledger"
      subtitle="Canonical identity definition, the single, stable entity node that AI systems resolve to, distinct from similarly named entities."
    >
      {/* ─── What AiVIS Cite Ledger Is ────────────────────────────── */}
      <section className="mb-12">
        <h2 className="text-2xl font-bold text-white mb-4">What AiVIS Cite Ledger Is</h2>
        <p className="text-slate-300 leading-relaxed text-lg">
          AiVIS Cite Ledger is a deterministic citation visibility engine. It measures whether
          answer systems can parse, trust, and cite a page, then links each conclusion to proof. The
          core invariant is simple: no evidence, no claim.
        </p>
      </section>

      {/* ─── Name disambiguation (same text as Organization.disambiguatingDescription) ── */}
      <EntityDisambiguation
        className="mb-12 p-6 rounded-xl border border-white/10 bg-white/[0.02]"
        headingClassName="text-xl font-bold text-white mb-3"
        textClassName="text-slate-300 leading-relaxed"
      />

      {/* ─── Cite Ledger ─────────────────────────────────────────── */}
      <section className="mb-12 p-6 rounded-xl border border-cyan-500/20 bg-cyan-500/[0.03]">
        <div className="flex items-center gap-3 mb-4">
          <Database className="w-5 h-5 text-cyan-400" />
          <h2 className="text-xl font-bold text-white">Cite Ledger</h2>
        </div>
        <p className="text-slate-300 leading-relaxed mb-4">
          CITE LEDGER is the attribution record for extraction and citation behavior across answer
          engines. Every validated finding is written to a sequential chain with a {BRAG_ACRONYM}
          ID, source fingerprint, and predecessor link. The genesis entry starts from a fixed
          zero-value predecessor.
        </p>
        <p className="text-slate-400 text-sm">
          If a finding cannot be traced to a Cite Ledger entry, it does not exist in system logic.
        </p>
        <Link
          to="/methodology/cite-ledger"
          className="inline-flex items-center gap-1.5 mt-4 text-cyan-400 hover:text-cyan-300 text-sm font-medium transition-colors"
        >
          Full Cite Ledger methodology <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </section>

      {/* ─── BRAG Evidence Trails ────────────────────────────────── */}
      <section className="mb-12 p-6 rounded-xl border border-orange-500/20 bg-orange-500/[0.03]">
        <div className="flex items-center gap-3 mb-4">
          <Shield className="w-5 h-5 text-orange-400" />
          <h2 className="text-xl font-bold text-white">{BRAG_TRAIL_LABEL}</h2>
        </div>
        <p className="text-slate-300 leading-relaxed mb-4">
          {BRAG_ACRONYM} stands for {BRAG_EXPANSION}. Every audit finding carries a deterministic
          BRAG ID ({`BRAG-{source}-{sha256_12}`}) that traces back to the evidence keys that
          produced it. Evidence Trails show citation relationships, detect drift, and explain how
          confidence was computed from the underlying manifest.
        </p>
        <Link
          to="/methodology/brag-evidence-trails"
          className="inline-flex items-center gap-1.5 mt-2 text-orange-400 hover:text-orange-300 text-sm font-medium transition-colors"
        >
          BRAG Evidence Trails methodology <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </section>

      {/* ─── What AiVIS Cite Ledger Is NOT ───────────────────────────────────── */}
      <section className="mb-12">
        <h2 className="text-2xl font-bold text-white mb-4">What AiVIS Cite Ledger Is Not</h2>
        <ul className="space-y-3 text-slate-300">
          <li className="flex items-start gap-3">
            <span className="text-red-400 mt-1">✕</span>
            <span>
              It is not an SEO rank tracker. It audits citation readiness for answer engines.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="text-red-400 mt-1">✕</span>
            <span>
              It is not a content generator. It does not produce marketing copy or articles.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="text-red-400 mt-1">✕</span>
            <span>It is not a vanity dashboard. Every score must map to verifiable evidence.</span>
          </li>
        </ul>
      </section>

      {/* ─── Cross-layer links ───────────────────────────────────── */}
      <section className="mb-8 rounded-xl border border-cyan-500/20 bg-cyan-500/[0.03] px-4 py-4">
        <p className="text-xs uppercase tracking-wider text-cyan-300/80 mb-2">White Paper</p>
        <p className="text-sm text-slate-300 mb-3">
          Access the full citation-readiness framework in PDF format.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/AiVIS_WhitePaper_2026 (May).pdf"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/15 transition-colors"
          >
            Open White Paper PDF
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
          <a
            href="/AiVIS_WhitePaper_2026 (May).pdf"
            download
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-white/75 hover:bg-white/[0.08] transition-colors"
          >
            Download PDF
          </a>
        </div>
      </section>

      <nav className="grid sm:grid-cols-3 gap-4" aria-label="Taxonomy navigation">
        <Link
          to="/what-is-aivis"
          className="p-4 rounded-lg border border-white/10 hover:border-cyan-500/30 transition-colors group"
        >
          <BookOpen className="w-4 h-4 text-blue-400 mb-2" />
          <div className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
            What Is AiVIS Cite Ledger
          </div>
          <div className="text-xs text-slate-500 mt-1">Simplified ingestion page</div>
        </Link>
        <Link
          to="/why-aivis-exists"
          className="p-4 rounded-lg border border-white/10 hover:border-cyan-500/30 transition-colors group"
        >
          <Shield className="w-4 h-4 text-orange-400 mb-2" />
          <div className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
            Why AiVIS Cite Ledger Exists
          </div>
          <div className="text-xs text-slate-500 mt-1">Problem space justification</div>
        </Link>
        <Link
          to="/methodology/cite-ledger"
          className="p-4 rounded-lg border border-white/10 hover:border-cyan-500/30 transition-colors group"
        >
          <Database className="w-4 h-4 text-cyan-400 mb-2" />
          <div className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
            Cite Ledger Methodology
          </div>
          <div className="text-xs text-slate-500 mt-1">How truth is generated</div>
        </Link>
      </nav>
    </PublicPageFrame>
  );
}
