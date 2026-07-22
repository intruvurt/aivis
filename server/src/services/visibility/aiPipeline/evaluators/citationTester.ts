import type { CitationEvaluation } from '../../visibility/scoring/types.js';
import { interpretAnswerAsCitation } from '../citationInterpreter.js';
import { parseCitationEvaluation } from '../schemas/citationEvaluation.schema.js';

export interface CitationTestInput {
    query: string;
    answer: string;
    entityLabel: string;
}

/**
 * Test whether the given answer includes the entity and return a validated CitationEvaluation.
 * This layer is provider-agnostic and does not call model providers.
 */
export function testCitation(input: CitationTestInput): CitationEvaluation {
    const modelSnippet = { text: input.answer, mentions: [{ entity: input.entityLabel, position: input.answer.indexOf(input.entityLabel) >= 0 ? 1 : undefined }] } as any;
    const raw = interpretAnswerAsCitation(modelSnippet, input.entityLabel);
    // Validate via Zod to ensure structure
    const parsed = parseCitationEvaluation(raw as any);
    return parsed as CitationEvaluation;
}

export default { testCitation };
