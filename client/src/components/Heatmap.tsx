/**
 * SEMANTIC OBSERVABILITY PANEL
 *
 * AiVIS models machine interpretation behavior.
 * Scores represent evidence-backed diagnostic indicators,
 * not direct answer-engine telemetry.
 */

import React, { useState } from 'react';
import { useCiteLedgerStore } from '../store/citeLedgerStore.js';
import { CiteChain } from './CiteChain.js';
import '../styles/Heatmap.css';

const Layer = ({
  label,
  score,
  refs,
  explanation,
  icon = '•',
}: {
  label: string;
  score: number;
  refs?: string[];
  explanation?: string;
  icon?: string;
}) => {
  const [expanded, setExpanded] = useState(false);

  const scoreRounded = Math.round(Number(score) || 0);

  const evidenceCount = refs?.length || 0;

  return (
    <div className="semantic-layer">
      <button
        type="button"
        className={`semantic-layer__header ${!evidenceCount ? 'semantic-layer__header--empty' : ''}`}
        onClick={() => setExpanded((v) => !v)}
        disabled={!evidenceCount}
      >
        <div className="semantic-layer__toggle">{evidenceCount ? (expanded ? '▼' : '▶') : ''}</div>

        <div>
          <div className="semantic-layer__label">
            {icon} {label}
          </div>

          <div className="semantic-layer__explanation">{explanation}</div>
        </div>

        <div
          aria-label={`${label} score ${scoreRounded} out of 100`}
          className={`semantic-layer__score ${scoreBand(scoreRounded)}`}
        >
          {scoreRounded}
        </div>

        {evidenceCount > 0 && (
          <div className="semantic-layer__evidence">
            {evidenceCount} evidence artifact{evidenceCount !== 1 ? 's' : ''}
          </div>
        )}
      </button>

      {expanded && evidenceCount > 0 && (
        <CiteChain refs={refs ?? []} compact label={`${label} Evidence`} />
      )}

      {expanded && !evidenceCount && (
        <div className="semantic-layer__missing">
          No evidence collected. Run diagnostic analysis.
        </div>
      )}
    </div>
  );
};

export const SemanticObservabilityPanel = () => {
  const scores = useCiteLedgerStore((s) => s.scoresComputed);

  const refs = useCiteLedgerStore((s) => s.scoreRefs);

  const cites = useCiteLedgerStore((s) => Object.values(s.cites));

  const hasEvidence = cites.length > 0;

  return (
    <div className="semantic-panel">
      <div className="semantic-panel__hero">
        <h2>Semantic Diagnostic Layers</h2>

        <p>Evidence-backed interpretation diagnostics. Not direct platform telemetry.</p>
      </div>

      {!hasEvidence && (
        <div className="semantic-empty">Run an audit to generate evidence-backed diagnostics.</div>
      )}

      {hasEvidence && (
        <>
          <Layer
            label="Retrieval Authority"
            score={scores.retrieval || 0}
            refs={refs.retrieval || []}
            icon="📡"
            explanation="Likelihood of retrieval across modeled answer-engine workflows."
          />

          <Layer
            label="Entity & Heading Signals"
            score={scores.entity || 0}
            refs={refs.authority || []}
            icon="🧩"
            explanation="Entity clarity and disambiguation consistency."
          />

          <Layer
            label="Semantic Compression"
            score={scores.semantic || 0}
            refs={refs.semantic || []}
            icon="📚"
            explanation="How effectively systems summarize and reuse content."
          />

          <Layer
            label="Citation Reliability"
            score={scores.citation || 0}
            refs={refs.citation || []}
            icon="🔗"
            explanation="Evidence-backed attribution likelihood."
          />

          <Layer
            label="Citation Signal Quality"
            score={scores.interpretation || 0}
            refs={refs.interpretation || []}
            icon="🧠"
            explanation="Consistency across retrieval contexts."
          />

          <Layer
            label="Competitive Substitution Risk"
            score={scores.competitor || 0}
            refs={refs.competitor || []}
            icon="⚠️"
            explanation="Likelihood competitor entities replace yours."
          />
        </>
      )}

      <div className="semantic-footer">
        {cites.length}
        evidence artifacts analyzed
      </div>
    </div>
  );
};

function scoreBand(score: number) {
  if (score >= 85) return 'excellent';

  if (score >= 70) return 'strong';

  if (score >= 50) return 'moderate';

  if (score >= 30) return 'weak';

  return 'critical';
}

/** Named alias used by ForensicAuditView */
export { SemanticObservabilityPanel as Heatmap };
