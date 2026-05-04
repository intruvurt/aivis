import React from 'react';
import { Link } from 'react-router-dom';
import { Bot, FlaskConical, Search, FileText, CheckCircle2, Radar, Lock } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';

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

export default function AgentCrewPage() {
  usePageMeta({
    title: 'Agent Crew Mission Control | AiVIS',
    description:
      'Engineering-grade review inbox with forensic evidence mapping and human-in-the-loop governance. Coming soon for Signal tier.',
    path: '/app/agent-crew',
  });

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 text-white">
      {/* Header */}
      <div className="rounded-2xl border border-white/15 bg-white/[0.03] p-6">
        <div className="flex items-center gap-3">
          <Bot className="w-6 h-6 text-amber-300" />
          <h1 className="text-2xl font-semibold">Agent Crew Mission Control</h1>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-300/15 text-amber-200 border border-amber-300/30">
            <FlaskConical className="w-3 h-3" /> Closed Beta
          </span>
        </div>
        <p className="mt-3 text-white/70">
          Engineering dashboard for Growth-tier review: evidence first, HITL enforced, ledger
          traceable.
        </p>
      </div>

      {/* Maintenance Banner */}
      <div className="mt-6 rounded-2xl border border-amber-300/40 bg-amber-300/[0.07] p-6">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-amber-300/20 flex items-center justify-center flex-shrink-0">
            <Lock className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-amber-200">
              Agent Crew is in closed beta testing
            </h2>
            <p className="mt-2 text-white/75 text-sm leading-relaxed max-w-2xl">
              The 4-agent pipeline (Scout → Architect → Publisher → Auditor) is undergoing final
              integration testing. Human-in-the-loop approval queues, ledger provenance, and
              citation-velocity verification are being validated before full release.
            </p>
            <p className="mt-3 text-white/60 text-sm">
              Full access opens to <span className="text-amber-200 font-medium">Signal tier</span>{' '}
              users in the next release. Alignment tier users will receive waitlist priority.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                to="/pricing"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-300 text-black font-semibold text-sm"
              >
                View Signal Tier
              </Link>
              <Link
                to="/app/audits"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-white/20 text-sm"
              >
                Back to Audits
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Agent roster preview — non-functional, informational only */}
      <div className="mt-8">
        <h2 className="text-sm font-medium text-white/50 uppercase tracking-widest mb-4">
          What Agent Crew will do
        </h2>
        <div className="grid md:grid-cols-4 gap-4">
          {agents.map((agent) => {
            const Icon = agent.icon;
            return (
              <div
                key={agent.name}
                className="rounded-xl border border-white/10 bg-white/[0.02] p-4 opacity-60"
              >
                <div className="flex items-center gap-2 font-medium">
                  <Icon className="w-4 h-4 text-amber-300/70" />
                  {agent.name}
                </div>
                <p className="mt-2 text-sm text-white/60">{agent.desc}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Roadmap context */}
      <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <h3 className="text-sm font-semibold text-white/70 uppercase tracking-widest mb-3">
          Release roadmap
        </h3>
        <ul className="space-y-2 text-sm text-white/60">
          <li className="flex items-start gap-2">
            <span className="w-2 h-2 rounded-full bg-green-400 mt-1.5 flex-shrink-0" />
            Scout + Architect pipeline built and tested internally
          </li>
          <li className="flex items-start gap-2">
            <span className="w-2 h-2 rounded-full bg-green-400 mt-1.5 flex-shrink-0" />
            Ledger provenance and BRAG evidence chain verified
          </li>
          <li className="flex items-start gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-300 mt-1.5 flex-shrink-0" />
            Publisher HITL approval queue — final integration testing
          </li>
          <li className="flex items-start gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-300 mt-1.5 flex-shrink-0" />
            Auditor citation-velocity verification — in progress
          </li>
          <li className="flex items-start gap-2">
            <span className="w-2 h-2 rounded-full bg-white/20 mt-1.5 flex-shrink-0" />
            Signal tier rollout — upcoming release
          </li>
        </ul>
      </div>
    </div>
  );
}

type LedgerEvidence = {
  brag_id: string;
  claim: string;
  source_url: string;
  reliability: number;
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

const sampleDraft: ContentDraft = {
  draft_id: 'draft_77b31a',
  topic_cluster: 'fintech_compliance',
  status: 'pending_human_review',
  metadata: {
    intent: 'Addressing entity drift in Perplexity',
    target_query: 'how to manage fintech compliance for AI',
    predicted_citation_velocity_lift: 0.45,
  },
  forensic_content: {
    title: 'A Technical Guide to AI-Ready Fintech Compliance',
    body_sections: [
      {
        id: 'sec_01',
        header: 'Structural Signal Requirements',
        content:
          'AI models require structured Organization schema to attribute claims to your entity.',
        brag_evidence_refs: ['ev_schema_01', 'ev_schema_02'],
        confidence_score: 0.98,
      },
      {
        id: 'sec_02',
        header: 'Citation Parity Controls',
        content:
          'Citation parity checks should compare cited vs uncited outcomes on the same query clusters every cycle.',
        brag_evidence_refs: ['ev_citation_11'],
        confidence_score: 0.94,
      },
    ],
  },
  evidence_ledger_snapshot: [
    {
      brag_id: 'ev_schema_01',
      claim: 'Valid schema increases citation probability when entity attribution is ambiguous.',
      source_url: 'https://aivis.biz/evidence/fintech-compliance-benchmarks',
      reliability: 0.99,
    },
    {
      brag_id: 'ev_schema_02',
      claim: 'sameAs consistency reduces entity drift across answer engines.',
      source_url: 'https://aivis.biz/evidence/entity-consistency',
      reliability: 0.96,
    },
    {
      brag_id: 'ev_citation_11',
      claim: 'Stable citation velocity requires periodic uncited-gap regression tests.',
      source_url: 'https://aivis.biz/evidence/citation-velocity-control',
      reliability: 0.95,
    },
  ],
  compliance_warnings: [
    { type: 'TONE_CHECK', message: 'Avoid marketing fluff; use forensic language.' },
  ],
};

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

export default function AgentCrewPage() {
  const [activeSectionId, setActiveSectionId] = useState(
    sampleDraft.forensic_content.body_sections[0]?.id
  );

  const activeSection =
    sampleDraft.forensic_content.body_sections.find((s) => s.id === activeSectionId) ||
    sampleDraft.forensic_content.body_sections[0];
  const relatedEvidence = useMemo(() => {
    const ids = new Set(activeSection?.brag_evidence_refs || []);
    return sampleDraft.evidence_ledger_snapshot.filter((ev) => ids.has(ev.brag_id));
  }, [activeSection]);

  const exportForensicReport = () => {
    const blob = new Blob([JSON.stringify(sampleDraft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sampleDraft.draft_id}-forensic-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  usePageMeta({
    title: 'Agent Crew Mission Control | AiVIS',
    description:
      'Engineering-grade review inbox with forensic evidence mapping and human-in-the-loop governance.',
    path: '/app/agent-crew',
  });

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 text-white">
      <div className="rounded-2xl border border-white/15 bg-white/[0.03] p-6">
        <div className="flex items-center gap-3">
          <Bot className="w-6 h-6 text-amber-300" />
          <h1 className="text-2xl font-semibold">Agent Crew Mission Control</h1>
        </div>
        <p className="mt-3 text-white/70">
          Engineering dashboard for Growth-tier review: evidence first, HITL enforced, ledger
          traceable.
        </p>
      </div>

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

      <section className="mt-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">Review Inbox · Forensic Chain of Custody</h2>
          <div className="flex gap-2">
            <button
              onClick={exportForensicReport}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-white/20 text-sm"
            >
              <Download className="w-4 h-4" /> Export Forensic Report
            </button>
            <button className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-300 text-black font-semibold text-sm">
              Commit to Knowledge Graph & Distribute <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="text-xs text-white/60">
              {sampleDraft.draft_id} · {sampleDraft.status} · cluster: {sampleDraft.topic_cluster}
            </div>
            <h3 className="text-xl font-semibold mt-2">{sampleDraft.forensic_content.title}</h3>
            <p className="mt-1 text-sm text-white/70">
              Intent: {sampleDraft.metadata.intent} · Query: {sampleDraft.metadata.target_query} ·
              Predicted lift: +{sampleDraft.metadata.predicted_citation_velocity_lift}
            </p>

            <div className="mt-4 space-y-3">
              {sampleDraft.forensic_content.body_sections.map((section) => (
                <button
                  key={section.id}
                  onClick={() => setActiveSectionId(section.id)}
                  className={`w-full text-left rounded-lg border p-3 ${activeSectionId === section.id ? 'border-amber-300/60 bg-amber-300/10' : 'border-white/10 bg-black/20'}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="font-medium">{section.header}</div>
                    <div className="text-xs text-white/60">
                      confidence {section.confidence_score.toFixed(2)}
                    </div>
                  </div>
                  <p className="mt-1 text-sm text-white/75">{section.content}</p>
                  <div className="mt-2 text-xs text-cyan-300">
                    Evidence refs: {section.brag_evidence_refs.join(', ')}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <aside className="rounded-xl border border-cyan-300/30 bg-cyan-300/5 p-4">
            <h4 className="font-semibold">Evidence Side Panel</h4>
            <p className="text-xs text-white/70 mt-1">Section: {activeSection?.header}</p>
            <div className="mt-3 space-y-2">
              {relatedEvidence.map((ev) => (
                <div key={ev.brag_id} className="rounded-md border border-white/10 p-2 bg-black/20">
                  <div className="text-xs text-cyan-300 font-mono">{ev.brag_id}</div>
                  <div className="text-sm mt-1">{ev.claim}</div>
                  <a
                    href={ev.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-amber-200 underline mt-1 inline-block"
                  >
                    source
                  </a>
                  <div className="text-xs text-white/60 mt-1">
                    reliability: {ev.reliability.toFixed(2)}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-md border border-amber-300/30 bg-amber-300/5 p-2">
              <div className="text-xs font-semibold text-amber-200">Compliance Warnings</div>
              {sampleDraft.compliance_warnings.map((w, idx) => (
                <div key={`${w.type}-${idx}`} className="text-xs text-white/75 mt-1">
                  {w.type}: {w.message}
                </div>
              ))}
            </div>
          </aside>
        </div>
      </section>

      <div className="mt-6 flex gap-3">
        <Link to="/pricing" className="px-4 py-2 rounded-lg bg-amber-300 text-black font-semibold">
          View Growth Pricing
        </Link>
        <Link to="/help" className="px-4 py-2 rounded-lg border border-white/20">
          Read Agent Crew FAQ
        </Link>
      </div>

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
