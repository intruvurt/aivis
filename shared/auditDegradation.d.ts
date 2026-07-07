/**
 * Audit Degradation Tracking
 *
 * Tracks which external services were unavailable during an audit,
 * how the pipeline degraded, and whether users should be aware.
 * Ensures transparency: audits always report their data quality.
 */
export type ServiceName = 'openrouter_lm' | 'openai_embedding' | 'cloudflare_browser_run' | 'geekflare_metrics' | 'serp_api' | 'exa_search' | 'knowledge_graph' | 'dataforseo_backlinks' | 'web_search_you' | 'web_search_bing' | 'resend_email' | 'playwright_scraper' | 'firecrawl_scraper' | 'anthropic_native';
export type DegradationLevel = 'full' | 'partial' | 'graceful' | 'none';
/**
 * Describes how a single service failed and what happened
 */
export interface ServiceDegradation {
    service: ServiceName;
    available: boolean;
    level: DegradationLevel;
    reason?: string;
    fallbackUsed?: ServiceName | 'deterministic' | 'template';
    impact: 'high' | 'medium' | 'low';
    userVisible: boolean;
}
/**
 * Complete degradation state for an audit
 */
export interface AuditDegradationState {
    auditId: string;
    timestamp: string;
    overallLevel: DegradationLevel;
    services: ServiceDegradation[];
    hasHighImpactDegradation: boolean;
    isFallbackHeavy: boolean;
    qualityWarnings: string[];
}
/**
 * Create a degradation state from service availability checks
 */
export declare function createDegradationState(auditId: string, serviceStatus: Partial<Record<ServiceName, boolean | string>>): AuditDegradationState;
/**
 * Check if an audit result should be flagged as incomplete
 */
export declare function shouldFlagAsIncomplete(state: AuditDegradationState): boolean;
/**
 * Generate a user-friendly warning message
 */
export declare function generateQualityWarning(state: AuditDegradationState): string;
//# sourceMappingURL=auditDegradation.d.ts.map