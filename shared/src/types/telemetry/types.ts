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
    attempt_window_start?: string; // ISO timestamp rounded to window
    citation_domain?: string | null;
    citation_url?: string | null;
    attribution_type?: 'explicit' | 'paraphrase' | 'none';
    attribution_confidence?: number | null; // 0-1
    answer_confidence?: number | null; // 0-1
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
