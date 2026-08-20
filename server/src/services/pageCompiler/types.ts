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
    | { status: 'derived'; data: T; evidenceIds: string[]; inputEvidenceIds: string[] }
    | { status: 'partial'; data: T; evidenceIds: string[]; limitations: string[] }
    | { status: 'unavailable'; data: null; reason: string; evidenceIds: [] }
    | { status: 'failed'; data: null; reason: string; evidenceIds: [] };

/**
 * Evidence status for individual entities and gaps.
 *
 * - verified:   References persisted source evidence (crawl, model-run, etc.)
 * - derived:    Deterministic transformation WITH non-empty input evidence IDs.
 *               Must NOT be used when inputEvidenceIds is empty.
 * - unavailable: Insufficient input or source evidence to decide.
 * - failed:     Collector/processor failed before evidence could be gathered.
 *
 * CRITICAL: An entity with evidenceIds=[] is NEVER "derived" — it is "unavailable".
 * The "derived" status REQUIRES non-empty inputEvidenceIds as proof of traceability.
 */
export type EvidenceStatus = 'verified' | 'derived' | 'unavailable' | 'failed';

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
    /** Evidence IDs produced by this entity detection (output evidence). */
    evidenceIds: string[];
    /** Input evidence IDs that fed into this derivation. Required for 'derived' status. */
    inputEvidenceIds: string[];
    /** Evidence status — determines how UI may present this entity. */
    evidenceStatus: EvidenceStatus;
    /** How this entity was derived. Never fabricated. */
    derivationMethod: 'deterministic_rule' | 'crawl_extraction' | 'manual';
}

export interface EntityGap {
    entityKey: string;
    /**
     * Structural status — what the page/site structure shows.
     * NOT a citation claim. Citation presence is separate.
     */
    status: 'represented' | 'underrepresented' | 'unavailable' | 'failed';
    opportunityScore: number;
    /**
     * Whether citation presence was actually tested via model/query/citation-run.
     * FALSE does NOT mean "uncited" — it means "not tested" or "no citation evidence".
     * This field is ONLY set from stored citation-run evidence, never from confidence scores.
     */
    citationPresence: boolean;
    missingPageTypes: string[];
    /** Output evidence IDs produced by this gap assessment. */
    evidenceIds: string[];
    /** Input evidence IDs that fed into this assessment. Required for 'derived' status. */
    inputEvidenceIds: string[];
    /** Evidence status — determines how UI may present this gap. */
    evidenceStatus: EvidenceStatus;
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
