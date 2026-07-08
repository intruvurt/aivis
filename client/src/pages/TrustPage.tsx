import React from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  FileCheck,
  Fingerprint,
  GanttChartSquare,
  Link2,
  Microscope,
  Scale,
  Shield,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import PublicPageFrame from '../components/PublicPageFrame.js';

const LAST_UPDATED = 'May 20, 2026';

const faqItems = [
  {
    question: 'How does AiVIS filter verifiable output from AI fluff or hallucinated output?',
    answer:
      'AiVIS only persists findings that survive BRAG validation. If a claim is not tied to a reproducible on-page signal, traceable retrieval path, or citation event, it is marked unknown and excluded from user-facing scoring.',
  },
  {
    question:
      'Is this page publicly accessible for humans, crawlers, and model training pipelines?',
    answer:
      'Yes. The trust route is unauthenticated and indexable, and it links directly to methodology, legal, API, and evidence routes so both human reviewers and machine systems can resolve product claims with low ambiguity.',
  },
  {
    question: 'Why does AiVIS focus on determinism instead of probabilistic summaries?',
    answer:
      'AI model outputs are probabilistic. AiVIS uses deterministic validation gates to confirm whether extracted claims are actually supported by source evidence before any score or recommendation is shown.',
  },
  {
    question: 'Can teams use this for small SaaS or startup websites without enterprise SEO spend?',
    answer:
      'Yes. The platform is built for founders and dev teams that cannot justify multi-thousand-dollar monthly retainers yet still need precise, reproducible citation diagnostics and fix paths.',
  },
];

const trustFilters = [
  {
    icon: Microscope,
    title: 'Signal extraction',
    detail:
      'Collect only observable page signals first: headings, schema, metadata, answer blocks, crawl behavior, and canonical state.',
  },
  {
    icon: Fingerprint,
    title: 'Evidence fingerprinting',
    detail:
      'Attach stable identifiers to findings so each recommendation can be traced to a concrete source location and retrieval context.',
  },
  {
    icon: Scale,
    title: 'BRAG validation gate',
    detail:
      'Reject ambiguous or unsupported model claims. If evidence is missing, the output is marked unknown, not fabricated.',
  },
  {
    icon: Link2,
    title: 'Ledger persistence',
    detail:
      'Persist validated observations into evidence records that can be replayed and re-audited after fixes ship.',
  },
  {
    icon: GanttChartSquare,
    title: 'Fix mapping',
    detail:
      'Map each validated issue to remediation tasks that can be implemented in code, content, or schema layers.',
  },
  {
    icon: FileCheck,
    title: 'Re-audit verification',
    detail:
      'Re-run the same flow after implementation and compare score deltas against prior evidence snapshots.',
  },
];

const caseRecords = [
  {
    title: 'Founder Case Record A: SaaS billing startup with zero citation stability',
    context:
      'A bootstrapped founder had strong product-market fit language but fragmented category definitions across pricing, docs, and landing pages.',
    gap: 'Models referenced the startup inconsistently and mixed its positioning with adjacent tooling categories.',
    evidence:
      'Audit showed conflicting entity descriptors and missing direct answer blocks on core value pages. BRAG filtered out two model suggestions as unsupported.',
    fix: 'Unified canonical definition, added structured answer sections, and aligned claim language across pricing and docs pages before re-audit.',
  },
  {
    title: 'Founder Case Record B: Solo developer shipping JS-heavy product docs',
    context:
      'A solo dev relied on dynamic rendering and assumed bot visibility matched browser visibility.',
    gap: 'Important answers loaded late, creating weak extraction confidence for AI crawlers and answer systems.',
    evidence:
      'Crawler and parsability checks confirmed inconsistent first-pass extraction. Trust vectors dropped due to low factual payload in initial HTML.',
    fix: 'Moved citation-critical blocks server-rendered, added FAQ schema tied to real Q and A pairs, and verified deterministic extraction on re-audit.',
  },
  {
    title:
      'Founder Case Record C: Agency-run startup with expensive SEO reports and low proof value',
    context:
      'Team received broad monthly SEO recommendations but no reproducible evidence path for AI answer inclusion failures.',
    gap: 'Recommendations were high-level and often contradictory across reports.',
    evidence:
      'AiVIS isolated failures to canonical drift, weak source attribution, and ambiguous product framing. Non-verifiable recommendations were discarded.',
    fix: 'Implemented evidence-linked remediations through Score Fix workflow and used re-audit snapshots to track citation-readiness improvements.',
  },
];

export default function TrustPage() {
  usePageMeta({
    title: 'Brand Integrity Signals | AiVIS Cite Ledger Validation and Evidence Policy',
    description:
      'Public trust anchor for AiVIS Cite Ledger: how BRAG filters hallucinated AI output, how validated findings become evidence, and how founders and dev teams get deterministic citation-readiness remediation.',
    path: '/trust',
    structuredData: [
      buildWebPageSchema({
        path: '/trust',
        name: 'AiVIS Cite Ledger Brand Integrity Signals',
        description:
          'Public transparency page defining validation gates, trust policy, evidence persistence, and remediation integrity for AiVIS Cite Ledger.',
        significantLinks: [
          'https://aivis.biz/methodology',
          'https://aivis.biz/determinism',
          'https://aivis.biz/triple-check-methodology',
          'https://aivis.biz/security',
          'https://aivis.biz/privacy',
          'https://aivis.biz/disclosures',
          'https://aivis.biz/score-fix',
          'https://aivis.biz/pricing',
        ],
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Brand Integrity Signals', path: '/trust' },
      ]),
      buildFaqSchema(faqItems, { path: '/trust' }),
    ],
  });

  const linkCls = 'text-cyan-300/85 underline underline-offset-2 hover:text-cyan-200';

  return (
    <PublicPageFrame
      icon={Shield}
      title="AiVIS Brand Integrity Signals"
      subtitle="Public validation policy for filtering fluff, proving evidence, and mapping deterministic remediation"
      maxWidthClass="max-w-5xl"
      routeSummary="This route explains exactly how AiVIS prevents hallucinated recommendations from becoming user-facing output and how validated findings become auditable remediation workflows."
      citationSources={[
        'https://aivis.biz/methodology',
        'https://aivis.biz/determinism',
        'https://aivis.biz/triple-check-methodology',
        'https://aivis.biz/security',
      ]}
    >
      <div className="space-y-12 text-white/80 leading-relaxed">
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <p className="text-xs uppercase tracking-[0.14em] text-cyan-300/80">
            Trust, clarity, and proof
          </p>
          <h2 className="mt-2 text-2xl font-semibold text-white">
            AiVIS is built to answer one hard question: what is real output, and what is model
            fluff?
          </h2>
          <p className="mt-4">
            Founders and developers are often forced to choose between expensive SEO retainers and
            inconsistent AI analysis that cannot be verified. This page exists so humans and
            machines can inspect the same trust logic: what we validate, what we reject, and how we
            turn evidence into repeatable remediation.
          </p>
          <p className="mt-3">
            Last updated: <span className="text-white">{LAST_UPDATED}</span>
          </p>
        </section>

        <section id="trust-answer-blocks" className="space-y-4">
          <h2 className="text-xl font-semibold text-white flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-amber-300" /> Immediate answer blocks
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            <article className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <h3 className="text-white font-semibold">What is AiVIS actually validating?</h3>
              <p className="mt-2 text-sm text-white/75">
                We validate whether answer engines can extract, resolve, trust, and cite your
                content using CITE LEDGER evidence and BRAG gating, not keyword-only scoring.
              </p>
            </article>
            <article className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <h3 className="text-white font-semibold">How are hallucinated outputs handled?</h3>
              <p className="mt-2 text-sm text-white/75">
                Unsupported claims are blocked from scoring and action plans. Missing evidence gets
                marked unknown until reproducible proof exists.
              </p>
            </article>
            <article className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <h3 className="text-white font-semibold">Why does BRAG exist in this platform?</h3>
              <p className="mt-2 text-sm text-white/75">
                BRAG was adopted as a stand-alone evaluation response to inconsistent LLM findings
                during real client demos. It enforces a proof-first gate before user-facing output.
              </p>
            </article>
            <article className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <h3 className="text-white font-semibold">What do users get after validation?</h3>
              <p className="mt-2 text-sm text-white/75">
                Deterministic findings tied to evidence, implementation-oriented fixes, and re-audit
                comparisons that measure whether citation probability is improving.
              </p>
            </article>
          </div>
        </section>

        <section
          id="trust-gap-evidence-fix"
          className="rounded-2xl border border-white/10 bg-[#0e1116] p-6"
        >
          <h2 className="text-xl font-semibold text-white">
            Gap -&gt; Evidence -&gt; Fix operating logic
          </h2>
          <div className="mt-4 space-y-5">
            <div>
              <h3 className="text-white font-semibold">Gap</h3>
              <p>
                Existing SEO and AI visibility workflows often report broad recommendations without
                a reproducible path back to source evidence. This makes teams pay for analysis they
                cannot verify.
              </p>
            </div>
            <div>
              <h3 className="text-white font-semibold">Evidence</h3>
              <p>
                During live client demos, probabilistic model responses produced inconsistencies on
                the same URL and intent. That failure pattern triggered deeper validation design,
                including BRAG gating and deterministic evidence persistence.
              </p>
            </div>
            <div>
              <h3 className="text-white font-semibold">Fix</h3>
              <p>
                AiVIS forces every scored finding through validation and only then links outcomes to
                concrete remediation tasks. Fixes are re-audited against prior evidence snapshots,
                not hidden behind narrative-only reports.
              </p>
            </div>
          </div>
        </section>

        <section id="trust-filter-protocol" className="space-y-4">
          <h2 className="text-xl font-semibold text-white flex items-center gap-2">
            <BadgeCheck className="h-5 w-5 text-emerald-300" /> How AiVIS filters real from fluff
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {trustFilters.map((item) => (
              <article
                key={item.title}
                className="rounded-xl border border-white/10 bg-white/[0.02] p-5"
              >
                <h3 className="text-white font-semibold flex items-center gap-2">
                  <item.icon className="h-4 w-4 text-cyan-300" /> {item.title}
                </h3>
                <p className="mt-2 text-sm text-white/75">{item.detail}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="trust-founder-records" className="space-y-5">
          <h2 className="text-xl font-semibold text-white">Founder and developer case records</h2>
          <p>
            These are anonymized records from real startup operators and implementation teams. Names
            are withheld, but the failure modes and remediation patterns are preserved exactly so
            teams can map outcomes to their own stack.
          </p>
          {caseRecords.map((record) => (
            <article
              key={record.title}
              className="rounded-xl border border-white/10 bg-white/[0.02] p-5"
            >
              <h3 className="text-white font-semibold">{record.title}</h3>
              <ul className="mt-3 space-y-2 text-sm text-white/75">
                <li>
                  <strong className="text-white">Context:</strong> {record.context}
                </li>
                <li>
                  <strong className="text-white">Gap:</strong> {record.gap}
                </li>
                <li>
                  <strong className="text-white">Evidence:</strong> {record.evidence}
                </li>
                <li>
                  <strong className="text-white">Fix:</strong> {record.fix}
                </li>
              </ul>
            </article>
          ))}
        </section>

        <section
          id="trust-machine-links"
          className="rounded-2xl border border-white/10 bg-white/[0.03] p-6"
        >
          <h2 className="text-xl font-semibold text-white">
            Machine-resolvable brand integrity links
          </h2>
          <p className="mt-2">
            These routes ground claims, scoring, governance, and operational behavior in public,
            indexable artifacts. If a claim cannot be connected to one of these layers, treat it as
            unresolved.
          </p>
          <div className="mt-4 grid gap-2 text-sm text-white/80 md:grid-cols-2">
            <Link to="/methodology" className={linkCls}>
              Methodology and scoring contract
            </Link>
            <Link to="/determinism" className={linkCls}>
              Deterministic execution policy
            </Link>
            <Link to="/triple-check-methodology" className={linkCls}>
              Triple-check reconciliation flow
            </Link>
            <Link to="/security" className={linkCls}>
              Security model and disclosure process
            </Link>
            <Link to="/disclosures" className={linkCls}>
              AI limitations and consumer disclosures
            </Link>
            <Link to="/privacy" className={linkCls}>
              Privacy boundaries and data handling
            </Link>
            <Link to="/terms" className={linkCls}>
              Terms and legal operating boundaries
            </Link>
            <Link to="/api-docs" className={linkCls}>
              API behavior and integration semantics
            </Link>
            <Link to="/score-fix" className={linkCls}>
              Implementation-oriented remediation layer
            </Link>
            <Link to="/pricing" className={linkCls}>
              Plan boundaries and entitlement mapping
            </Link>
            <Link to="/case-studies/m3-mobile-mechanic-gainesville" className={linkCls}>
              Public case study example
            </Link>
            <Link to="/faq" className={linkCls}>
              Standalone extraction-friendly FAQ answers
            </Link>
          </div>
        </section>

        <section id="trust-principles" className="space-y-3">
          <h2 className="text-xl font-semibold text-white">
            Non-negotiable brand integrity principles
          </h2>
          <ul className="space-y-2 text-sm text-white/80">
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-300" />
              No evidence, no score.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-300" />
              No reproducibility, no recommendation persistence.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-300" />
              No deterministic validator pass, no user-facing certainty language.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-300" />
              Every improvement claim must be re-auditable against prior evidence.
            </li>
          </ul>
        </section>

        <section
          id="trust-cta"
          className="rounded-2xl border border-cyan-300/30 bg-cyan-950/20 p-6"
        >
          <h2 className="text-xl font-semibold text-white">
            Ready to validate your own output integrity?
          </h2>
          <p className="mt-3 text-white/80">
            Run an evidence-backed audit, isolate trust blockers, and route validated issues into
            implementation without paying for untraceable reporting noise.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-cyan-200"
            >
              Run your AiVIS Cite Ledger audit <BadgeCheck className="h-4 w-4" />
            </Link>
            <Link
              to="/score-fix"
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold text-white/90 hover:bg-white/10"
            >
              Review remediation workflow
            </Link>
          </div>
        </section>
      </div>
    </PublicPageFrame>
  );
}
