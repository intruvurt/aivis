/**
 * Service Availability Tracking (Audit-scoped)
 *
 * Each audit tracks which external services were available/degraded.
 * Workers update this Redis hash as they execute.
 * Final audit response includes complete degradation state for transparency.
 */

import { ServiceName, ServiceDegradation } from './auditDegradation.js';
import type { RedisClient } from './types/redis.js';
// Re-export the unified RedisClient type so consumers that import it from
// this module (e.g. `shared/types/index.ts` aliases it as CacheRedisClient)
// keep resolving. This is a type-only re-export and does not conflict with
// `auditObservability.ts` because both point at the same canonical source.
export type { RedisClient } from './types/redis.js';

export class ServiceAvailabilityTracker {
  private redis: RedisClient;
  private auditId: string;
  private hashKey: string;

  constructor(redis: RedisClient, auditId: string) {
    this.redis = redis;
    this.auditId = auditId;
    this.hashKey = `audit:${auditId}:services`;
  }

  /**
   * Record that a service was available
   */
  async recordAvailable(service: ServiceName): Promise<void> {
    await this.redis.hset(this.hashKey, service, 'available');
  }

  /**
   * Record that a service was unavailable and why
   */
  async recordUnavailable(service: ServiceName, reason?: string): Promise<void> {
    const value = reason ? `unavailable:${reason}` : 'unavailable';
    await this.redis.hset(this.hashKey, service, value);
  }

  /**
   * Record that a service was used but degraded (e.g., fallback or timeout)
   */
  async recordDegraded(service: ServiceName, fallback: string): Promise<void> {
    await this.redis.hset(this.hashKey, service, `degraded:${fallback}`);
  }

  /**
   * Get all recorded service statuses for this audit
   */
  async getAll(): Promise<Record<ServiceName, string>> {
    const data = await this.redis.hgetall(this.hashKey);
    return data as Record<ServiceName, string>;
  }

  /**
   * Clean up this audit's service tracking
   */
  async cleanup(): Promise<void> {
    await this.redis.del(this.hashKey);
  }

  /**
   * Set expiry so old records are cleaned up automatically
   */
  async setExpiry(ttlSeconds: number = 86400): Promise<void> {
    await this.redis.expire(this.hashKey, ttlSeconds);
  }
}

/**
 * Startup check: verify that critical services have API keys configured
 */
export function checkCriticalServiceConfiguration(): {
  ok: boolean;
  available: string[];
  missing: string[];
} {
  const critical: Array<[ServiceName, string]> = [
    ['openrouter_lm', 'OPENROUTER_API_KEY || OPEN_ROUTER_API_KEY'],
    ['playwright_scraper', 'Built-in, no key needed'],
    ['web_search_you', 'SEARCH_API_KEY'],
  ];

  const available: string[] = [];
  const missing: string[] = [];

  for (const [service, envKey] of critical) {
    const hasKey = checkEnvKey(envKey);
    if (hasKey) {
      available.push(service);
    } else {
      missing.push(`${service} (${envKey})`);
    }
  }

  return {
    ok: missing.length === 0,
    available,
    missing,
  };
}

/**
 * Check if an environment key is set (handles aliases like "KEY || ALIAS")
 */
function checkEnvKey(keySpec: string): boolean {
  if (keySpec.includes('Built-in')) return true;
  if (keySpec.includes('||')) {
    return keySpec.split('||').some(k => {
      const trimmed = k.trim();
      return process.env[trimmed]?.trim();
    });
  }
  return !!process.env[keySpec]?.trim();
}

/**
 * Runtime health summary for /api/health endpoints
 */
export function getServiceHealthSummary(): {
  timestamp: string;
  services: Array<{ service: ServiceName; available: boolean; critical: boolean }>;
  summary: { total: number; available: number; critical_available: number; critical_total: number };
} {
  const serviceHealth: Array<[ServiceName, boolean]> = [
    ['openrouter_lm', !!process.env.OPENROUTER_API_KEY || !!process.env.OPEN_ROUTER_API_KEY],
    ['cloudflare_browser_run', !!process.env.CF_API_TOKEN || !!process.env.CF_ACCOUNT_ID],
    ['geekflare_metrics', !!process.env.GEEKFLARE_API_KEY || !!process.env.GF_API_KEY],
    ['serp_api', !!process.env.SERP_API_KEY || !!process.env.SERPAPI_KEY],
    ['playwright_scraper', true], // always available
    ['web_search_you', !!process.env.SEARCH_API_KEY],
    ['knowledge_graph', true], // optional key
    ['dataforseo_backlinks', !!process.env.DATAFORSEO_LOGIN && !!process.env.DATAFORSEO_PASSWORD],
    ['exa_search', !!process.env.EXA_API_KEY],
    ['resend_email', !!process.env.RESEND_API_KEY],
  ];

  const critical: Set<ServiceName> = new Set([
    'openrouter_lm',
    'playwright_scraper',
    'web_search_you',
    'cloudflare_browser_run',
  ]);

  const services = serviceHealth.map(([service, available]) => ({
    service,
    available,
    critical: critical.has(service),
  }));

  const available = services.filter(s => s.available).length;
  const criticalAvailable = services.filter(s => s.critical && s.available).length;
  const criticalTotal = services.filter(s => s.critical).length;

  return {
    timestamp: new Date().toISOString(),
    services,
    summary: {
      total: services.length,
      available,
      critical_available: criticalAvailable,
      critical_total: criticalTotal,
    },
  };
}
