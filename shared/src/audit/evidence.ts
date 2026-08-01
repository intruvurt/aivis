export type EvidenceKind = 'citation' | 'content' | 'schema' | 'meta';

export interface CitationEvidence {
    url: string;
    snippet?: string;
    source: string;
}

export interface Evidence {
    kind: EvidenceKind;
    score: number;
    details?: Record<string, any>;
}

export interface EntityEvidence extends Evidence {
    entityId: string;
    citations?: CitationEvidence[];
}

export type { Evidence as SharedEvidence, RawEvidence, ScoredEvidence, EvidenceContext, EvidenceType, EvidenceDomain, EvidencePolarity, EvidenceProvenance, CitationEvidence as SharedCitationEvidence, EvidenceExtraction, EntityEvidence as SharedEntityEvidence } from '../types/evidence.js';

// No runtime default export — this module only provides types.
