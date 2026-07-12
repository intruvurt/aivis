/**
 * Evidence types for AI visibility analysis
 */

/** Provenance information for an evidence item — answers "why does AiVIS Cite Ledger believe this?" */
export interface EvidenceProvenance {
  extractor: 'crawler' | 'schema_parser' | 'llm' | 'embedding_model' | 'manual';
  model?: string;
  version?: string;
  timestamp: string;
}

/** Raw evidence produced by extraction layers (crawler, parsers, etc.). Scoring must happen downstream. */
export interface RawEvidence {
  id: string;
  audit_id: string;
  type: EvidenceType;
  source: string;
  content: string;
  metadata?: Record<string, unknown>;
  provenance: EvidenceProvenance;
  extracted_at: string;
}

/** Evidence enriched with scoring results. Extends RawEvidence — scoring is additive, not embedded. */
export interface ScoredEvidence extends RawEvidence {
  /** Confidence in the extracted value (0..1) from a scoring model */
  confidence?: number;
  /** Impact score used by aggregators to weight this evidence (0..100) */
  impact_score?: number;
  /** Coarse scoring category */
  category?: EvidenceType;
}

/**
 * Backwards-compatible alias. Keeps `relevance_score` optional so existing consumers compile.
 * Prefer `RawEvidence` / `ScoredEvidence` in new code.
 */
export interface Evidence extends RawEvidence {
  relevance_score?: number;
}

export type EvidenceType =
  | 'schema_markup'
  | 'meta_tags'
  | 'heading_structure'
  | 'faq_content'
  | 'structured_data'
  | 'citation'
  | 'entity';

export interface EvidenceExtraction {
  url: string;
  evidences: Evidence[];
  extraction_time_ms: number;
}

export interface CitationEvidence {
  text: string;
  source_url: string;
  context: string;
  confidence: number;
}

export interface EntityEvidence {
  name: string;
  type: string;
  mentions: number;
  contexts: string[];
}