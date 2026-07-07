/**
 * BRAG Contract — canonical types for the BRAG validation gate output.
 *
 * This file mirrors the prior server-local contract and is the canonical
 * shared copy so all consumers import the same definitions.
 */
export interface BragValidatedFinding {
    id: string;
    query: string;
    intent: 'direct' | 'comparative' | 'category' | 'longtail';
    mentioned: boolean;
    citationCoverage: number;
    authorityScore: number;
    evidenceUrl?: string;
    evidenceSnippet?: string;
    /** Branded literal — only findings with approved: true reach this contract */
    readonly approved: true;
}
export interface BragContext {
    entity: {
        name: string;
        domain: string;
        category?: string;
    };
    findings: BragValidatedFinding[];
    gaps: Array<{
        type: 'entityclarity' | 'citation' | 'authority' | 'content';
        query: string;
        description: string;
        action: string;
    }>;
    scores: {
        entityClarity: number;
        citationCoverage: number;
        authorityAlignment: number;
        answerPresence: number;
    };
    provenance: {
        source: 'BRAG';
        runId: string;
        generatedAt: string;
    };
}
export interface AutofixInput {
    readonly source: 'BRAG';
    readonly entity: Readonly<BragContext['entity']>;
    readonly validatedFindings: ReadonlyArray<Readonly<BragValidatedFinding>>;
    readonly validatedGaps: ReadonlyArray<Readonly<BragContext['gaps'][number]>>;
    readonly scores: Readonly<BragContext['scores']>;
    readonly constraints: Readonly<{
        useOnlyValidatedFindings: true;
        rejectUnapprovedEvidence: true;
        noNewQueries: true;
    }>;
}
declare const _default: {};
export default _default;
//# sourceMappingURL=bragContract.d.ts.map