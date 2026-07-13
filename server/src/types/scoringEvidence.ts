export type ScoringDomain =
    | "schema"
    | "answer_presence"
    | "security"
    | "authority"
    | "exposure"
    | "other";

export interface ScoringSource {
    url?: string;
    selector?: string;
    extractor?: string;
}

export interface ScoringEvidence {
    // stable id for this evidence item (uuid or deterministic hash)
    id: string;

    // domain that produced this evidence
    domain: ScoringDomain;

    // short signal identifier (e.g. "has_jsonld_org", "citation_share")
    signal: string;

    // typed value for the signal; optional when signal is qualitative
    value?: number | string | boolean | null;

    // 0..1 confidence that this evidence is correct
    confidence: number;

    // optional provenance information
    source?: ScoringSource;

    // free-form metadata for translators and adapters
    metadata?: Record<string, unknown>;
}

export default ScoringEvidence;
