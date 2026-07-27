import { z } from 'zod';
/** BRAG chain / probe result schemas (shared canonical) */
export declare const BRAGChainSchema: z.ZodObject<{
    based: z.ZodObject<{
        source: z.ZodRecord<z.ZodString, z.ZodAny>;
        fingerprint: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
    }, "strip", z.ZodTypeAny, {
        fingerprint: string | number;
        source: Record<string, any>;
    }, {
        fingerprint: string | number;
        source: Record<string, any>;
    }>;
    retrieval: z.ZodObject<{
        query: z.ZodRecord<z.ZodString, z.ZodAny>;
        model_response_raw: z.ZodString;
        parsed: z.ZodRecord<z.ZodString, z.ZodAny>;
        telemetry_id: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        query: Record<string, any>;
        model_response_raw: string;
        parsed: Record<string, any>;
        telemetry_id: string;
    }, {
        query: Record<string, any>;
        model_response_raw: string;
        parsed: Record<string, any>;
        telemetry_id: string;
    }>;
    auditable: z.ZodObject<{
        timestamp: z.ZodString;
        provider: z.ZodString;
        prompt_version: z.ZodString;
        hash: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        provider: string;
        timestamp: string;
        hash: string;
        prompt_version: string;
    }, {
        provider: string;
        timestamp: string;
        hash: string;
        prompt_version: string;
    }>;
    grading: z.ZodObject<{
        presence_score: z.ZodNumber;
        confidence: z.ZodNumber;
        explanation: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        presence_score: number;
        confidence: number;
        explanation: string;
    }, {
        presence_score: number;
        confidence: number;
        explanation: string;
    }>;
    remediation: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
}, "strip", z.ZodTypeAny, {
    based: {
        fingerprint: string | number;
        source: Record<string, any>;
    };
    retrieval: {
        query: Record<string, any>;
        model_response_raw: string;
        parsed: Record<string, any>;
        telemetry_id: string;
    };
    auditable: {
        provider: string;
        timestamp: string;
        hash: string;
        prompt_version: string;
    };
    grading: {
        presence_score: number;
        confidence: number;
        explanation: string;
    };
    remediation?: string[] | undefined;
}, {
    based: {
        fingerprint: string | number;
        source: Record<string, any>;
    };
    retrieval: {
        query: Record<string, any>;
        model_response_raw: string;
        parsed: Record<string, any>;
        telemetry_id: string;
    };
    auditable: {
        provider: string;
        timestamp: string;
        hash: string;
        prompt_version: string;
    };
    grading: {
        presence_score: number;
        confidence: number;
        explanation: string;
    };
    remediation?: string[] | undefined;
}>;
export declare const ProbeResponseSchema: z.ZodObject<{
    raw_content: z.ZodString;
    parsed: z.ZodRecord<z.ZodString, z.ZodAny>;
    usage: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
    finish_reason: z.ZodString;
    telemetry_id: z.ZodString;
}, "strip", z.ZodTypeAny, {
    parsed: Record<string, any>;
    telemetry_id: string;
    raw_content: string;
    finish_reason: string;
    usage?: Record<string, any> | undefined;
}, {
    parsed: Record<string, any>;
    telemetry_id: string;
    raw_content: string;
    finish_reason: string;
    usage?: Record<string, any> | undefined;
}>;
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
    }, "strip", z.ZodTypeAny, {
        parsed: Record<string, any>;
        telemetry_id: string;
        raw_content: string;
        finish_reason: string;
        usage?: Record<string, any> | undefined;
    }, {
        parsed: Record<string, any>;
        telemetry_id: string;
        raw_content: string;
        finish_reason: string;
        usage?: Record<string, any> | undefined;
    }>;
    timestamp: z.ZodDate;
    brag: z.ZodObject<{
        based: z.ZodObject<{
            source: z.ZodRecord<z.ZodString, z.ZodAny>;
            fingerprint: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
        }, "strip", z.ZodTypeAny, {
            fingerprint: string | number;
            source: Record<string, any>;
        }, {
            fingerprint: string | number;
            source: Record<string, any>;
        }>;
        retrieval: z.ZodObject<{
            query: z.ZodRecord<z.ZodString, z.ZodAny>;
            model_response_raw: z.ZodString;
            parsed: z.ZodRecord<z.ZodString, z.ZodAny>;
            telemetry_id: z.ZodString;
        }, "strip", z.ZodTypeAny, {
            query: Record<string, any>;
            model_response_raw: string;
            parsed: Record<string, any>;
            telemetry_id: string;
        }, {
            query: Record<string, any>;
            model_response_raw: string;
            parsed: Record<string, any>;
            telemetry_id: string;
        }>;
        auditable: z.ZodObject<{
            timestamp: z.ZodString;
            provider: z.ZodString;
            prompt_version: z.ZodString;
            hash: z.ZodString;
        }, "strip", z.ZodTypeAny, {
            provider: string;
            timestamp: string;
            hash: string;
            prompt_version: string;
        }, {
            provider: string;
            timestamp: string;
            hash: string;
            prompt_version: string;
        }>;
        grading: z.ZodObject<{
            presence_score: z.ZodNumber;
            confidence: z.ZodNumber;
            explanation: z.ZodString;
        }, "strip", z.ZodTypeAny, {
            presence_score: number;
            confidence: number;
            explanation: string;
        }, {
            presence_score: number;
            confidence: number;
            explanation: string;
        }>;
        remediation: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        based: {
            fingerprint: string | number;
            source: Record<string, any>;
        };
        retrieval: {
            query: Record<string, any>;
            model_response_raw: string;
            parsed: Record<string, any>;
            telemetry_id: string;
        };
        auditable: {
            provider: string;
            timestamp: string;
            hash: string;
            prompt_version: string;
        };
        grading: {
            presence_score: number;
            confidence: number;
            explanation: string;
        };
        remediation?: string[] | undefined;
    }, {
        based: {
            fingerprint: string | number;
            source: Record<string, any>;
        };
        retrieval: {
            query: Record<string, any>;
            model_response_raw: string;
            parsed: Record<string, any>;
            telemetry_id: string;
        };
        auditable: {
            provider: string;
            timestamp: string;
            hash: string;
            prompt_version: string;
        };
        grading: {
            presence_score: number;
            confidence: number;
            explanation: string;
        };
        remediation?: string[] | undefined;
    }>;
    probe_type: z.ZodEnum<["presence", "persistence", "combined"]>;
}, "strip", z.ZodTypeAny, {
    provider: "perplexity" | "openrouter";
    timestamp: Date;
    telemetry_id: string;
    prompt_version: string;
    model: string;
    input_hash: number;
    response: {
        parsed: Record<string, any>;
        telemetry_id: string;
        raw_content: string;
        finish_reason: string;
        usage?: Record<string, any> | undefined;
    };
    brag: {
        based: {
            fingerprint: string | number;
            source: Record<string, any>;
        };
        retrieval: {
            query: Record<string, any>;
            model_response_raw: string;
            parsed: Record<string, any>;
            telemetry_id: string;
        };
        auditable: {
            provider: string;
            timestamp: string;
            hash: string;
            prompt_version: string;
        };
        grading: {
            presence_score: number;
            confidence: number;
            explanation: string;
        };
        remediation?: string[] | undefined;
    };
    probe_type: "presence" | "persistence" | "combined";
}, {
    provider: "perplexity" | "openrouter";
    timestamp: Date;
    telemetry_id: string;
    prompt_version: string;
    model: string;
    input_hash: number;
    response: {
        parsed: Record<string, any>;
        telemetry_id: string;
        raw_content: string;
        finish_reason: string;
        usage?: Record<string, any> | undefined;
    };
    brag: {
        based: {
            fingerprint: string | number;
            source: Record<string, any>;
        };
        retrieval: {
            query: Record<string, any>;
            model_response_raw: string;
            parsed: Record<string, any>;
            telemetry_id: string;
        };
        auditable: {
            provider: string;
            timestamp: string;
            hash: string;
            prompt_version: string;
        };
        grading: {
            presence_score: number;
            confidence: number;
            explanation: string;
        };
        remediation?: string[] | undefined;
    };
    probe_type: "presence" | "persistence" | "combined";
}>;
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
