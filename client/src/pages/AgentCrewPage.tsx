import React from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  FlaskConical,
  Search,
  FileText,
  CheckCircle2,
  Radar,
  Download,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { TrendingUp, AlertTriangle, CheckCircle } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';

// ── Types ────────────────────────────────────────────────────────────────────

type LedgerEvidence = {
  brag_id: string;
  claim: string;
  source_url: string;
  reliability: number;
};

type ForensicSection = {
  id: string;
  header: string;
  content: string;
  brag_evidence_refs: string[];
  confidence_score: number;
};

type ComplianceWarning = {
  type: string;
  message: string;
};

type ContentDraft = {
  draft_id: string;
  topic_cluster: string;
  status: 'pending_human_review' | 'approved' | 'rejected';
  metadata: {
    intent: string;
    target_query: string;
    predicted_citation_velocity_lift: number;
  };
  forensic_content: {
    title: string;
    body_sections: ForensicSection[];
  };
  evidence_ledger_snapshot: LedgerEvidence[];
  compliance_warnings: ComplianceWarning[];
};

const draft: ContentDraft | null = null;

const agents = [
  { name: 'Scout', icon: Search, desc: 'Discovers high-intent threads and drift opportunities.' },
  {
    name: 'Architect',
    icon: FileText,
    desc: 'Builds evidence-linked forensic drafts from ledger data.',
  },
  {
    name: 'Publisher',
    icon: CheckCircle2,
    desc: 'Ships only human-approved responses and logs provenance.',
  },
  {
    name: 'Auditor',
    icon: Radar,
    desc: 'Runs citation-hit verification and tracks velocity deltas.',
  },
];

// ── Component ─────────────────────────────────────────────────────────────────

export default function AgentCrewPage() {
  usePageMeta({
    title: 'Agent Crew Mission Control | AiVIS Cite Ledger',
    description:
      'Engineering-grade review inbox with forensic evidence mapping and human-in-the-loop governance. Coming soon for Signal tier.',
    path: '/app/agent-crew',
  });

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 text-white">
      {/* Header */}
      <div className="rounded-2xl border border-white/15 bg-white/[0.03] p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Bot className="w-6 h-6 text-amber-300" />
            <h1 className="text-2xl font-semibold">Agent Crew Mission Control</h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-300/15 text-amber-200 border border-amber-300/30">
              <FlaskConical className="w-3 h-3" /> Closed Beta
            </span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <div className="flex items-center gap-1.5 text-green-400">
              <TrendingUp className="w-4 h-4" />
              <span className="font-mono">Live ledger drafts only</span>
            </div>
            <div className="flex items-center gap-1.5 text-amber-300">
              <AlertTriangle className="w-4 h-4" />
              <span>No draft loaded</span>
            </div>
          </div>
        </div>
        <p className="mt-3 text-white/70">
          Engineering dashboard for Growth-tier review: evidence first, HITL enforced, ledger
          traceable.
        </p>
      </div>

      {/* Agent roster */}
      <div className="grid md:grid-cols-4 gap-4 mt-6">
        {agents.map((agent) => {
          const Icon = agent.icon;
          return (
            <div key={agent.name} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div className="flex items-center gap-2 font-medium">
                <Icon className="w-4 h-4 text-amber-300" />
                {agent.name}
              </div>
              <p className="mt-2 text-sm text-white/70">{agent.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Review inbox */}
      <section className="mt-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">Review Inbox · Forensic Chain of Custody</h2>
          <div className="flex gap-2">
            <button
              disabled={!draft}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-white/20 text-sm"
            >
              <Download className="w-4 h-4" /> Export Forensic Report
            </button>
            <button
              disabled={!draft}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-300 text-black font-semibold text-sm disabled:opacity-50"
            >
              Commit to Knowledge Graph &amp; Distribute <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          {/* Draft body */}
          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="text-xs text-white/60">No active ledger-backed draft</div>
            <h3 className="text-xl font-semibold mt-2">Review queue is empty</h3>
            <p className="mt-1 text-sm text-white/70">
              Agent Crew will render only drafts produced from committed cite ledger or registry
              records. Placeholder drafts are blocked from this production surface.
            </p>
          </div>

          {/* Evidence side panel */}
          <aside className="rounded-xl border border-cyan-300/30 bg-cyan-300/5 p-4">
            <h4 className="font-semibold">Evidence Side Panel</h4>
            <p className="text-xs text-white/70 mt-1">No section selected</p>
            <div className="mt-3 space-y-2">
              <div className="rounded-md border border-white/10 p-2 bg-black/20 text-sm text-white/70">
                Evidence appears here after a draft is generated from real ledger rows.
              </div>
            </div>

            <div className="mt-4 rounded-md border border-amber-300/30 bg-amber-300/5 p-2">
              <div className="text-xs font-semibold text-amber-200">Compliance Warnings</div>
              <div className="text-xs text-white/75 mt-1">
                No draft can be approved without scan_id and cite references.
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* CTAs */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-xs text-white/60 font-mono">
            draft:none · status:empty · cluster:none
          </div>
          <div className="flex items-center gap-1 text-xs text-cyan-300 font-mono">
            <CheckCircle className="w-3 h-3" />
            0 evidence refs
          </div>
        </div>
        <Link to="/help" className="px-4 py-2 rounded-lg border border-white/20">
          Read Agent Crew FAQ
        </Link>
      </div>

      {/* Controls */}
      <div className="rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 mt-6">
        <div className="flex items-center gap-2 text-amber-200 font-medium">
          <ShieldCheck className="w-4 h-4" /> Controls
        </div>
        <ul className="mt-2 text-sm text-white/75 list-disc ml-5 space-y-1">
          <li>Ledger-backed claims only (uncited claims flagged).</li>
          <li>Human approval queue before distribution.</li>
          <li>Immutable event trail for every workflow transition.</li>
        </ul>
      </div>
    </div>
  );
}

