/**
 * citationCausalityGraph.ts
 *
 * Transforms a deterministic ScoringResult (+ optional CitationModelResult)
 * into a directed citation causality graph: CAUSE → RETRIEVAL → TRUST → OUTCOME.
 *
 * Each node represents a probabilistic influence on citation behaviour.
 * Each edge represents causal pressure between nodes.
 *
 * The graph is computed server-side and shipped with SCAN_COMPLETED so the
 * client can render it immediately with no additional API calls.
 */

import type { ScoringResult, CausalityGraph, CausalityNode, CausalityEdge } from '../../../shared/types.js';
import type { CitationModelResult } from './citationModelScorer.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getCatScore(scoring: ScoringResult, category: string): number {
  const cat = scoring.categories.find((c) => c.category === category);
  return cat ? cat.score_0_100 / 100 : 0.5;
}

/** Clamp to [0, 1] */
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

// ─── AI Model roster (matches multi-model inference tier) ─────────────────────

const AI_MODELS = ['GPT-5', 'Claude', 'Gemini', 'Perplexity', 'Grok'] as const;
// Small per-model citation variance , gives each engine a distinct probability
const MODEL_VARIANCE: Record<string, number> = {
  'GPT-5':      +0.03,
  'Claude':     +0.02,
  'Gemini':     -0.04,
  'Perplexity': +0.01,
  'Grok':       -0.02,
};

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * Build a citation causality graph from deterministic scoring data.
 *
 * @param scoring  - 7-dimension CITE LEDGER scoring result
 * @param citationModel - Optional probabilistic model rank (from citationModelScorer)
 */
export function buildCausalityGraph(
  scoring: ScoringResult,
  citationModel?: CitationModelResult,
): CausalityGraph {
  const nodes: CausalityNode[] = [];
  const edges: CausalityEdge[] = [];

  // ── Dimension scores (0–1) ─────────────────────────────────────────────────
  const schema      = getCatScore(scoring, 'schema_structured_data');
  const content     = getCatScore(scoring, 'content_depth');
  const technical   = getCatScore(scoring, 'technical_seo');
  const meta        = getCatScore(scoring, 'meta_tags_og');
  const readability = getCatScore(scoring, 'ai_readability');
  const heading     = getCatScore(scoring, 'heading_structure');
  const security    = getCatScore(scoring, 'security_trust');

  // ── STRUCTURE nodes (outer ring , causal inputs) ───────────────────────────
  nodes.push({
    id: 'schema',
    type: 'STRUCTURE',
    label: 'Schema & Structured Data',
    score: schema,
  });
  nodes.push({
    id: 'heading',
    type: 'STRUCTURE',
    label: 'Heading Structure',
    score: heading,
  });
  nodes.push({
    id: 'meta',
    type: 'STRUCTURE',
    label: 'Meta Tags & Open Graph',
    score: meta,
  });
  nodes.push({
    id: 'technical',
    type: 'STRUCTURE',
    label: 'Technical Trust',
    score: technical,
  });

  // ── ENTITY node (entity resolution hub) ───────────────────────────────────
  const entityScore = clamp01((schema + content) / 2);
  nodes.push({
    id: 'entity_resolution',
    type: 'ENTITY',
    label: 'Entity Resolution',
    score: entityScore,
  });

  // ── RETRIEVAL nodes (middle ring , signal layer) ───────────────────────────
  nodes.push({
    id: 'retrieval_rank',
    type: 'RETRIEVAL',
    label: 'AI Readability',
    score: readability,
  });
  const chunkScore = clamp01((heading + content) / 2);
  nodes.push({
    id: 'chunk_quality',
    type: 'RETRIEVAL',
    label: 'Chunk Quality',
    score: chunkScore,
  });

  // ── TRUST nodes (middle ring , authority layer) ────────────────────────────
  const freshnessScore = clamp01(technical * 0.6 + heading * 0.4);
  nodes.push({
    id: 'freshness',
    type: 'TRUST',
    label: 'Freshness Signal',
    score: freshnessScore,
  });
  nodes.push({
    id: 'source_authority',
    type: 'TRUST',
    label: 'Security & Trust',
    score: security,
  });
  nodes.push({
    id: 'content_depth',
    type: 'TRUST',
    label: 'Content Depth',
    score: content,
  });

  // ── OUTCOME nodes (right side , per-model citation results) ───────────────
  // Base citation probability: prefer citationModel.citationProbability if available.
  const baseCitProb = citationModel
    ? citationModel.citationProbability / 100
    : clamp01(schema * 0.30 + readability * 0.40 + security * 0.30);

  for (const model of AI_MODELS) {
    const prob = clamp01(baseCitProb + (MODEL_VARIANCE[model] ?? 0));
    const cited = prob >= 0.55;
    nodes.push({
      id: `outcome_${model.toLowerCase().replace(/[^a-z]/g, '')}`,
      type: 'OUTCOME',
      label: cited ? `${model} CITED` : `${model} MISSED`,
      score: prob,
      model,
    });
  }

  // ── EDGES: STRUCTURE → ENTITY / RETRIEVAL ─────────────────────────────────
  edges.push({
    source: 'schema',
    target: 'entity_resolution',
    influence: clamp01(0.18 * schema + 0.06),
    direction: schema >= 0.50 ? 'positive' : 'negative',
    confidence: 0.86,
  });
  edges.push({
    source: 'meta',
    target: 'entity_resolution',
    influence: clamp01(0.12 * meta + 0.04),
    direction: meta >= 0.50 ? 'positive' : 'negative',
    confidence: 0.76,
  });
  edges.push({
    source: 'heading',
    target: 'chunk_quality',
    influence: clamp01(0.15 * heading + 0.05),
    direction: heading >= 0.50 ? 'positive' : 'negative',
    confidence: 0.80,
  });
  edges.push({
    source: 'technical',
    target: 'retrieval_rank',
    influence: clamp01(0.14 * technical + 0.04),
    direction: technical >= 0.50 ? 'positive' : 'negative',
    confidence: 0.78,
  });
  edges.push({
    source: 'technical',
    target: 'freshness',
    influence: clamp01(0.16 * technical + 0.04),
    direction: technical >= 0.50 ? 'positive' : 'negative',
    confidence: 0.72,
  });

  // ── EDGES: ENTITY → RETRIEVAL ─────────────────────────────────────────────
  edges.push({
    source: 'entity_resolution',
    target: 'retrieval_rank',
    influence: clamp01(0.27 * entityScore + 0.08),
    direction: entityScore >= 0.50 ? 'positive' : 'negative',
    confidence: 0.88,
  });
  edges.push({
    source: 'chunk_quality',
    target: 'retrieval_rank',
    influence: clamp01(0.20 * chunkScore + 0.06),
    direction: chunkScore >= 0.50 ? 'positive' : 'negative',
    confidence: 0.78,
  });

  // ── EDGES: TRUST inputs ───────────────────────────────────────────────────
  edges.push({
    source: 'content_depth',
    target: 'source_authority',
    influence: clamp01(0.22 * content + 0.05),
    direction: content >= 0.50 ? 'positive' : 'negative',
    confidence: 0.83,
  });
  edges.push({
    source: 'schema',
    target: 'source_authority',
    influence: clamp01(0.15 * schema + 0.04),
    direction: schema >= 0.50 ? 'positive' : 'negative',
    confidence: 0.74,
  });

  // ── EDGES: RETRIEVAL + TRUST → OUTCOME ────────────────────────────────────
  for (const model of AI_MODELS) {
    const outId = `outcome_${model.toLowerCase().replace(/[^a-z]/g, '')}`;

    // Retrieval rank is the strongest predictor of citation
    edges.push({
      source: 'retrieval_rank',
      target: outId,
      influence: 0.42,
      direction: readability >= 0.50 ? 'positive' : 'negative',
      confidence: 0.90,
      model,
    });
    // Source authority is the second strongest
    edges.push({
      source: 'source_authority',
      target: outId,
      influence: 0.28,
      direction: security >= 0.50 ? 'positive' : 'negative',
      confidence: 0.82,
      model,
    });
    // Freshness signal contributes marginally
    edges.push({
      source: 'freshness',
      target: outId,
      influence: 0.18,
      direction: freshnessScore >= 0.50 ? 'positive' : 'negative',
      confidence: 0.68,
      model,
    });
  }

  return { nodes, edges };
}
