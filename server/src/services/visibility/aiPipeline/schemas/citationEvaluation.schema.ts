import { z } from 'zod';

export const CitationEvaluationSchema = z.object({
    entityDetected: z.boolean(),
    mentionType: z.enum(['primary', 'secondary', 'incidental', 'negative', 'absent']),
    position: z.number().int().positive().optional(),
    attributionReasons: z.array(z.enum(['semantic_match', 'entity_authority', 'unique_data', 'fresh_content', 'third_party_validation', 'schema_signal', 'unclear', 'other'])),
    confidence: z.number().min(0).max(1),
    model: z.object({ provider: z.string(), model: z.string() }).optional(),
    promptVersion: z.string().optional(),
    timestamp: z.string().optional(),
    misconception: z.boolean().optional(),
    unsupportedClaim: z.boolean().optional(),
});

export type CitationEvaluationType = z.infer<typeof CitationEvaluationSchema>;

export function parseCitationEvaluation(obj: unknown): CitationEvaluationType {
    return CitationEvaluationSchema.parse(obj);
}

export default CitationEvaluationSchema;
