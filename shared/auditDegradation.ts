/**
 * Audit Degradation Tracking
 *
 * Tracks which external services were unavailable during an audit,
 * how the pipeline degraded, and whether users should be aware.
 * Ensures transparency: audits always report their data quality.
 */

export type ServiceName =
  | 'openrouter_lm'
  | 'openai_embedding'
  | 'cloudflare_browser_run'
  | 'geekflare_metrics'
  | 'serp_api'
  | 'exa_search'
  | 'knowledge_graph'
  | 'dataforseo_backlinks'
  | 'web_search_you'
  | 'web_search_bing'
  | 'resend_email'
  | 'playwright_scraper'
  | 'firecrawl_scraper'
  | 'anthropic_native';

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
  userVisible: boolean; // Should the UI warn the user?
}

/**
 * Complete degradation state for an audit
 */
export interface AuditDegradationState {
  auditId: string;
  timestamp: string;
  overallLevel: DegradationLevel;
  services: ServiceDegradation[];

  // Quick lookup fields
  hasHighImpactDegradation: boolean;
  isFallbackHeavy: boolean; // >50% of services are fallback
  qualityWarnings: string[];
}

/**
 * Service impact matrix: how critical is each service to audit quality?
 */
const SERVICE_IMPACT: Record<ServiceName, 'high' | 'medium' | 'low'> = {
  openrouter_lm: 'high', // AI scoring, remediation content generation
  openai_embedding: 'medium', // Semantic similarity, only if analyzing multiple URLs
  cloudflare_browser_run: 'high', // JavaScript-heavy sites need this
  geekflare_metrics: 'medium', // Supplementary metrics, not core
  serp_api: 'high', // Search visibility is core to audit
  exa_search: 'low', // Optional web search enrichment
  knowledge_graph: 'low', // Entity context, not core
  dataforseo_backlinks: 'medium', // Authority signals
  web_search_you: 'high', // Presence detection
  web_search_bing: 'medium', // Fallback for You.com
  resend_email: 'low', // Notifications only
  playwright_scraper: 'high', // Site scraping is fundamental
  firecrawl_scraper: 'medium', // Scraper fallback
  anthropic_native: 'low', // Optional high-tier feature
};

/**
 * Create a degradation state from service availability checks
 */
export function createDegradationState(
  auditId: string,
  serviceStatus: Partial<Record<ServiceName, boolean | string>>,
): AuditDegradationState {
  const services: ServiceDegradation[] = [];
  let degradationCount = 0;
  let fallbackCount = 0;
  const qualityWarnings: string[] = [];

  for (const [serviceName, status] of Object.entries(serviceStatus)) {
    const svc = serviceName as ServiceName;
    const impact = SERVICE_IMPACT[svc] || 'low';
    const available = status === true || status === 'available';
    const reason = typeof status === 'string' && status !== 'true' ? status : undefined;

    if (!available) {
      degradationCount++;
      if (reason?.includes('fallback')) fallbackCount++;

      services.push({
        service: svc,
        available: false,
        level: impact === 'high' ? 'partial' : 'graceful',
        reason,
        fallbackUsed: determineFallback(svc),
        impact,
        userVisible: impact === 'high',
      });

      if (impact === 'high') {
        qualityWarnings.push(`${svc} unavailable: audit may be incomplete`);
      }
    } else {
      services.push({
        service: svc,
        available: true,
        level: 'none',
        impact,
        userVisible: false,
      });
    }
  }

  const overallLevel = degradationCount === 0 ? 'none' :
                       degradationCount > 5 ? 'partial' :
                       'graceful';

  const isFallbackHeavy = fallbackCount > degradationCount / 2;

  if (isFallbackHeavy) {
    qualityWarnings.push('Multiple service fallbacks active: audit may use degraded data sources');
  }

  return {
    auditId,
    timestamp: new Date().toISOString(),
    overallLevel,
    services,
    hasHighImpactDegradation: services.some(s => !s.available && s.impact === 'high'),
    isFallbackHeavy,
    qualityWarnings,
  };
}

/**
 * Determine which fallback is used for a service
 */
function determineFallback(service: ServiceName): ServiceName | 'deterministic' | 'template' | undefined {
  const fallbacks: Partial<Record<ServiceName, ServiceName | 'deterministic' | 'template'>> = {
    openrouter_lm: 'template', // Falls back to template FAQ generation
    openai_embedding: 'deterministic', // SHA-256 hash-based embedding
    serp_api: 'web_search_bing', // Falls back to Bing scrape
    web_search_you: 'web_search_bing',
    dataforseo_backlinks: 'geekflare_metrics', // Falls back to Geekflare search
    cloudflare_browser_run: 'playwright_scraper',
    firecrawl_scraper: 'playwright_scraper',
  };
  return fallbacks[service];
}

/**
 * Check if an audit result should be flagged as incomplete
 */
export function shouldFlagAsIncomplete(state: AuditDegradationState): boolean {
  return state.hasHighImpactDegradation && state.qualityWarnings.length > 0;
}

/**
 * Generate a user-friendly warning message
 */
export function generateQualityWarning(state: AuditDegradationState): string {
  if (state.overallLevel === 'none') {
    return 'Full audit with all data sources available';
  }

  if (state.hasHighImpactDegradation) {
    const missing = state.services
      .filter(s => !s.available && s.impact === 'high')
      .map(s => s.service.replace(/_/g, ' '))
      .join(', ');
    return `⚠️ This audit is incomplete: ${missing} were unavailable`;
  }

  if (state.isFallbackHeavy) {
    return '⚠️ This audit used multiple fallback data sources; results may be less precise';
  }

  return 'Audit completed with minor service limitations';
}
