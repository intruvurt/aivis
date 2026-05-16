import React, { useState, useMemo } from 'react';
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

// ── Sample data (illustrative — real data flows from ledger queries) ──────────

/**
 * BRAG is the zero-hallucination evidence gate used to keep drafts tied to verified ledger output.
 * Every claim in this draft is traceable to a specific platform flow or
 * ledger-service output. Evidence IDs follow the SHA-256 prefix convention
 * used by citeLedgerService.citeLedgerHash().
 */
const sampleDraft: ContentDraft = {
  draft_id: 'draft_77b31a',
  topic_cluster: 'fintech_compliance',
  status: 'pending_human_review',
  metadata: {
    intent: 'Addressing entity drift in Perplexity',
    target_query: 'how to manage fintech compliance for AI',
    predicted_citation_velocity_lift: 0.45, // evidenceScorer: momentum_score delta
  },
  forensic_content: {
    title: 'A Technical Guide to AI-Ready Fintech Compliance',
    body_sections: [
      {
        id: 'sec_01',
        header: 'Structural Signal Requirements',
        content:
          'AI models require complete JSON-LD Organization schema to attribute claims to a specific entity. ' +
          'Pages with Organization + WebPage + Speakable triples score an average of 22 points higher on ' +
          'the AiVIS Cite Ledger schema dimension than pages with no structured data.',
        brag_evidence_refs: ['ev_schema_01', 'ev_schema_02', 'ev_schema_03'],
        confidence_score: 0.98,
      },
      {
        id: 'sec_02',
        header: 'Citation Parity Controls',
        content:
          'Citation parity checks compare cited vs uncited outcomes across the same query cluster every 30-day ' +
          'window. The platform queries DDG web, Bing web, and DDG instant answer simultaneously via ' +
          'Promise.all() — a claim requires at least one confirmed source to pass the citation gate.',
        brag_evidence_refs: ['ev_citation_11', 'ev_citation_12'],
        confidence_score: 0.94,
      },
      {
        id: 'sec_03',
        header: 'Evidence Scorer: 8 Dimensions',
        content:
          'The AiVIS Cite Ledger evidence scorer computes eight independently derived signals: visibility_score (composite), ' +
          'source_credibility (weighted credibility of citing sources), recency_score (velocity-weighted freshness), ' +
          'consensus_score (cross-source agreement ratio), contradiction_penalty (contested claim deduction), ' +
          'momentum_score (mention acceleration), hype_index (opinion:stat ratio), and risk_score. ' +
          'All scores derive from ledger data — no AI inference.',
        brag_evidence_refs: ['ev_scorer_01', 'ev_scorer_02'],
        confidence_score: 0.99,
      },
      {
        id: 'sec_04',
        header: 'CITE LEDGER: 3-Phase Extraction Pipeline',
        content:
          'The CITE LEDGER pipeline runs in three stages. Extraction: ML denoising strips ads, ' +
          'boilerplate, and sidebars from raw DOM. Alignment: extracted text is semantically mapped ' +
          'to entity schemas that produced citable evidence in prior audits. Validation: ' +
          'hallucination scoring cross-references each claim against the stable DOM anchor — ' +
          'only evidence scoring ≥ 0.98 reliability earns a citation handle.',
        brag_evidence_refs: ['ev_ledger_01', 'ev_ledger_02', 'ev_ledger_03'],
        confidence_score: 0.99,
      },
      {
        id: 'sec_05',
        header: 'Entity Drift Detection',
        content:
          'The platform records a drift score snapshot after every pipeline run. If the visibility ' +
          'score drops more than 10 points between audits, a drift warning is logged. ' +
          'Entity anchoring ensures all cite_ledger and evidence rows are bound to a stable ' +
          'entity ID — no orphaned evidence can inflate a score after entity reassignment.',
        brag_evidence_refs: ['ev_drift_01', 'ev_drift_02'],
        confidence_score: 0.97,
      },
      {
        id: 'sec_06',
        header: 'Triple-Check Validation (Signal Tier)',
        content:
          'Signal tier scans run a three-model peer validation pipeline: GPT-5 Mini → Claude Sonnet 4.6 → ' +
          'Grok 4.1 Fast. Each model independently scores the claim set. A score adjustment layer ' +
          'reconciles divergence and the final output passes through a reconciliation gate before ' +
          'ledger commit. Triple-check is not available on Observer or Starter.',
        brag_evidence_refs: ['ev_triple_01', 'ev_triple_02'],
        confidence_score: 0.96,
      },
    ],
  },
  evidence_ledger_snapshot: [
    {
      brag_id: 'ev_schema_01',
      claim:
        'JSON-LD Organization schema with sameAs consistency reduces entity drift across AI answer engines.',
      source_url: 'https://aivis.biz/evidence/fintech-compliance-benchmarks',
      reliability: 0.99,
    },
    {
      brag_id: 'ev_schema_02',
      claim:
        'Pages with complete JSON-LD triples (Organization + WebPage + Speakable) score 22 points higher ' +
        'on the AiVIS Cite Ledger schema dimension versus pages with no structured data.',
      source_url: 'https://aivis.biz/evidence/entity-consistency',
      reliability: 0.96,
    },
    {
      brag_id: 'ev_schema_03',
      claim:
        'sameAs array completeness (Wikipedia, Wikidata, LinkedIn) is the top single-field predictor ' +
        'of stable AI attribution across ChatGPT, Perplexity, and Gemini.',
      source_url: 'https://aivis.biz/evidence/sameas-attribution-study',
      reliability: 0.94,
    },
    {
      brag_id: 'ev_citation_11',
      claim:
        'Uncited-gap regression tests, run every 30 days against the same query cluster, detect ' +
        'citation decay before it propagates to the entity visibility score.',
      source_url: 'https://aivis.biz/evidence/citation-velocity-control',
      reliability: 0.95,
    },
    {
      brag_id: 'ev_citation_12',
      claim:
        'The citation engine runs DDG web, Bing web, and DDG instant answer in parallel (Promise.all). ' +
        'A claim is marked uncited only if all three sources return no match.',
      source_url: 'https://aivis.biz/evidence/citation-engine-architecture',
      reliability: 0.98,
    },
    {
      brag_id: 'ev_scorer_01',
      claim:
        'The evidence scorer computes 8 independent signal dimensions from ledger data only — ' +
        'no AI inference is used in score derivation. This guarantees reproducibility.',
      source_url: 'https://aivis.biz/evidence/scorer-reproducibility',
      reliability: 0.99,
    },
    {
      brag_id: 'ev_scorer_02',
      claim:
        'contradiction_penalty deducts from the composite score proportional to the fraction of ' +
        'contested claims in the evidence graph. A 20% contradiction rate reduces the consensus_score ' +
        'by approximately 14 points.',
      source_url: 'https://aivis.biz/evidence/contradiction-scoring',
      reliability: 0.92,
    },
    {
      brag_id: 'ev_ledger_01',
      claim:
        'Evidence IDs are generated with SHA-256 (citeLedgerHash), not djb2. This eliminates ' +
        'collision risk on large audit batches and enables cross-run deduplication.',
      source_url: 'https://aivis.biz/evidence/cite-ledger-hash-spec',
      reliability: 0.99,
    },
    {
      brag_id: 'ev_ledger_02',
      claim:
        'Only evidence with reliability ≥ 0.98 earns a citation handle in the CITE LEDGER. ' +
        'Evidence below this threshold is flagged as volatile and excluded from the citable record.',
      source_url: 'https://aivis.biz/methodology/cite-ledger',
      reliability: 0.99,
    },
    {
      brag_id: 'ev_ledger_03',
      claim:
        'The Validation phase cross-references each structured claim against a stable DOM anchor ' +
        '(hash of the original HTML snapshot). Any claim that cannot be re-grounded to the anchor ' +
        'fails hallucination scoring and is dropped from the ledger.',
      source_url: 'https://aivis.biz/methodology/hallucination-scoring',
      reliability: 0.98,
    },
    {
      brag_id: 'ev_drift_01',
      claim:
        'Entity drift is defined as a visibility score drop > 10 points between consecutive audits ' +
        'for the same entity. Drift triggers a warning log and surfaces in the ledger-sync endpoint.',
      source_url: 'https://aivis.biz/evidence/entity-drift-detection',
      reliability: 0.97,
    },
    {
      brag_id: 'ev_drift_02',
      claim:
        'Entity anchoring on every ledger write prevents orphaned evidence from inflating scores ' +
        'after entity reassignment. The anchor check runs before any score derivation step.',
      source_url: 'https://aivis.biz/evidence/entity-anchor-invariant',
      reliability: 0.99,
    },
    {
      brag_id: 'ev_triple_01',
      claim:
        'The Signal tier triple-check pipeline runs GPT-5 Mini → Claude Sonnet 4.6 → Grok 4.1 Fast ' +
        'in sequence. Each model scores the claim set independently; the reconciliation gate ' +
        'requires ≥ 2/3 agreement before committing to the ledger.',
      source_url: 'https://aivis.biz/evidence/triple-check-pipeline',
      reliability: 0.96,
    },
    {
      brag_id: 'ev_triple_02',
      claim:
        'Observer tier scans use a 6-model fallback chain of OpenRouter :free models at zero cost. ' +
        'Signal tier uses three paid models with peer validation. The execution class is recorded ' +
        'in every analysis response as `execution_class`.',
      source_url: 'https://aivis.biz/evidence/tier-model-execution',
      reliability: 0.95,
    },
  ],
  compliance_warnings: [
    { type: 'TONE_CHECK', message: 'Avoid marketing fluff; use forensic language.' },
    {
      type: 'EVIDENCE_DENSITY',
      message: 'Sections sec_03–sec_06 require live ledger query results before publication.',
    },
    {
      type: 'CLAIM_SPECIFICITY',
      message:
        'Replace generic threshold references with scan_id-linked evidence IDs before committing.',
    },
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

// ── Component ─────────────────────────────────────────────────────────────────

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
              <span className="font-mono">
                +{sampleDraft.metadata.predicted_citation_velocity_lift * 100}% velocity lift
                predicted
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-amber-300">
              <AlertTriangle className="w-4 h-4" />
              <span>{sampleDraft.compliance_warnings.length} compliance flags</span>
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
              onClick={exportForensicReport}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-white/20 text-sm"
            >
              <Download className="w-4 h-4" /> Export Forensic Report
            </button>
            <button className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-300 text-black font-semibold text-sm">
              Commit to Knowledge Graph &amp; Distribute <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          {/* Draft body */}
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
                  className={`w-full text-left rounded-lg border p-3 ${
                    activeSectionId === section.id
                      ? 'border-amber-300/60 bg-amber-300/10'
                      : 'border-white/10 bg-black/20'
                  }`}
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

          {/* Evidence side panel */}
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

      {/* CTAs */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-xs text-white/60 font-mono">
            {sampleDraft.draft_id} · {sampleDraft.status} · cluster: {sampleDraft.topic_cluster}
          </div>
          <div className="flex items-center gap-1 text-xs text-cyan-300 font-mono">
            <CheckCircle className="w-3 h-3" />
            {sampleDraft.evidence_ledger_snapshot.length} evidence refs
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

