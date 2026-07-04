export type AuditSourceKey = 'cloudflare' | 'google_kg' | 'gsc' | 'serp' | 'geekflare';
export type AuditIssueSeverity = 'low' | 'medium' | 'high' | 'critical';
export interface AuditIssue {
    type: string;
    severity: AuditIssueSeverity;
    reason: string;
    fix: string;
}
export interface AuditModule {
    score: number;
    issues: AuditIssue[];
}
export interface FinalAuditSchema {
    score: number;
    modules: {
        citation_readiness: AuditModule;
        entity_authority: AuditModule;
        content_completeness: AuditModule;
        schema: AuditModule;
        technical_health: AuditModule;
    };
    top_fixes: string[];
    verdict: string;
    metadata: {
        timestamp: string;
        /** Neutral display labels, no vendor names exposed. Mapped from internal AuditSourceKey. */
        sources_used: string[];
        source_count: number;
        minimum_sources_required: number;
        requirement_met: boolean;
    };
    /** Active evidence layers with role descriptors, feeds citation truth identity in API responses. */
    evidence_layers_active: Array<{
        /** Neutral display label, vendor name is never exposed. */
        layer_id: string;
        role: string;
        description: string;
    }>;
    /** Canonical identity of the system that produced this record. */
    system_class: 'AI Citation Truth Engine';
    visibility_score?: number;
    analyzed_at?: string;
    url?: string;
    summary?: string;
    recommendations?: Array<{
        title?: string;
        description?: string;
        [key: string]: unknown;
    }>;
    [key: string]: unknown;
}
export type AuditOutputMode = 'core' | 'presentation' | 'dual';
export declare function normalizeFinalAuditSchema(raw: any, url?: string): FinalAuditSchema;
export declare function formatAuditForUser(core: FinalAuditSchema): string;
export declare function buildPresentationPayload(core: FinalAuditSchema): {
    instant_audit: string;
    monitoring: {
        wins: string[];
        losses: string[];
        opportunities: string[];
    };
    content_optimizer: {
        definition_block: string;
        tldr: string;
        step_list: string[];
        faq: string[];
        schema_markup: string;
    };
};
export declare function parseAuditOutputMode(rawMode: unknown): AuditOutputMode;
export declare function buildAuditApiResponse(core: FinalAuditSchema, mode: AuditOutputMode, cached: boolean): {
    output_mode: string;
    cached: boolean;
    score: number;
    modules: {
        citation_readiness: AuditModule;
        entity_authority: AuditModule;
        content_completeness: AuditModule;
        schema: AuditModule;
        technical_health: AuditModule;
    };
    top_fixes: string[];
    verdict: string;
    metadata: {
        timestamp: string;
        /** Neutral display labels, no vendor names exposed. Mapped from internal AuditSourceKey. */
        sources_used: string[];
        source_count: number;
        minimum_sources_required: number;
        requirement_met: boolean;
    };
    /** Active evidence layers with role descriptors, feeds citation truth identity in API responses. */
    evidence_layers_active: Array<{
        /** Neutral display label, vendor name is never exposed. */
        layer_id: string;
        role: string;
        description: string;
    }>;
    /** Canonical identity of the system that produced this record. */
    system_class: "AI Citation Truth Engine";
    visibility_score?: number;
    analyzed_at?: string;
    url?: string;
    summary?: string;
    recommendations?: Array<{
        title?: string;
        description?: string;
        [key: string]: unknown;
    }>;
    presentation?: undefined;
} | {
    output_mode: string;
    cached: boolean;
    presentation: {
        instant_audit: string;
        monitoring: {
            wins: string[];
            losses: string[];
            opportunities: string[];
        };
        content_optimizer: {
            definition_block: string;
            tldr: string;
            step_list: string[];
            faq: string[];
            schema_markup: string;
        };
    };
    metadata: {
        timestamp: string;
        /** Neutral display labels, no vendor names exposed. Mapped from internal AuditSourceKey. */
        sources_used: string[];
        source_count: number;
        minimum_sources_required: number;
        requirement_met: boolean;
    };
    score: number;
    url: string | undefined;
    analyzed_at: string | undefined;
} | {
    output_mode: string;
    cached: boolean;
    presentation: {
        instant_audit: string;
        monitoring: {
            wins: string[];
            losses: string[];
            opportunities: string[];
        };
        content_optimizer: {
            definition_block: string;
            tldr: string;
            step_list: string[];
            faq: string[];
            schema_markup: string;
        };
    };
    score: number;
    modules: {
        citation_readiness: AuditModule;
        entity_authority: AuditModule;
        content_completeness: AuditModule;
        schema: AuditModule;
        technical_health: AuditModule;
    };
    top_fixes: string[];
    verdict: string;
    metadata: {
        timestamp: string;
        /** Neutral display labels, no vendor names exposed. Mapped from internal AuditSourceKey. */
        sources_used: string[];
        source_count: number;
        minimum_sources_required: number;
        requirement_met: boolean;
    };
    /** Active evidence layers with role descriptors, feeds citation truth identity in API responses. */
    evidence_layers_active: Array<{
        /** Neutral display label, vendor name is never exposed. */
        layer_id: string;
        role: string;
        description: string;
    }>;
    /** Canonical identity of the system that produced this record. */
    system_class: "AI Citation Truth Engine";
    visibility_score?: number;
    analyzed_at?: string;
    url?: string;
    summary?: string;
    recommendations?: Array<{
        title?: string;
        description?: string;
        [key: string]: unknown;
    }>;
};
//# sourceMappingURL=auditFormatter.d.ts.map