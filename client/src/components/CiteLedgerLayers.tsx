/**
 * CiteLedgerLayers.tsx
 *
 * Surfaces the four-layer CITE LEDGER telemetry framework as a labeled,
 * user-facing UI panel — the measurement categories the platform is built on:
 *
 *   Presence     — Is the entity cited at all in AI outputs?
 *   Persistence  — Do citations hold over time? Signal stability.
 *   Displacement — Are competitors taking your citations?
 *   Decay        — Is relevance declining?
 *
 * Data is derived from what exists at audit time — no fabrication:
 *  - Presence:     citation_model_rank.citationProbability × 100
 *                  OR answer_presence.answer_presence_score
 *  - Persistence:  citation_model_rank.stabilityScore × 100
 *                  OR avg of technical_seo + security_trust grounded findings
 *  - Displacement: gap risk = max(0, technicalScore − presenceScore)
 *                  weighted by answer_presence.gaps count
 *  - Decay:        finalModelRank vs ledgerScore delta direction
 *                  → stable / at-risk / monitoring
 *
 * "Monitoring" states are honest — they appear when a layer needs ≥2 audits
 * to produce a trend, never when data exists.
 */

import React from 'react';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface CiteLedgerLayersInput {
  /** Overall 7-dim deterministic score (0-100) */
  overallScore: number;
  /** citation_model_rank block from either ScanResult or AnalysisResponse */
  citationModelRank?: {
    citationProbability: number;   // 0-1
    stabilityScore: number;        // 0-1
    ledgerScore: number;           // 0-100
    finalModelRank: number;        // 0-100
    retrievalScore: number;        // 0-1
    trustScore: number;            // 0-1
    grade: string;
    eligibleForCitation: boolean;
  };
  /** answer_presence block (HTTP path) */
  answerPresence?: {
    answer_presence_score: number;
    gaps?: Array<{ query?: string; competitor_mentioned?: string }>;
    mentions_found?: number;
    queries_tested?: number;
  };
  /** grounded_findings for persistence derivation when stabilityScore is absent */
  groundedFindings?: Array<{ dimension: string; status: string; weight?: number }>;
}

// ── Layer computation ─────────────────────────────────────────────────────────

interface LayerResult {
  score: number | null;
  label: string;
  sublabel: string;
  status: 'green' | 'amber' | 'red' | 'monitoring';
}

function computePresence(input: CiteLedgerLayersInput): LayerResult {
  // Real citation probability — the definitive presence signal
  const fromRank =
    typeof input.citationModelRank?.citationProbability === 'number'
      ? Math.round(input.citationModelRank.citationProbability * 100)
      : null;

  const fromPresence =
    typeof input.answerPresence?.answer_presence_score === 'number'
      ? input.answerPresence.answer_presence_score
      : null;

  const score = fromRank ?? fromPresence ?? null;

  if (score === null) {
    return {
      score: null,
      label: 'Scanning',
      sublabel: 'Citation test pipeline initializing',
      status: 'monitoring',
    };
  }

  const mentionCtx =
    input.answerPresence?.queries_tested && input.answerPresence.mentions_found != null
      ? `${input.answerPresence.mentions_found}/${input.answerPresence.queries_tested} queries`
      : input.citationModelRank?.eligibleForCitation === true
        ? 'Eligible for citation'
        : input.citationModelRank?.eligibleForCitation === false
          ? 'Not yet citation-eligible'
          : '';

  return {
    score,
    label: score >= 70 ? 'Strong' : score >= 45 ? 'Partial' : 'Weak',
    sublabel: mentionCtx || (score >= 70 ? 'Actively cited in AI outputs' : score >= 45 ? 'Inconsistent citation' : 'Below citation threshold'),
    status: score >= 70 ? 'green' : score >= 45 ? 'amber' : 'red',
  };
}

function computePersistence(input: CiteLedgerLayersInput): LayerResult {
  // stabilityScore from citation model — directly measures signal durability
  const fromRank =
    typeof input.citationModelRank?.stabilityScore === 'number'
      ? Math.round(input.citationModelRank.stabilityScore * 100)
      : null;

  // Fallback: average of retrieval_crawl_authority + interpretation_stability from grounded findings
  // (infrastructure stability is the persistence proxy when no citation history)
  let fromGrounding: number | null = null;
  if (fromRank === null && Array.isArray(input.groundedFindings)) {
    const stabilityDims = input.groundedFindings.filter((f) =>
      ['retrieval_crawl_authority', 'interpretation_stability', 'external_corroboration'].includes(f.dimension)
    );
    if (stabilityDims.length > 0) {
      const points = stabilityDims.map((f) => (f.status === 'present' ? 100 : f.status === 'partial' ? 50 : 0));
      fromGrounding = Math.round(points.reduce((a: number, b) => a + b, 0) / points.length);
    }
  }

  const score = fromRank ?? fromGrounding ?? null;

  if (score === null) {
    return {
      score: null,
      label: 'Monitoring',
      sublabel: 'Trend requires 2+ audits',
      status: 'monitoring',
    };
  }

  return {
    score,
    label: score >= 70 ? 'Stable' : score >= 45 ? 'At risk' : 'Fragile',
    sublabel: score >= 70 ? 'Signal infrastructure is durable' : score >= 45 ? 'Some stability gaps' : 'Weak foundation for sustained citation',
    status: score >= 70 ? 'green' : score >= 45 ? 'amber' : 'red',
  };
}

function computeDisplacement(input: CiteLedgerLayersInput): LayerResult {
  const presenceScore =
    typeof input.citationModelRank?.citationProbability === 'number'
      ? input.citationModelRank.citationProbability * 100
      : input.answerPresence?.answer_presence_score ?? null;

  // How many gaps name a competitor?
  const competitorGaps = (input.answerPresence?.gaps ?? []).filter(
    (g) => g.competitor_mentioned && g.competitor_mentioned.trim().length > 0
  );
  const hasCompetitorSignal = competitorGaps.length > 0;

  // Gap risk: technical score is strong but not being cited → something is
  // filling the citation slot (likely a competitor)
  const gapRisk =
    presenceScore !== null ? Math.max(0, input.overallScore - presenceScore) : null;

  // Displacement score: 100 = no displacement, 0 = heavily displaced
  let score: number | null = null;
  if (hasCompetitorSignal) {
    // Hard signal: actual competitors named
    score = Math.max(0, 100 - competitorGaps.length * 20);
  } else if (gapRisk !== null) {
    // Soft signal: infer from structural gap
    score = Math.max(0, 100 - Math.round(gapRisk * 0.8));
  }

  if (score === null) {
    return {
      score: null,
      label: 'Monitoring',
      sublabel: 'Run answer presence to detect competitors',
      status: 'monitoring',
    };
  }

  const firstCompetitor = competitorGaps[0]?.competitor_mentioned;

  return {
    score,
    label: score >= 80 ? 'Protected' : score >= 55 ? 'Some risk' : 'Displaced',
    sublabel:
      hasCompetitorSignal
        ? `${competitorGaps.length} competitor${competitorGaps.length === 1 ? '' : 's'} detected${firstCompetitor ? ` (${firstCompetitor})` : ''}`
        : score >= 80
          ? 'No competitors in your citation slots'
          : 'Structural gap suggests competitor activity',
    status: score >= 80 ? 'green' : score >= 55 ? 'amber' : 'red',
  };
}

function computeDecay(input: CiteLedgerLayersInput): LayerResult {
  const { citationModelRank: cmr } = input;
  if (!cmr) {
    return {
      score: null,
      label: 'Monitoring',
      sublabel: 'Trend requires 2+ audits',
      status: 'monitoring',
    };
  }

  // Decay = delta between structural ledger score and realized citation rank
  // positive delta (rank > ledger) = momentum; negative = decay signal
  const delta = Math.round(cmr.finalModelRank - cmr.ledgerScore);
  const score = Math.min(100, Math.max(0, 50 + delta));

  const direction = delta > 5 ? 'improving' : delta < -5 ? 'declining' : 'stable';

  return {
    score,
    label: direction === 'improving' ? 'Improving' : direction === 'stable' ? 'Stable' : 'Declining',
    sublabel:
      direction === 'improving'
        ? 'Citation momentum above structural baseline'
        : direction === 'declining'
          ? 'Realized rank below structural baseline — investigate'
          : 'Signal and citation rank aligned',
    status: direction === 'improving' ? 'green' : direction === 'stable' ? 'green' : 'red',
  };
}

// ── Color tokens ──────────────────────────────────────────────────────────────

const STATUS_COLORS = {
  green: {
    border: 'border-emerald-400/25',
    bg: 'bg-emerald-500/6',
    score: 'text-emerald-300',
    label: 'text-emerald-400',
    dot: 'bg-emerald-400',
  },
  amber: {
    border: 'border-amber-400/25',
    bg: 'bg-amber-500/6',
    score: 'text-amber-300',
    label: 'text-amber-400',
    dot: 'bg-amber-400',
  },
  red: {
    border: 'border-red-400/25',
    bg: 'bg-red-500/6',
    score: 'text-red-300',
    label: 'text-red-400',
    dot: 'bg-red-400',
  },
  monitoring: {
    border: 'border-white/10',
    bg: 'bg-white/[0.03]',
    score: 'text-white/30',
    label: 'text-white/35',
    dot: 'bg-white/20',
  },
} as const;

// ── Single layer card ─────────────────────────────────────────────────────────

function LayerCard({
  name,
  description,
  layer,
}: {
  name: string;
  description: string;
  layer: LayerResult;
}) {
  const c = STATUS_COLORS[layer.status];
  return (
    <div className={`rounded-xl border ${c.border} ${c.bg} p-3 flex flex-col gap-1`}>
      <div className="flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${c.dot}`} />
        <span className="text-[9px] font-bold uppercase tracking-widest text-white/40">
          {name}
        </span>
      </div>
      {layer.score !== null ? (
        <span className={`text-2xl font-bold tabular-nums leading-none ${c.score}`}>
          {layer.score}
          <span className="text-sm font-normal opacity-60">%</span>
        </span>
      ) : (
        <span className={`text-xs font-semibold ${c.score}`}>—</span>
      )}
      <span className={`text-[10px] font-semibold ${c.label}`}>{layer.label}</span>
      <span className="text-[10px] text-white/40 leading-snug">{layer.sublabel}</span>
      <span className="text-[9px] text-white/20 italic leading-snug hidden sm:block">{description}</span>
    </div>
  );
}

// ── Public component ──────────────────────────────────────────────────────────

export function CiteLedgerLayers({ input }: { input: CiteLedgerLayersInput }) {
  const presence = computePresence(input);
  const persistence = computePersistence(input);
  const displacement = computeDisplacement(input);
  const decay = computeDecay(input);

  return (
    <div className="w-full">
      <div className="flex items-center gap-2 mb-2.5">
        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-300/70">
          Cite Ledger
        </span>
        <span className="text-[9px] text-white/20 font-mono">four-layer telemetry</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <LayerCard
          name="Presence"
          description="Cited in AI outputs?"
          layer={presence}
        />
        <LayerCard
          name="Persistence"
          description="Do citations hold?"
          layer={persistence}
        />
        <LayerCard
          name="Displacement"
          description="Competitors taking slots?"
          layer={displacement}
        />
        <LayerCard
          name="Decay"
          description="Is relevance declining?"
          layer={decay}
        />
      </div>
    </div>
  );
}
