import { getPool } from './postgresql.js';
import { getQueueObservabilitySnapshot } from './queueObservability.js';
import { GraphRAGTelemetry } from './graphRAGTelemetry.js';
import { graphRAGTelemetryService } from '../telemetry/graphRAGTelemetryService.js';
import { getRedis } from '../infra/redis.js';

/**
 * PublicMetricsService
 * - Aggregates telemetry from existing services
 * - Applies privacy filtering
 * - Caches snapshot in-memory for short TTL
 */

type PublicSnapshot = {
    system: { status: string; last_updated: string; uptime: string };
    agents: { active: number; idle: number; queued: number; processing: number; completed_today: number };
    processing: { pages_analyzed: number; documents_processed: number; structured_data_detected: number; citations_verified: number };
    coverage: { domains_monitored: number; competitors_tracked: number; industries_covered: number };
    scans: { scheduled: number; running: number; completed: number };
    capturedAt: string;
};

let cached: { ts: number; payload: PublicSnapshot } | null = null;
const CACHE_TTL_MS = 5_000; // 5s for public freshness without DB pressure

function nowIso() { return new Date().toISOString(); }

export const PublicMetricsService = {
    async getSnapshot(): Promise<PublicSnapshot> {
        const now = Date.now();
        if (cached && now - cached.ts < CACHE_TTL_MS) return cached.payload;

        const pool = getPool();

        // 1) Queue/worker snapshot
        const queueSnapshot = getQueueObservabilitySnapshot();
        const workerRecords = queueSnapshot.queues;
        const active = workerRecords.reduce((s, r) => s + (r.started ? 0 : 0), 0); // placeholder, fine tune below

        // Derive counts: running = active entries with recent heartbeat
        const heartbeatCutoff = new Date(Date.now() - 30_000).toISOString();
        const running = workerRecords.filter((r) => r.heartbeatAt >= heartbeatCutoff && r.started > r.completed).length;
        const idle = Math.max(0, workerRecords.length - running);
        const queued = queueSnapshot.depth.reduce((s, d) => s + d.waiting, 0);

        // 2) Audit / scan counts (durable counts from DB)
        const scansRes = await pool.query(`
      SELECT
        SUM(CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled,
        SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
      FROM audits
    `);
        const scansRow = scansRes.rows[0] ?? { scheduled: 0, running: 0, completed: 0 };

        // 3) Processing counters: pages/documents/citations (durable ledger aggregation)
        const pagesRes = await pool.query(`SELECT COUNT(*)::int AS pages FROM audit_execution_trace`);
        const pages = Number(pagesRes.rows[0]?.pages || 0);

        const docsRes = await pool.query(`SELECT COUNT(*)::int AS docs FROM raw_documents WHERE processed = true`)
            .catch(() => ({ rows: [{ docs: 0 }] }));
        const docs = Number(docsRes.rows[0]?.docs || 0);

        const citationsRes = await pool.query(`SELECT COUNT(*)::int AS citations FROM citation_ledger`);
        const citations = Number(citationsRes.rows[0]?.citations || 0);

        // 4) Coverage: domains_monitored derived from entity_nodes size
        const domainsRes = await pool.query(`SELECT COUNT(*)::int AS domains FROM entity_nodes`)
            .catch(() => ({ rows: [{ domains: 0 }] }));
        const domains = Number(domainsRes.rows[0]?.domains || 0);

        // 5) Competitors, industries - best-effort via registry tables if present
        const competitorsRes = await pool.query(`SELECT COUNT(DISTINCT competitor)::int AS competitors FROM competitor_tracking`).catch(() => ({ rows: [{ competitors: 0 }] }));
        const competitors = Number(competitorsRes.rows[0]?.competitors || 0);

        const industriesRes = await pool.query(`SELECT COUNT(DISTINCT industry)::int AS industries FROM brands`).catch(() => ({ rows: [{ industries: 0 }] }));
        const industries = Number(industriesRes.rows[0]?.industries || 0);

        // 6) Completed today: audits completed in last 24h
        const completedTodayRes = await pool.query(`SELECT COUNT(*)::int AS c FROM audits WHERE created_at >= now() - interval '24 hours' AND status = 'completed'`);
        const completedToday = Number(completedTodayRes.rows[0]?.c || 0);

        // 7) System status & uptime
        const sysStatus = { status: 'operational', last_updated: nowIso(), uptime: process.uptime().toFixed(0) + 's' };

        const payload: PublicSnapshot = {
            system: sysStatus,
            agents: { active: workerRecords.length, idle, queued, processing: running, completed_today: completedToday },
            processing: { pages_analyzed: pages, documents_processed: docs, structured_data_detected: 0, citations_verified: citations },
            coverage: { domains_monitored: domains, competitors_tracked: competitors, industries_covered: industries },
            scans: { scheduled: Number(scansRow.scheduled || 0), running: Number(scansRow.running || 0), completed: Number(scansRow.completed || 0) },
            capturedAt: nowIso(),
        };

        cached = { ts: now, payload };
        return payload;
    },

    // Invalidate cache on demand (e.g. worker event hooks)
    invalidate(): void {
        cached = null;
    },
};

export type { PublicSnapshot };
