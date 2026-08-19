import {
  ShieldCheck,
  Workflow,
  SearchCheck,
  Wrench,
  Lock,
  AlertTriangle,
  BookOpen,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import PageQASection from '../components/PageQASection.js';

const DETTERM_FAQ = [
  {
    question: 'What does determinism mean in the context of AiVIS audits?',
    answer:
      'Determinism in this system means that the same URL, scanned at the same time with the same configuration, produces the same evidence artifacts, the same score, and the same remediation recommendations. Non-deterministic systems produce different outputs for identical inputs because they rely on stochastic model inference at scoring time. AiVIS separates extraction (which may use AI for query generation and content analysis) from validation and scoring (which apply deterministic rules over recorded evidence). This separation ensures that audit results are reproducible and auditable.',
  },
  {
    question: 'Why does AiVIS separate extraction from scoring?',
    answer:
      'Extraction involves parsing rendered HTML, running AI-assisted query expansion, and collecting citation test results — steps where model behavior can vary between runs. Scoring involves applying fixed rules over the evidence collected during extraction. By separating these stages, AiVIS ensures that the scoring layer is fully reproducible even when upstream extraction introduces variability. The score snapshot captures a hash of the evidence used, so any later audit of the same URL can be compared against a fixed reference point rather than a shifting baseline.',
  },
  {
    question: 'What happens when a pipeline stage fails?',
    answer:
      'When a stage fails after a usage reservation has been made, the system either releases the reservation or issues an equivalent credit. Transient failures are retried while keeping the reservation. Permanent failures release the reservation entirely. Partial success credits the user proportionally to the billable stages completed. The response always preserves the complete response shape with a degraded flag and a missingStages array so the client can render what was collected without presenting incomplete data as a full result.',
  },
  {
    question: 'How does the BRAG protocol enforce evidence standards?',
    answer:
      'BRAG stands for Based, Retrieval, Auditable, Grading. Every finding must satisfy all four criteria: Based (crawl-observable evidence exists), Retrieval (the evidence demonstrates what an AI engine would extract), Auditable (the finding carries an evidence ID traceable to a specific scan), and Grading (deterministic validation confirms the evidence supports the claim). Findings that fail any criterion are either withheld or labeled as uncertain rather than included in the score as if they were confirmed.',
  },
  {
    question: 'What is the score snapshot and why does it matter?',
    answer:
      'The score snapshot is a frozen record of the final Extraction Risk Index, its component dimension scores, the calculation hash, and the evidence IDs used. It exists so that two audits of the same URL at different times can be compared with a fixed reference. Without the snapshot, score changes between audits could reflect differences in model behavior, timing, or upstream data sources rather than actual content changes. The snapshot pins each audit to a specific evidence set.',
  },
];

const sections = [
  {
    title: 'Gap',
    body: 'Most AI audit products describe outcomes without proving reproducibility. When model drift changes outputs, teams cannot tell whether score movement reflects real content change or inference instability. Without a deterministic reference point, every comparison between audits is unreliable because the baseline itself may have shifted.',
    icon: SearchCheck,
  },
  {
    title: 'Evidence',
    body: 'AiVIS Cite Ledger runs a deterministic validation gate over extraction artifacts, records ledger-linked evidence IDs, and preserves pipeline stage provenance for each result. Every finding is tied to a specific DOM snapshot, JSON-LD node, robots directive, or citation test outcome. If evidence is missing, findings are withheld instead of guessed.',
    icon: ShieldCheck,
  },
  {
    title: 'Fix',
    body: 'Treat every audit as a repeatable pipeline: run extraction, launch citation analysis, validate determinism, then route approved remediations into PR workflows. Compare deltas against the same URL and evidence class so that score changes reflect real content modifications, not inference variance.',
    icon: Wrench,
  },
] as const;

export default function DeterminismExplainerPage() {
  usePageMeta({
    title: 'How Determinism Works | AiVIS Cite Ledger',
    description:
      'Technical explainer for AiVIS Cite Ledger determinism gate, evidence provenance, and repeatable citation observability validation.',
    path: '/determinism',
    structuredData: [
      buildWebPageSchema({
        path: '/determinism',
        name: 'How Determinism Works | AiVIS Cite Ledger',
        description:
          'Technical explainer for AiVIS Cite Ledger determinism gate, evidence provenance, and repeatable citation observability validation.',
      }),
      buildFaqSchema(DETTERM_FAQ, { path: '/determinism' }),
    ],
  });

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <section className="rounded-2xl border border-white/10 bg-black/25 p-6 sm:p-8">
        <p className="text-xs uppercase tracking-[0.2em] text-[#ffd27a]">System Explainer</p>
        <h1 className="mt-3 text-3xl font-semibold text-white sm:text-4xl">
          How The Determinism Gate Works
        </h1>
        <p className="mt-4 max-w-3xl text-sm leading-7 text-white/75">
          AiVIS Cite Ledger is AI Citation Observability Infrastructure. This page explains why
          deterministic validation exists, what evidence is required for a claim to pass, and how
          remediation is tied to forensic traceability instead of optimistic model output.
        </p>
        <div className="mt-6 inline-flex items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-xs text-emerald-200">
          <Workflow className="h-3.5 w-3.5" />
          Extraction + Remediation Engine
        </div>
      </section>

      {/* Gap → Evidence → Fix */}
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

      {/* Why determinism matters */}
      <section className="mt-10 rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
        <div className="flex items-center gap-2 text-[#ffd27a] mb-4">
          <Lock className="h-4 w-4" />
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em]">
            Why Determinism Matters
          </h2>
        </div>
        <div className="space-y-4 text-sm leading-7 text-white/75">
          <p>
            AI systems are inherently non-deterministic. The same query to the same model can
            produce different answers depending on temperature settings, context window state, model
            version, and sampling strategy. This means that an audit tool which relies on live AI
            inference for both data collection <em>and</em> scoring will produce different results
            for the same page on consecutive runs — even if the page has not changed.
          </p>
          <p>
            For a platform that claims to measure citation readiness, this is a critical problem. If
            your score changes between Tuesday and Thursday, you need to know whether that change
            reflects a real content modification, a model behavior shift, or simple inference
            variance. Without deterministic separation, every comparison between audits is
            unreliable because the baseline itself moves.
          </p>
          <p>
            AiVIS solves this by separating the pipeline into two layers:{' '}
            <strong>extraction</strong> (which may use AI models for query generation and content
            analysis) and <strong>validation and scoring</strong> (which apply deterministic rules
            over recorded evidence). The extraction layer collects artifacts — DOM snapshots,
            JSON-LD nodes, robots directives, heading hierarchies, citation test outcomes — and
            persists them with evidence IDs. The scoring layer then reads those persisted artifacts
            and applies fixed rules. This means the score is a function of recorded evidence, not of
            live model inference.
          </p>
        </div>
      </section>

      {/* Pipeline stages */}
      <section className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
        <div className="flex items-center gap-2 text-[#ffd27a] mb-4">
          <BookOpen className="h-4 w-4" />
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em]">
            Pipeline Execution Order
          </h2>
        </div>
        <p className="text-sm text-white/60 mb-5 leading-relaxed">
          Every audit follows a fixed pipeline order. Each stage either completes successfully,
          fails with a preserved upstream state, or releases the user&apos;s usage reservation if
          the failure prevents producing usable evidence.
        </p>
        <div className="space-y-3">
          {[
            {
              stage: '1. Auth & usage gate',
              desc: 'Verify session, check tier permissions, reserve usage units.',
            },
            {
              stage: '2. Page extraction',
              desc: 'Crawl the target URL, render JavaScript, capture DOM snapshot, extract JSON-LD, heading hierarchy, meta tags, and robots directives.',
            },
            {
              stage: '3. Query expansion',
              desc: 'Generate AI-style questions from extracted content for citation testing.',
            },
            {
              stage: '4. Citation verification',
              desc: 'Run queries against multiple citation engines (DDG, Bing) in parallel and record results.',
            },
            {
              stage: '5. AI reasoning chain',
              desc: 'Feed evidence to the reasoning model for extraction scoring. Output is validated against deterministic rules.',
            },
            {
              stage: '6. Ledger persistence',
              desc: 'Write evidence artifacts, citation states, and score snapshots to the CITE LEDGER with scan-linked evidence IDs.',
            },
            {
              stage: '7. Scoring engine',
              desc: 'Apply deterministic rules over persisted evidence. Produce final Extraction Risk Index, dimension grades, and remediation paths.',
            },
          ].map((item) => (
            <div
              key={item.stage}
              className="flex items-start gap-3 rounded-lg border border-white/8 bg-white/[0.02] px-4 py-3"
            >
              <span className="text-xs font-semibold text-[#ffd27a] shrink-0 mt-0.5">
                {item.stage.split('.')[0]}.
              </span>
              <div>
                <p className="text-sm font-medium text-white/85">
                  {item.stage.split('. ').slice(1).join('. ')}
                </p>
                <p className="text-xs text-white/50 mt-1 leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Determinism Checklist */}
      <section className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <h2 className="text-lg font-semibold text-white">Determinism Checklist</h2>
        <ul className="mt-4 space-y-2 text-sm text-white/75">
          <li>1. Every surfaced finding maps to a citation state or corrective action path.</li>
          <li>
            2. Provenance fields include snapshot hash, extraction timestamp, and scoring revision.
          </li>
          <li>3. Consensus and confidence are explicit when triple-check execution is enabled.</li>
          <li>4. Remediation enters the pipeline only after evidence-backed validation.</li>
          <li>
            5. Usage reservations are released on pipeline failure to avoid charging for zero-value
            scans.
          </li>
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

      {/* Limitations */}
      <section className="mt-8 rounded-2xl border border-amber-400/15 bg-amber-400/[0.04] p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-amber-300 uppercase tracking-[0.14em] mb-3">
              What This Does Not Guarantee
            </h2>
            <div className="space-y-3 text-sm leading-7 text-white/65">
              <p>
                Deterministic scoring ensures that the same evidence produces the same score. It
                does not ensure that the evidence collection itself is free from upstream
                variability. AI query expansion models may generate different questions between
                runs. Citation engines may return different results based on timing, location, or
                index freshness. The extraction layer captures these variations as part of the
                evidence record.
              </p>
              <p>
                The system also cannot control how AI models interpret or prioritize the signals it
                measures. A perfect Extraction Risk Index score does not guarantee that ChatGPT,
                Perplexity, Claude, or Gemini will cite your page for any specific query. Citation
                decisions involve model-level inference that extends beyond what any page-level
                audit can capture. The score measures extraction readiness — the degree to which
                your page exposes clear, machine-readable signals — not citation certainty.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="mt-10">
        <PageQASection items={DETTERM_FAQ} />
      </section>
    </main>
  );
}
