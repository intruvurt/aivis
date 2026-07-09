import { z } from 'zod';
/** BRAG chain / probe result schemas (shared canonical) */
export declare const BRAGChainSchema: z.ZodObject<{
    based: z.ZodObject<{
        source: z.ZodRecord<z.ZodString, z.ZodAny>;
        fingerprint: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
    }, z.core.$strip>;
    retrieval: z.ZodObject<{
        query: z.ZodRecord<z.ZodString, z.ZodAny>;
        model_response_raw: z.ZodString;
        parsed: z.ZodRecord<z.ZodString, z.ZodAny>;
        telemetry_id: z.ZodString;
    }, z.core.$strip>;
    auditable: z.ZodObject<{
        timestamp: z.ZodString;
        provider: z.ZodString;
        prompt_version: z.ZodString;
        hash: z.ZodString;
    }, z.core.$strip>;
    grading: z.ZodObject<{
        presence_score: z.ZodNumber;
        confidence: z.ZodNumber;
        explanation: z.ZodString;
    }, z.core.$strip>;
    remediation: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
export declare const ProbeResponseSchema: z.ZodObject<{
    raw_content: z.ZodString;
    parsed: z.ZodRecord<z.ZodString, z.ZodAny>;
    usage: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
    finish_reason: z.ZodString;
    telemetry_id: z.ZodString;
}, z.core.$strip>;
export declare const ProbeResultSchema: z.ZodObject<{
    telemetry_id: z.ZodString;
    model: z.ZodString;
    provider: z.ZodUnion<[z.ZodLiteral<"perplexity">, z.ZodLiteral<"openrouter">]>;
    prompt_version: z.ZodString;
    input_hash: z.ZodNumber;
    response: z.ZodObject<{
        raw_content: z.ZodString;
        parsed: z.ZodRecord<z.ZodString, z.ZodAny>;
        usage: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
        finish_reason: z.ZodString;
        telemetry_id: z.ZodString;
    }, z.core.$strip>;
    timestamp: z.ZodDate;
    brag: z.ZodObject<{
        based: z.ZodObject<{
            source: z.ZodRecord<z.ZodString, z.ZodAny>;
            fingerprint: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
        }, z.core.$strip>;
        retrieval: z.ZodObject<{
            query: z.ZodRecord<z.ZodString, z.ZodAny>;
            model_response_raw: z.ZodString;
            parsed: z.ZodRecord<z.ZodString, z.ZodAny>;
            telemetry_id: z.ZodString;
        }, z.core.$strip>;
        auditable: z.ZodObject<{
            timestamp: z.ZodString;
            provider: z.ZodString;
            prompt_version: z.ZodString;
            hash: z.ZodString;
        }, z.core.$strip>;
        grading: z.ZodObject<{
            presence_score: z.ZodNumber;
            confidence: z.ZodNumber;
            explanation: z.ZodString;
        }, z.core.$strip>;
        remediation: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strip>;
    probe_type: z.ZodEnum<{
        presence: "presence";
        persistence: "persistence";
        combined: "combined";
    }>;
}, z.core.$strip>;
export type ProbeResult = z.infer<typeof ProbeResultSchema>;
export type ProbeResponse = z.infer<typeof ProbeResponseSchema>;
export type BRAGChain = z.infer<typeof BRAGChainSchema>;
export interface ProbePresenceInput {
    url: string;
    target_entities: string[];
    content_snippet?: string;
    timestamp?: string;
}
export interface ProbePersistenceInput {
    url: string;
    current: Record<string, unknown>;
    historical_brag?: Record<string, unknown>;
    timestamp?: string;
}
export interface ProbeQueueJob {
    id: string;
    type: 'presence' | 'persistence';
    input: ProbePresenceInput | ProbePersistenceInput;
    scanId?: string;
    auditId?: string;
    retries: number;
    maxRetries: number;
}
export interface TelemetryEvent {
    id: string;
    type: 'presence_probe' | 'persistence_probe' | 'graph_update' | 'remediation';
    entity_id?: string;
    url: string;
    telemetry_id: string;
    timestamp: Date;
    data: Record<string, unknown>;
    brag?: BRAGChain;
    score?: number;
}
export interface AttemptAttributionEvent {
    telemetry_id: string;
    scan_id?: string;
    probe_type: 'presence' | 'persistence' | 'combined';
    model?: string;
    provider?: string;
    attempt: boolean;
    attempt_window_start?: string;
    citation_domain?: string | null;
    citation_url?: string | null;
    attribution_type?: 'explicit' | 'paraphrase' | 'none';
    attribution_confidence?: number | null;
    answer_confidence?: number | null;
    evaluator_flags?: Record<string, unknown>;
    raw_response?: string | null;
    created_at?: string;
}
export interface EntityNode {
    id: string;
    name: string;
    type: string;
    canonical_url: string;
    embeddings?: number[];
    last_seen: Date;
    presence_score: number;
    persistence_score: number;
    mentions: number;
}
export interface GraphEdge {
    from: string;
    to: string;
    type: 'mentions' | 'co_occurs' | 'competes';
    weight: number;
}
//# sourceMappingURL=types.d.ts.map