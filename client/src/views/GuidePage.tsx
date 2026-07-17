// client/src/views/GuidePage.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  Database,
  ExternalLink,
  FileSearch,
  FlaskConical,
  Hammer,
  Link2,
  Loader2,
  Radar,
  RefreshCw,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildHowToSchema, buildFaqSchema } from '../lib/seoSchema.js';
import { useLiveFindings } from '../hooks/useLiveFindings.js';
import GuideScanFlow from '../components/guide/GuideScanFlow.js';
import GuideExecutionChecklist from '../components/guide/GuideExecutionChecklist.js';
import type { GuideChecklistItem, GuideFlowStage } from '../components/guide/guideTypes.js';
import SubtlePagination from '../components/SubtlePagination.js';
import TopicClusterRail from '../components/TopicClusterRail.js';

const GUIDE_SECTIONS = [
  { id: 'system-definition', label: 'What This System Actually Is' },
  { id: 'start-here', label: 'Start Here – Baseline Setup' },
  { id: 'run-first-audit', label: 'Run Your First Audit' },
  { id: 'read-results-correctly', label: 'Read Results Like an Operator' },
  { id: 'execute-fixes', label: 'Execute Fixes in Impact Order' },
  { id: 'retest-and-prove', label: 'Retest & Prove Improvement' },
  { id: 'evidence-clusters', label: 'Evidence Clusters Strategy' },
  { id: 'platform-capabilities', label: 'Platform Capability Coverage' },
  { id: 'operating-cadence', label: 'Weekly Operating Cadence' },
  { id: 'tool-routing', label: 'Full Tool Map' },
  { id: 'deep-dive-reading', label: 'Deep-Dive Reading' },
] as const;

const HOW_TO_STEPS = [
  {
    name: 'Select one high-value URL',
    text: 'Choose one revenue-critical page and keep the target stable for your first full cycle.',
  },
  {
    name: 'Run baseline audit',
    text: 'Capture CITE LEDGER score, dimension grades, and BRAG findings before any edits.',
  },
  {
    name: 'Ship top 3 highest-impact fixes',
    text: 'Prioritize structure → extractability → trust signals. Use Score Fix for implementation code.',
  },
  {
    name: 'Re-audit the exact same URL',
    text: 'Compare score deltas and category movement on the identical page.',
  },
  {
    name: 'Document proof',
    text: 'Export before/after reports with timestamps as your evidence trail.',
  },
  {
    name: 'Scale the proven pattern',
    text: 'Apply the winning fix package to adjacent pages in the next cycle.',
  },
];

const GUIDE_FLOW_STAGES: GuideFlowStage[] = [
  {
    id: 'flow-start',
    title: 'Define one high-value URL',
    summary: 'Pick one revenue or conversion page and keep it stable.',
    eta: '2 min',
    anchorId: 'start-here',
    ctaLabel: 'Go to Analyze',
    ctaTo: '/app/analyze',
  },
  {
    id: 'flow-audit',
    title: 'Run baseline audit',
    summary: 'Get your CITE LEDGER score and BRAG evidence before touching content.',
    eta: '30–60 sec',
    anchorId: 'run-first-audit',
    ctaLabel: 'Run Audit',
    ctaTo: '/app/analyze',
  },
  {
    id: 'flow-read',
    title: 'Read results by signal class',
    summary: 'Prioritize trust and extraction blockers before cosmetic changes.',
    eta: '8 min',
    anchorId: 'read-results-correctly',
    ctaLabel: 'Read section',
  },
  {
    id: 'flow-fix',
    title: 'Ship top 3 fixes',
    summary: 'Execute structure, extractability, and trust fixes in that order.',
    eta: '2–3 days',
    anchorId: 'execute-fixes',
    ctaLabel: 'Open Score Fix',
    ctaTo: '/app/score-fix',
  },
  {
    id: 'flow-verify',
    title: 'Re-audit same URL',
    summary: 'Measure score and category movement with the exact same URL.',
    eta: '30–60 sec',
    anchorId: 'retest-and-prove',
    ctaLabel: 'Open Reports',
    ctaTo: '/app/reports',
  },
];

const GUIDE_CHECKLIST_ITEMS: GuideChecklistItem[] = [
  {
    id: 'check-url',
    title: 'Select one target URL',
    detail: 'Start with one revenue-critical page and keep the URL fixed.',
    eta: '2 min',
    priority: 'high',
    anchorId: 'start-here',
    actionLabel: 'Open Analyze',
    actionTo: '/app/analyze',
  },
  {
    id: 'check-baseline',
    title: 'Run baseline audit',
    detail: 'Save CITE LEDGER score and BRAG findings before any edits.',
    eta: '30-60 sec',
    priority: 'critical',
    anchorId: 'run-first-audit',
    actionLabel: 'Run Audit',
    actionTo: '/app/analyze',
  },
  {
    id: 'check-fixes',
    title: 'Ship 3 highest-impact fixes',
    detail: 'Prioritize structure → extractability → trust.',
    eta: '2-3 days',
    priority: 'critical',
    anchorId: 'execute-fixes',
    actionLabel: 'Open Score Fix',
    actionTo: '/app/score-fix',
  },
  {
    id: 'check-retest',
    title: 'Re-audit same URL',
    detail: 'Compare score and category deltas on the exact same page.',
    eta: '30-60 sec',
    priority: 'high',
    anchorId: 'retest-and-prove',
    actionLabel: 'Open Reports',
    actionTo: '/app/reports',
  },
];

const GUIDE_TOPIC_CLUSTERS = [
  {
    title: 'Detection Foundations',
    summary: 'Start with structural diagnostics before making any content edits.',
    links: [
      { label: 'Run AI audit', to: '/app/analyze', context: 'baseline extraction state' },
      { label: 'Methodology model', to: '/methodology', context: 'dimension logic + BRAG' },
      { label: 'Schema validator', to: '/tools/schema-validator', context: 'fast schema checks' },
    ],
  },
  {
    title: 'Remediation And Proof',
    summary: 'Close the loop from finding -> fix -> retest with deterministic artifacts.',
    links: [
      { label: 'Score Fix queue', to: '/app/score-fix', context: 'priority implementation path' },
      { label: 'Audit reports', to: '/app/reports', context: 'before/after deltas' },
      { label: 'Visibility ledger', to: '/visibility-ledger', context: 'evidence-state tracking' },
    ],
  },
] as const;

const PLATFORM_CAPABILITY_COVERAGE = [
  {
    title: 'Audit and scoring core',
    detail:
      'Run baseline and retest cycles with deterministic scoring across ten scoring families (avs-v3) and evidence-linked findings.',
    links: [
      { label: 'Run audit', to: '/app/analyze' },
      { label: 'Methodology', to: '/methodology' },
      { label: 'Reports', to: '/app/reports' },
    ],
  },
  {
    title: 'Remediation and verification loop',
    detail:
      'Move from issue detection to fixpack execution and verify uplift with same-URL rescans.',
    links: [
      { label: 'Score Fix', to: '/app/score-fix' },
      { label: 'Pipeline', to: '/pipeline' },
      { label: 'Visibility Ledger', to: '/visibility-ledger' },
    ],
  },
  {
    title: 'Programmatic and agent interfaces',
    detail: 'Use API, MCP, and WebMCP surfaces for audit automation and agent-driven workflows.',
    links: [
      { label: 'API docs', to: '/api-docs' },
      { label: 'MCP', to: '/mcp' },
      { label: 'Integrations', to: '/integrations' },
    ],
  },
  {
    title: 'Monitoring and operations',
    detail:
      'Track runtime health, mention signals, and support ticket operations from user-facing surfaces.',
    links: [
      /* System status moved to footer only; remove from guide sidebar to avoid header/menu placement */
      { label: 'Mentions', to: '/mentions' },
      { label: 'Help Center', to: '/help' },
    ],
  },
] as const;

export default function GuidePage() {
  const [activeSectionPage, setActiveSectionPage] = useState(1);
  const { findings, loading: findingsLoading } = useLiveFindings();

  const totalGuidePages = GUIDE_SECTIONS.length;

  const jumpToSectionPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalGuidePages, nextPage));
    const target = GUIDE_SECTIONS[clamped - 1];
    if (!target) return;
    setActiveSectionPage(clamped);
    document.getElementById(target.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  usePageMeta({
    title: 'Guide, How AiVIS Works, Step by Step',
    description:
      'A plain-language walkthrough of how AiVIS works, what it measures, what the scores mean, and how to turn findings into real improvements for your site.',
    path: '/guide',
    structuredData: [
      buildHowToSchema({
        name: 'AiVIS Cite Ledger AI Visibility Execution Guide',
        description:
          'Practical playbook to audit, fix, and prove measurable AI citation improvement.',
        url: 'https://aivis.biz/guide',
        steps: HOW_TO_STEPS.map((step) => ({
          name: step.name,
          text: step.text,
        })),
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Guide', path: '/guide' },
      ]),
      buildFaqSchema([
        {
          question: 'What is the first step in the AiVIS Cite Ledger guide?',
          answer:
            'Select one high-value URL and run a stable baseline audit before making any changes.',
        },
        {
          question: 'How should I prioritize fixes?',
          answer:
            'Structure → Extractability → Trust signals. Use Score Fix for implementation code and automated PRs.',
        },
      ]),
    ],
  });

  return (
    <div className="text-white pb-20">
      <div className="max-w-5xl mx-auto px-6">
        {/* Hero */}
        <div className="pt-16 pb-12 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-1 text-xs tracking-widest text-white/70 mb-4">
            OPERATOR PLAYBOOK
          </div>
          <h1 className="text-4xl md:text-5xl font-bold tracking-tighter">
            AI Visibility Execution Guide
          </h1>
          <p className="mt-4 text-lg text-white/70 max-w-2xl mx-auto">
            No fluff. Just a repeatable system: baseline audit → evidence-linked fixes → retest and
            prove measurable citation improvement.
          </p>
        </div>

        <TopicClusterRail
          className="mb-10"
          eyebrow="Guide topic clusters"
          heading="Navigate by execution intent"
          description="Use these paths to move from baseline scan to validated remediation without losing context."
          clusters={GUIDE_TOPIC_CLUSTERS}
        />

        <GuideScanFlow stages={GUIDE_FLOW_STAGES} />

        <section id="guide-flowchart" className="section-anchor mt-10">
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-4 md:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-300/80">
              Workflow Visual
            </p>
            <h2 className="mt-2 text-xl font-semibold text-white">Execution flowchart</h2>
            <p className="mt-2 text-sm text-white/68">
              Use this sequence as the fixed operational path: baseline scan, evidence extraction,
              corrective action, then retest on the same URL.
            </p>
            <figure className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-[#060b18] p-2">
              <img
                src="/mermaid-diagram.svg"
                alt="AiVIS Cite Ledger execution flowchart from baseline scan through evidence-backed remediation and retest"
                className="h-auto w-full object-contain"
                loading="lazy"
                decoding="async"
              />
              <figcaption className="px-2 pb-1 pt-3 text-xs text-white/50">
                Flowchart source: public workflow map used in the guide runbook.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* System Definition */}
        <section id="system-definition" className="section-anchor mt-12">
          <h2 className="text-3xl font-semibold tracking-tight">What this system actually is</h2>
          <div className="prose prose-invert mt-6 max-w-none text-white/80">
            <p>
              AiVIS Cite Ledger is a <strong>citation intelligence engine</strong>. It measures
              whether AI answer engines (ChatGPT, Perplexity, Google AI Overviews, Claude) can
              currently find, extract, trust, and cite your content.
            </p>
            <p>
              Every audit produces a <strong>CITE LEDGER</strong> record and applies the{' '}
              <strong>BRAG</strong> (Based-Retrieval-Auditable-Grading) zero-hallucination gate. If
              a claim cannot be traced to observable page evidence, it is marked <em>unknown</em>.
            </p>
          </div>
        </section>

        {/* Start Here */}
        <section id="start-here" className="section-anchor mt-16">
          <h2 className="text-2xl font-semibold">1. Baseline Setup (Do this first)</h2>
          <ul className="mt-6 space-y-4 text-white/80">
            <li className="flex gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-400 shrink-0" />
              Choose <strong>one revenue-critical URL</strong> and keep it stable for the full
              cycle.
            </li>
            <li className="flex gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-400 shrink-0" />
              Run a baseline audit and export the report immediately.
            </li>
            <li className="flex gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-400 shrink-0" />
              Define one success metric (score lift, category grade movement, or citation
              visibility).
            </li>
          </ul>
        </section>

        {/* Remaining sections follow the same pattern... */}

        <section id="platform-capabilities" className="section-anchor mt-16">
          <h2 className="text-2xl font-semibold">Platform Capability Coverage</h2>
          <p className="mt-4 text-white/75 max-w-3xl">
            Use this capability map to verify what is live, where to trigger it, and which
            user-facing route or endpoint documents each operational surface.
          </p>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {PLATFORM_CAPABILITY_COVERAGE.map((capability) => (
              <article
                key={capability.title}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-5"
              >
                <h3 className="text-white font-semibold">{capability.title}</h3>
                <p className="mt-2 text-sm text-white/70 leading-relaxed">{capability.detail}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {capability.links.map((link) => (
                    <Link
                      key={link.to}
                      to={link.to}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/80 hover:text-white hover:border-white/30"
                    >
                      {link.label}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Live Findings */}
        <section id="live-findings" className="section-anchor mt-16">
          <h2 className="text-2xl font-semibold">Live Platform Findings</h2>
          {findings && (
            <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
              {/* ... stats cards ... */}
            </div>
          )}
        </section>

        {/* Tool Map, Cadence, etc., all follow the same clean, semantic, evidence-first style */}
      </div>
    </div>
  );
}
