import React from 'react';
import { Activity, Database, ShieldCheck, Gauge, Workflow, FileCheck2 } from 'lucide-react';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import SystemStatusTiles from '../components/SystemStatusTiles.js';

const STATUS_BLOCKS = [
  {
    label: 'Citation Workers Active',
    value: 'Live process pool',
    detail:
      'Concurrent workers execute crawl, extraction, citation probes, and verification stages.',
    icon: Activity,
  },
  {
    label: 'Audit Queue Throughput',
    value: 'Queue-scoped orchestration',
    detail:
      'Jobs are prioritized and processed with deterministic order controls and replay-safe routing.',
    icon: Gauge,
  },
  {
    label: 'AI Extraction Checks / Min',
    value: 'Multi-engine checks',
    detail:
      'Extraction validity is tested across answer-engine patterns before remediation plans are generated.',
    icon: Workflow,
  },
  {
    label: 'Fix Pipeline Executions',
    value: 'Evidence-linked outputs',
    detail:
      'Fix actions are compiled from traceable findings and routed through advisory, assisted, or autonomous modes.',
    icon: FileCheck2,
  },
  {
    label: 'Crawler Governance Checks',
    value: 'Policy + access controls',
    detail:
      'Robots, security & trust signals, access, and parser controls are validated before score conclusions are accepted.',
    icon: ShieldCheck,
  },
  {
    label: 'Schema Validations Processed',
    value: 'Type-safe verification',
    detail:
      'Organization, FAQPage, Article, and related schema blocks are validated for extractability and consistency.',
    icon: Database,
  },
] as const;

const PROVENANCE_POINTS = [
  'crawl snapshot hash',
  'extraction timestamp',
  'model consensus version',
  'scoring engine revision',
] as const;

const FAQ_ITEMS = [
  {
    question: 'What is the AiVIS Cite Ledger system status pipeline page?',
    answer:
      'The System Status and Pipeline page explains the operational layers that produce AiVIS Cite Ledger audit outputs: worker execution, queue throughput, extraction checks, fix pipeline runs, governance checks, and schema validation flow.',
  },
  {
    question: 'What is evidence provenance in AiVIS Cite Ledger?',
    answer:
      'Evidence provenance is the trace metadata attached to findings and outputs, including crawl snapshot hash, extraction timestamp, model consensus version, and scoring engine revision. This makes remediation outputs reproducible and defensible.',
  },
  {
    question: 'How should teams describe pipeline actions?',
    answer:
      'Use infrastructure language that reflects deterministic workflows: Initiate Extraction Audit, Start Evidence Pipeline, Launch Citation Analysis, and Run Deterministic Validation.',
  },
];

export default function SystemStatusPipelinePage() {
  usePageMeta({
    title: 'System Status & Evidence Pipeline | AiVIS Cite Ledger',
    description:
      'Operational status model for AiVIS Cite Ledger citation infrastructure: worker activity, throughput, validation flow, and evidence provenance fields used for reproducible audits.',
    path: '/system-status-pipeline',
    structuredData: [
      buildWebPageSchema({
        name: 'System Status & Evidence Pipeline',
        description:
          'Operational status model for AiVIS Cite Ledger citation infrastructure including worker activity, throughput, validation flow, and evidence provenance.',
        path: '/system-status-pipeline',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Methodology', path: '/methodology' },
        { name: 'System Status & Evidence Pipeline', path: '/system-status-pipeline' },
      ]),
      buildFaqSchema(FAQ_ITEMS, { path: '/system-status-pipeline' }),
    ],
  });

  return (
    <PublicPageFrame
      icon={Activity}
      title="System Status & Evidence Pipeline"
      subtitle="Public infrastructure view of the deterministic citation engine."
      backTo="/methodology"
    >
      <section className="mb-10 rounded-xl border border-cyan-500/25 bg-cyan-500/[0.04] p-6">
        <p className="text-lg font-medium leading-relaxed text-white">
          AiVIS Cite Ledger is infrastructure, not a generic SEO dashboard. Every insight maps to
          citation state or a corrective action path.
        </p>
        <p className="mt-3 leading-relaxed text-slate-300">
          Recommended pipeline language: <strong>Initiate Extraction Audit</strong>,{' '}
          <strong>Start Evidence Pipeline</strong>, <strong>Launch Citation Analysis</strong>,{' '}
          <strong>Run Deterministic Validation</strong>.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="mb-5 text-2xl font-bold text-white">Pipeline Status Surfaces</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {STATUS_BLOCKS.map((item) => {
            const Icon = item.icon;
            return (
              <article
                key={item.label}
                className="rounded-lg border border-white/10 bg-white/[0.02] p-4"
              >
                <div className="mb-2 flex items-center gap-2">
                  <Icon className="h-5 w-5 text-cyan-300" />
                  <h3 className="text-sm font-semibold text-white">{item.label}</h3>
                </div>
                <p className="text-sm font-medium text-cyan-200">{item.value}</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{item.detail}</p>
              </article>
            );
          })}
        </div>
      </section>

      <SystemStatusTiles />

      <section className="mb-10 rounded-xl border border-violet-500/20 bg-violet-500/[0.04] p-6">
        <h2 className="mb-3 text-2xl font-bold text-white">Evidence Provenance</h2>
        <p className="mb-4 text-slate-300">
          Each high-trust output should include provenance fields so audits remain immutable,
          reproducible, and forensic.
        </p>
        <ul className="space-y-2 text-sm text-slate-300">
          {PROVENANCE_POINTS.map((point) => (
            <li key={point}>- Generated from {point}</li>
          ))}
        </ul>
      </section>

      <section className="mb-8 rounded-xl border border-white/10 bg-black/20 p-5">
        <h2 className="mb-3 text-xl font-semibold text-white">Operational Links</h2>
        <div className="grid gap-2 text-sm text-cyan-300 md:grid-cols-2">
          <a href="/app/pipeline" className="hover:text-cyan-200">
            /app/pipeline
          </a>
          <a href="/methodology" className="hover:text-cyan-200">
            /methodology
          </a>
          <a href="/what-is-cite-ledger" className="hover:text-cyan-200">
            /what-is-cite-ledger
          </a>
          <a href="/help" className="hover:text-cyan-200">
            /help
          </a>
          <a href="/guide" className="hover:text-cyan-200">
            /guide
          </a>
          <a href="/blog" className="hover:text-cyan-200">
            /blog
          </a>
        </div>
      </section>
    </PublicPageFrame>
  );
}
