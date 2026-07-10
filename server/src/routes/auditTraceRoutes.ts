/**
 * Audit Trace & Observability Routes
 *
 * Endpoints for accessing:
 * - Audit execution traces (stage transitions, service calls, errors)
 * - Service degradation state
 * - System-wide metrics
 * - Ledger verification
 */

import { Router, Request, Response } from 'express';
import redis from '../config/redis.js';
import { protect } from '../middleware/auth.js';
import { getPool } from '../services/postgresql.js';
import type { AuditEvent } from '@aivis/shared-types/auditObservability';

const router = Router();

/**
 * GET /audits/:auditId/trace
 * Retrieve complete execution trace for an audit
 * Auth: Owner only
 */
/**
 * Helper: Verify user owns the audit
 */
async function verifyAuditOwnership(auditId: string, userId: string): Promise<boolean> {
  try {
    const pool = getPool();
    const result = await pool.query(
      'SELECT id FROM audits WHERE id = $1 AND user_id = $2 LIMIT 1',
      [auditId, userId]
    );
    return result.rows.length > 0;
  } catch (err) {
    console.error(`[auditTraceRoutes] ownership check error for ${auditId}:`, err);
    return false;
  }
}

router.get('/audits/:auditId/trace', protect, async (req: Request, res: Response) => {
  try {
    const auditId = String(req.params.auditId);
    const userId = (req as any).user?.id;

    if (!auditId || !userId) {
      return res.status(400).json({ error: 'Missing auditId or not authenticated' });
    }

    // Verify ownership
    const owns = await verifyAuditOwnership(auditId, userId);
    if (!owns) {
      return res.status(403).json({ error: 'Not authorized to access this audit' });
    }

    // Primary source: scan_events table (written by auditWorker appendForensicScanEvent)
    const pool = getPool();
    const dbResult = await pool.query<{ event_type: string; payload: unknown; created_at: string }>(
      `SELECT se.event_type, se.payload, se.created_at
         FROM scan_events se
         JOIN scan_runs sr ON sr.id = se.scan_id
        WHERE sr.audit_id = $1
        ORDER BY se.created_at ASC
        LIMIT 2000`,
      [auditId],
    );

    // Fallback: legacy Redis stream (kept for backwards compatibility)
    let redisEntries: Array<[string, string[]]> = [];
    try {
      const streamKey = `audit:${auditId}:trace`;
      redisEntries = await redis.xrange(streamKey, '-', '+');
    } catch { /* non-fatal */ }

    const events: AuditEvent[] = [];

    // Prefer DB rows
    for (const row of dbResult.rows) {
      try {
        const payload = (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) as Record<string, unknown>;
        events.push({
          eventType: row.event_type as AuditEvent['eventType'],
          timestamp: row.created_at,
          auditId,
          ...payload,
        } as AuditEvent);
      } catch (e) {
        console.error(`[auditTraceRoutes] failed to parse scan_event for ${auditId}:`, e);
      }
    }

    // Merge Redis entries when DB has nothing
    if (events.length === 0) {
      for (const [_id, fields] of redisEntries) {
        const eventIdx = fields.indexOf('event');
        if (eventIdx >= 0) {
          try {
            events.push(JSON.parse(fields[eventIdx + 1]) as AuditEvent);
          } catch (e) {
            console.error(`[auditTraceRoutes] failed to parse Redis trace event for ${auditId}:`, e);
          }
        }
      }
    }

    if (events.length === 0) {
      return res.json({ auditId, events: [], summary: null });
    }

    // Compute summary
    const stageEnds = events.filter(e => e.eventType === 'stage_end');
    const ledgerWrites = events.filter(e => e.eventType === 'ledger_write');
    const serviceCalls = events.filter(e => e.eventType === 'service_call');
    const errors = events.filter(e => e.eventType === 'error');

    const totalDuration = stageEnds.reduce((sum, e) => sum + (e.duration || 0), 0);
    const successfulStages = stageEnds.filter(e => e.status === 'ok').length;
    const failedStages = stageEnds.filter(e => e.status === 'failed').length;

    const summary = {
      auditId,
      totalEvents: events.length,
      stages: stageEnds.length,
      successfulStages,
      failedStages,
      totalDuration,
      ledgerWrites: ledgerWrites.length,
      serviceCallCount: serviceCalls.length,
      errors: errors.length,
      timeRange: {
        start: events[0]?.timestamp,
        end: events[events.length - 1]?.timestamp,
      },
    };

    res.json({ auditId, events, summary });
  } catch (e) {
    console.error('[auditTraceRoutes] GET /audit/:auditId/trace error:', e);
    res.status(500).json({ error: 'Failed to retrieve audit trace' });
  }
});

/**
 * GET /audits/:auditId/degradation
 * Retrieve service degradation state for an audit
 * Auth: Owner only
 */
router.get('/audits/:auditId/degradation', protect, async (req: Request, res: Response) => {
  try {
    const auditId = String(req.params.auditId);
    const userId = (req as any).user?.id;

    if (!auditId || !userId) {
      return res.status(400).json({ error: 'Missing auditId or not authenticated' });
    }

    // Verify ownership
    const owns = await verifyAuditOwnership(auditId, userId);
    if (!owns) {
      return res.status(403).json({ error: 'Not authorized to access this audit' });
    }

    // Get service statuses
    const serviceTrackerKey = `audit:${auditId}:services`;
    const serviceStatuses = await redis.hgetall(serviceTrackerKey);

    if (!serviceStatuses || Object.keys(serviceStatuses).length === 0) {
      return res.json({
        auditId,
        degradationState: null,
        message: 'Audit not found or not yet completed',
      });
    }

    // Parse statuses
    const services: Array<{
      service: string;
      status: 'available' | 'unavailable' | 'degraded';
      fallback?: string;
      reason?: string;
    }> = [];

    const highImpactServices = new Set([
      'openrouter_lm',
      'cloudflare_browser_run',
      'serp_api',
      'web_search_you',
      'playwright_scraper',
    ]);

    let highImpactUnavailable = 0;
    let fallbackCount = 0;

    for (const [service, statusStr] of Object.entries(serviceStatuses)) {
      const value = String(statusStr);

      if (value === 'available') {
        services.push({ service, status: 'available' });
      } else if (value.startsWith('degraded:')) {
        const fallback = value.replace('degraded:', '');
        services.push({ service, status: 'degraded', fallback });
        fallbackCount++;
      } else if (value.startsWith('unavailable:')) {
        const reason = value.replace('unavailable:', '');
        services.push({ service, status: 'unavailable', reason });
        if (highImpactServices.has(service)) {
          highImpactUnavailable++;
        }
      }
    }

    const degradationState = {
      auditId,
      overallLevel:
        highImpactUnavailable > 0 ? ('partial' as const) :
          fallbackCount > 0 ? ('graceful' as const) :
            ('none' as const),
      hasHighImpactDegradation: highImpactUnavailable > 0,
      isFallbackHeavy: fallbackCount > services.length / 2,
      services,
      qualityWarnings: [] as string[],
    };

    if (degradationState.hasHighImpactDegradation) {
      const unavailableServices = services
        .filter(s => s.status === 'unavailable' && highImpactServices.has(s.service))
        .map(s => s.service.replace(/_/g, ' '));
      degradationState.qualityWarnings.push(
        `⚠️ This audit is incomplete: ${unavailableServices.join(', ')} were unavailable`
      );
    }

    if (degradationState.isFallbackHeavy) {
      degradationState.qualityWarnings.push(
        '⚠️ This audit used multiple fallback data sources; results may be less precise'
      );
    }

    res.json(degradationState);
  } catch (e) {
    console.error('[auditTraceRoutes] GET /audit/:auditId/degradation error:', e);
    res.status(500).json({ error: 'Failed to retrieve degradation state' });
  }
});

/**
 * GET /health/services
 * System-wide service availability snapshot
 * Auth: Public (operational monitoring)
 */
router.get('/health/services', async (_req: Request, res: Response) => {
  try {
    const critical = new Set(['openrouter_lm', 'playwright_scraper', 'web_search_you']);

    const services: Array<{ service: string; available: boolean; critical: boolean }> = [
      { service: 'openrouter_lm', available: !!process.env.OPENROUTER_API_KEY || !!process.env.OPEN_ROUTER_API_KEY, critical: true },
      { service: 'cloudflare_browser_run', available: !!process.env.CF_API_TOKEN || !!process.env.CF_BROWSER_RUN_API_TOKEN, critical: true },
      { service: 'playwright_scraper', available: true, critical: true },
      { service: 'web_search_you', available: !!process.env.SEARCH_API_KEY, critical: true },
      { service: 'serp_api', available: !!process.env.SERP_API_KEY || !!process.env.SERPAPI_KEY, critical: false },
      { service: 'geekflare_metrics', available: !!process.env.GEEKFLARE_API_KEY || !!process.env.GF_API_KEY, critical: false },
      { service: 'knowledge_graph', available: true, critical: false },
      { service: 'exa_search', available: !!process.env.EXA_API_KEY, critical: false },
      { service: 'resend_email', available: !!process.env.RESEND_API_KEY, critical: false },
    ];

    const availableCount = services.filter(s => s.available).length;
    const criticalAvailable = services.filter(s => s.critical && s.available).length;

    res.json({
      timestamp: new Date().toISOString(),
      services,
      summary: {
        total: services.length,
        available: availableCount,
        critical_available: criticalAvailable,
        critical_total: services.filter(s => s.critical).length,
      },
    });
  } catch (e) {
    console.error('[auditTraceRoutes] GET /health/services error:', e);
    res.status(500).json({ error: 'Failed to check service health' });
  }
});

/**
 * GET /health/workers
 * Worker queue and processing status — reads live Redis queue depths.
 */
router.get('/health/workers', async (_req: Request, res: Response) => {
  try {
    const HIGH_Q = 'queue:audit:pending:high';
    const NORMAL_Q = 'queue:audit:pending:normal';
    const JOB_PATTERN = 'queue:audit:job:*';

    const [highPending, normalPending] = await Promise.all([
      redis.llen(HIGH_Q).catch(() => 0),
      redis.llen(NORMAL_Q).catch(() => 0),
    ]);
    const totalPending = Number(highPending) + Number(normalPending);

    // Count jobs by state by scanning the job key space (capped at 500 for speed)
    let processing = 0;
    let failed = 0;
    let cursor = '0';
    let scanned = 0;
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', JOB_PATTERN, 'COUNT', 100);
      cursor = nextCursor;
      scanned += keys.length;
      if (keys.length > 0) {
        const values = await redis.mget(...keys);
        for (const v of values) {
          if (!v) continue;
          try {
            const job = JSON.parse(v) as { state?: string };
            if (job.state === 'processing') processing++;
            else if (job.state === 'failed') failed++;
          } catch { /* skip corrupt entry */ }
        }
      }
    } while (cursor !== '0' && scanned < 500);

    res.json({
      timestamp: new Date().toISOString(),
      queue: {
        totalPending,
        totalProcessing: processing,
        totalFailed: failed,
        highPriority: Number(highPending),
        normalPriority: Number(normalPending),
      },
    });
  } catch (e) {
    console.error('[auditTraceRoutes] GET /health/workers error:', e);
    res.status(500).json({ error: 'Failed to check worker status' });
  }
});

/**
 * GET /metrics/system
 * System-wide metrics (audits, services, ledger)
 * Auth: Public (operational dashboards)
 */
router.get('/metrics/system', async (req: Request, res: Response) => {
  try {
    const period = (req.query.period as 'last_hour' | 'last_24h') || 'last_hour';
    const ttlSeconds = period === 'last_hour' ? 3600 : 86400;
    const cutoffTime = new Date(Date.now() - ttlSeconds * 1000).toISOString();

    // Count audits from recent traces
    const auditKeys = await redis.keys('audit:*:trace');
    let totalAudits = 0;
    let successfulAudits = 0;
    let failedAudits = 0;
    let totalDuration = 0;

    for (const key of auditKeys.slice(0, 100)) { // Sample to avoid overwhelming
      try {
        const entries = await redis.xrange(key, cutoffTime, '+');
        if (entries && entries.length > 0) {
          totalAudits++;
          let hasFailed = false;
          for (const [_id, fields] of entries) {
            const eventIdx = fields.indexOf('event');
            if (eventIdx >= 0) {
              const event = JSON.parse(fields[eventIdx + 1]) as any;
              if (event.eventType === 'stage_end') {
                totalDuration += event.duration || 0;
                if (event.status === 'failed') hasFailed = true;
              }
            }
          }
          if (hasFailed) failedAudits++;
          else successfulAudits++;
        }
      } catch (e) {
        console.error(`Failed to process audit trace ${key}:`, e);
      }
    }

    const avgDuration = totalAudits > 0 ? totalDuration / totalAudits : 0;
    const successRate = totalAudits > 0 ? Math.round((successfulAudits / totalAudits) * 100) : 0;

    // Aggregate service call metrics from same trace scan above
    let totalServiceCalls = 0;
    let totalServiceErrors = 0;
    for (const key of auditKeys.slice(0, 100)) {
      try {
        const entries = await redis.xrange(key, cutoffTime, '+');
        for (const [_id, fields] of entries || []) {
          const eventIdx = fields.indexOf('event');
          if (eventIdx >= 0) {
            const event = JSON.parse(fields[eventIdx + 1]) as any;
            if (event.eventType === 'service_call') {
              totalServiceCalls++;
              if (event.status === 'failed' || event.error) totalServiceErrors++;
            }
          }
        }
      } catch { /* skip */ }
    }
    const serviceErrorRate = totalServiceCalls > 0
      ? Math.round((totalServiceErrors / totalServiceCalls) * 100)
      : 0;

    // Ledger write count from database
    let ledgerTotalWrites = 0;
    let ledgerTotalRows = 0;
    try {
      const pool = getPool();
      const ledgerResult = await pool.query<{ total: string; recent: string }>(
        `SELECT COUNT(*) AS total,
                COUNT(*) FILTER (WHERE created_at >= NOW() - ($1 || ' seconds')::interval) AS recent
           FROM citation_ledger`,
        [String(ttlSeconds)],
      );
      ledgerTotalRows = Number(ledgerResult.rows[0]?.total ?? 0);
      ledgerTotalWrites = Number(ledgerResult.rows[0]?.recent ?? 0);
    } catch { /* non-fatal */ }

    res.json({
      timestamp: new Date().toISOString(),
      period,
      audits: {
        total: totalAudits,
        successful: successfulAudits,
        failed: failedAudits,
        avgDuration,
        successRate,
      },
      services: {
        totalCalls: totalServiceCalls,
        totalErrors: totalServiceErrors,
        errorRate: serviceErrorRate,
      },
      ledger: {
        totalWrites: ledgerTotalWrites,
        totalRows: ledgerTotalRows,
      },
    });
  } catch (e) {
    console.error('[auditTraceRoutes] GET /metrics/system error:', e);
    res.status(500).json({ error: 'Failed to compute system metrics' });
  }
});

export default router;
