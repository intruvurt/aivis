import type { CitationEvaluation } from '../../scoring/types.js';
import type { AnswerPresenceResult } from './evaluators/answerPresence.js';
import type { AssociationResult } from './evaluators/entityAssociation.js';
import type { MisconceptionSignal } from './evaluators/misconceptionDetector.js';

export interface AuditSnapshot {
    url: string;
    title?: string;
    html?: string;
    metadata?: Record<string, any>;
    // existing audit engine outputs (technical checks, schema flags, etc.)
    technical?: Record<string, any>;
}

export interface PromptVariables {
    [key: string]: any;
}

export interface PromptSpec {
    prompt: string; // rendered prompt text or query
    template: string; // template name, e.g. 'commercial-intent'
    promptVersion: string; // version of prompt template, e.g. 'v1' or 'v2'
    variables?: PromptVariables; // values used to render the template
    intent?: string;
}

export interface PromptCandidate {
    prompt: string;
    intent?: string;
    confidence?: number; // 0..1
}

export interface EntityNode {
    id: string;
    label: string;
    category?: string;
    sources?: string[];
}

export interface EntityGraph {
    root: EntityNode;
    nodes: EntityNode[];
    edges: Array<{ from: string; to: string; rel?: string }>;
}

export interface MisunderstandingSignal {
    problem: string;
    confidence: number; // 0..1
    fix?: string;
}

export interface AIPipelineResult {
    // reproducibility metadata
    pipelineVersion?: string;
    promptVersion?: string;
    modelRuns?: Array<{ provider: string; model: string; timestamp: string }>;

    // Prompts and generated prompt artifacts
    prompts: PromptSpec[];
    generatedPrompts?: PromptSpec[];

    entityGraph?: EntityGraph;

    // Evaluations grouped by type
    evaluations?: {
        citations: CitationEvaluation[];
        presence?: AnswerPresenceResult[];
        associations?: AssociationResult[];
        misconceptions?: MisconceptionSignal[];
    };

    // legacy top-level fields (backwards-compatible)
    citationEvaluations: CitationEvaluation[];
    answerPresence?: AnswerPresenceResult[];
    associationResults?: AssociationResult[];
    misconceptionSignals?: MisunderstandingSignal[];
    misunderstandings: MisunderstandingSignal[];
    // verified findings produced by the evidence validation and finding verifier
    findings?: Array<import('../../visibility/evidenceValidation/types.js').FindingRecord>;
}
