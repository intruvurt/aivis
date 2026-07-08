import { ShieldCheck, Workflow, SearchCheck, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';

const sections = [
  {
    title: 'Gap',
    body: 'Most AI audit products describe outcomes without proving reproducibility. When model drift changes outputs, teams cannot tell whether score movement reflects real content change or inference instability.',
    icon: SearchCheck,
  },
  {
    title: 'Evidence',
    body: 'AiVIS Cite Ledger runs a deterministic validation gate over extraction artifacts, records ledger-linked evidence IDs, and preserves pipeline stage provenance for each result. If evidence is missing, findings are withheld instead of guessed.',
    icon: ShieldCheck,
  },
  {
    title: 'Fix',
    body: 'Treat every audit as a repeatable pipeline: run extraction, launch citation analysis, validate determinism, then route approved remediations into PR workflows. Compare deltas against the same URL and evidence class.',
    icon: Wrench,
  },
] as const;

export default function DeterminismExplainerPage() {
  usePageMeta({
    title: 'How Determinism Works | AiVIS Cite Ledger',
    description:
      'Technical explainer for AiVIS Cite Ledger determinism gate, evidence provenance, and repeatable citation observability validation.',
    path: '/determinism',
  });

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <section className="rounded-2xl border border-white/10 bg-black/25 p-6 sm:p-8">
        <p className="text-xs uppercase tracking-[0.2em] text-[#ffd27a]">System Explainer</p>
        <h1 className="mt-3 text-3xl font-semibold text-white sm:text-4xl">
          How The Determinism Gate Works
        </h1>
        <p className="mt-4 max-w-3xl text-sm leading-7 text-white/75">
          AiVIS Cite Ledger is AI Citation Observability Infrastructure. This page explains why deterministic
          validation exists, what evidence is required for a claim to pass, and how remediation is
          tied to forensic traceability instead of optimistic model output.
        </p>
        <div className="mt-6 inline-flex items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-xs text-emerald-200">
          <Workflow className="h-3.5 w-3.5" />
          Extraction + Remediation Engine
        </div>
      </section>

      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <article
              key={section.title}
              className="rounded-xl border border-white/10 bg-white/[0.03] p-4"
            >
              <div className="flex items-center gap-2 text-[#ffd27a]">
                <Icon className="h-4 w-4" />
                <h2 className="text-sm font-semibold uppercase tracking-[0.14em]">
                  {section.title}
                </h2>
              </div>
              <p className="mt-3 text-sm leading-6 text-white/75">{section.body}</p>
            </article>
          );
        })}
      </section>

      <section className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <h2 className="text-lg font-semibold text-white">Determinism Checklist</h2>
        <ul className="mt-4 space-y-2 text-sm text-white/75">
          <li>1. Every surfaced finding maps to a citation state or corrective action path.</li>
          <li>
            2. Provenance fields include snapshot hash, extraction timestamp, and scoring revision.
          </li>
          <li>3. Consensus and confidence are explicit when triple-check execution is enabled.</li>
          <li>4. Remediation enters the pipeline only after evidence-backed validation.</li>
        </ul>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/app/pipeline"
            className="rounded-lg bg-[#f0b860] px-4 py-2 text-sm font-semibold text-black hover:bg-[#ffd080]"
          >
            Open System Status
          </Link>
          <Link
            to="/"
            className="rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
          >
            Launch Citation Analysis
          </Link>
        </div>
      </section>
    </main>
  );
}

