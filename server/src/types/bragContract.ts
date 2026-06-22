/**
 * BRAG Contract — canonical types for the BRAG validation gate output.
 *
 * BragValidatedFinding  : a single BRAG-approved citation finding (approved: true is a branded literal)
 * BragContext           : the complete, validated gate output passed between pipeline stages
 * AutofixInput          : the frozen, read-only bundle that Autofix/Scorefix receives — ONLY approved findings
 *
 * Never import raw BragGateInput or BragValidationResult here; this contract is
 * consumed downstream of the gate, where only approved evidence may flow.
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

/**
 * Frozen, read-only bundle that Scorefix/Autofix receives.
 * Built exclusively from BRAG-approved findings via buildAutofixContext().
 * Object.freeze() enforces immutability at runtime.
 */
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
