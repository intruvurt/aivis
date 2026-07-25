import { z } from 'zod';
/** BRAG chain / probe result schemas (shared canonical) */
export const BRAGChainSchema = z.object({
    based: z.object({
        source: z.record(z.string(), z.any()),
        fingerprint: z.number().or(z.string()),
    }),
    retrieval: z.object({
        query: z.record(z.string(), z.any()),
        model_response_raw: z.string(),
        parsed: z.record(z.string(), z.any()),
        telemetry_id: z.string(),
    }),
    auditable: z.object({
        timestamp: z.string(),
        provider: z.string(),
        prompt_version: z.string(),
        hash: z.string(),
    }),
    grading: z.object({
        presence_score: z.number().min(0).max(1),
        confidence: z.number().min(0).max(1),
        explanation: z.string(),
    }),
    remediation: z.array(z.string()).optional(),
});
export const ProbeResponseSchema = z.object({
    raw_content: z.string(),
    parsed: z.record(z.string(), z.any()),
    usage: z.record(z.string(), z.any()).optional(),
    finish_reason: z.string(),
    telemetry_id: z.string(),
});
export const ProbeResultSchema = z.object({
    telemetry_id: z.string(),
    model: z.string(),
    provider: z.literal('perplexity').or(z.literal('openrouter')),
    prompt_version: z.string(),
    input_hash: z.number(),
    response: ProbeResponseSchema,
    timestamp: z.date(),
    brag: BRAGChainSchema,
    probe_type: z.enum(['presence', 'persistence', 'combined']),
});
//# sourceMappingURL=types.js.map