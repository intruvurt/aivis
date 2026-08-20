export type AnalyzeInputSource = 'domain' | 'url' | 'keyword';
export type AnalyzeMode = 'visibility' | 'content' | 'audit';
export type AnalyzeDepth = 'light' | 'deep' | 'recursive';

export type AnalyzeState =
    | 'SCAN_INIT'
    | 'ENTITY_MAPPING'
    | 'VISIBILITY_GAP_ANALYSIS'
    | 'PAGE_SPEC_GENERATION'
    | 'CONTENT_COMPILATION'
    | 'SCHEMA_BINDING'
    | 'GRAPH_LINKING'
    | 'READY'
    | 'PUBLISHED'
    | 'FAILED';

export type AnalyzeStageCommand =
    | 'scan'
    | 'entities'
    | 'gaps'
    | 'pagespec'
    | 'compile'
    | 'schema'
    | 'graph';

/**
 * Evidence-bound result wrapper.
 * Every entity, gap, or finding must carry provenance.
 * No UI may render a claim without an evidence reference.
 */
export type EvidenceBound<T> =
    | { status: 'verified'; data: T; evidenceIds: string[] }
    | { status: 'partial'; data: T; evidenceIds: string[]; limitations: string[] }
    | { status: 'unavailable'; data: null; reason: string; evidenceIds: [] };

export interface AnalyzeCompilerRequest {
    input: string;
    source?: AnalyzeInputSource;
    mode?: AnalyzeMode;
    depth?: AnalyzeDepth;
    idempotencyKey?: string;
    /** Usage reservation ID from incrementUsage middleware — worker commits/releases on terminal state. */
    usageReservationId?: string;
}

export interface EntityNode {
    entityKey: string;
    name: string;
    entityType: 'person' | 'product' | 'concept' | 'company' | 'tool';
    confidence: number;
    /** Evidence IDs that support this entity detection. Empty = unverified. */
    evidenceIds: string[];
    /** How this entity was derived. Never fabricated. */
    derivationMethod: 'deterministic_rule' | 'crawl_extraction' | 'manual';
}

export interface EntityGap {
    entityKey: string;
    status: 'represented' | 'underrepresented' | 'uncited' | 'unavailable';
    opportunityScore: number;
    citationPresence: boolean;
    missingPageTypes: string[];
    /** Evidence IDs supporting this gap assessment. Empty = unverified. */
    evidenceIds: string[];
    /** Why the gap assessment is unavailable, if applicable. */
    unavailableReason?: string;
}

export interface PageSpec {
    entityKey: string;
    intent: 'define' | 'compare' | 'explain' | 'prove' | 'demonstrate';
    title: string;
    slug: string;
    targetQueryCluster: string[];
    requiredSections: string[];
    schemaType: string;
    priority: number;
    internalLinks: string[];
}

export interface CompiledSection {
    heading: string;
    content: string;
    entities: string[];
}

export interface CompiledPage {
    pageSpecId: string;
    title: string;
    slug: string;
    sections: CompiledSection[];
    claims: string[];
    internalLinks: string[];
}
