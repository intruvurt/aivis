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

// No runtime default export — this module only provides types.
