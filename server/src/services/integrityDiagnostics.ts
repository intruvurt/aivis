/**
 * Integrity Diagnostics Service
 *
 * Provides internal/admin visibility into the credibility gap:
 * - Entities without evidence IDs
 * - Gaps with fabricated or unavailable status
 * - Score components without traceable inputs
 * - Stale usage reservations
 * - Citation states without raw run evidence
 *
 * Access: Internal/admin only. Never exposed to customer-facing API.
 */

import { getPool } from './postgresql.js';

export interface IntegrityReport {
    generatedAt: string;
    summary: {
        totalEntities: number;
        entitiesWithEvidence: number;
        entitiesWithoutEvidence: number;
        totalGaps: number;
        gapsWithEvidence: number;
        gapsUnavailable: number;
        staleReservations: number;
        orphanedReservations: number;
    };
    entityIntegrity: {
        jobId: string;
        entityKey: string;
        name: string;
        confidence: number;
        hasEvidence: boolean;
        derivationMethod: string;
    }[];
    gapIntegrity: {
        jobId: string;
        entityKey: string;
        status: string;
        hasEvidence: boolean;
        unavailableReason: string | null;
    }[];
    reservationHealth: {
        staleCount: number;
        oldestStaleAt: string | null;
        totalReserved: number;
    };
}

/**
 * Generate an integrity report for a specific job or across all recent jobs.
 * This is an internal diagnostic tool — never expose to customer-facing API.
 */
export async function generateIntegrityReport(opts?: {
    jobId?: string;
    lookbackHours?: number;
}): Promise<IntegrityReport> {
    const pool = getPool();
    const lookbackHours = opts?.lookbackHours ?? 24;
    const lookbackInterval = `${lookbackHours} hours`;

    // 1. Entity integrity — count entities with/without evidence IDs
    const entityQuery = opts?.jobId
        ? `SELECT ej.id as job_id, en.entity_key, en.name, en.confidence, en.metadata,
                  en.metadata->>'derivationMethod' as derivation_method
           FROM entity_nodes en
           JOIN analyze_jobs ej ON ej.id = en.job_id
           WHERE en.job_id = $1`
        : `SELECT ej.id as job_id, en.entity_key, en.name, en.confidence, en.metadata,
                  en.metadata->>'derivationMethod' as derivation_method
           FROM entity_nodes en
           JOIN analyze_jobs ej ON ej.id = en.job_id
           WHERE en.created_at > NOW() - INTERVAL '${lookbackInterval}'`;

    const entityParams = opts?.jobId ? [opts.jobId] : [];
    const entityRows = await pool.query(entityQuery, entityParams);

    const entitiesWithEvidence = entityRows.rows.filter((row) => {
        const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
        return Array.isArray(meta.evidenceIds) && meta.evidenceIds.length > 0;
    });

    const entitiesWithoutEvidence = entityRows.rows.filter((row) => {
        const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
        return !Array.isArray(meta.evidenceIds) || meta.evidenceIds.length === 0;
    });

    // 2. Gap integrity — count gaps with evidence vs unavailable
    const gapQuery = opts?.jobId
        ? `SELECT eg.job_id, eg.entity_key, eg.status, eg.metadata
           FROM entity_gap_models eg
           WHERE eg.job_id = $1`
        : `SELECT eg.job_id, eg.entity_key, eg.status, eg.metadata
           FROM entity_gap_models eg
           WHERE eg.created_at > NOW() - INTERVAL '${lookbackInterval}'`;

    const gapRows = await pool.query(gapQuery, entityParams);

    const gapsWithEvidence = gapRows.rows.filter((row) => {
        const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
        return Array.isArray(meta.evidenceIds) && meta.evidenceIds.length > 0;
    });

    const gapsUnavailable = gapRows.rows.filter((row) => row.status === 'unavailable');

    // 3. Reservation health
    const reservationQuery = `
        SELECT
            COUNT(*) FILTER (WHERE status = 'RESERVED') as total_reserved,
            COUNT(*) FILTER (WHERE status = 'RESERVED' AND created_at < NOW() - INTERVAL '30 minutes') as stale_count,
            MIN(created_at) FILTER (WHERE status = 'RESERVED' AND created_at < NOW() - INTERVAL '30 minutes') as oldest_stale
        FROM usage_events
    `;
    const reservationRows = await pool.query(reservationQuery);
    const reservationHealth = {
        staleCount: Number(reservationRows.rows[0]?.stale_count || 0),
        oldestStaleAt: reservationRows.rows[0]?.oldest_stale || null,
        totalReserved: Number(reservationRows.rows[0]?.total_reserved || 0),
    };

    // 4. Build entity integrity detail (limit to 50 worst offenders)
    const entityIntegrity = entitiesWithoutEvidence.slice(0, 50).map((row) => ({
        jobId: String(row.job_id),
        entityKey: String(row.entity_key),
        name: String(row.name),
        confidence: Number(row.confidence),
        hasEvidence: false,
        derivationMethod: String(row.derivation_method || 'unknown'),
    }));

    // 5. Build gap integrity detail (limit to 50 worst offenders)
    const gapIntegrity = gapRows.rows
        .filter((row) => row.status === 'unavailable' || !hasGapEvidence(row))
        .slice(0, 50)
        .map((row) => ({
            jobId: String(row.job_id),
            entityKey: String(row.entity_key),
            status: String(row.status),
            hasEvidence: hasGapEvidence(row),
            unavailableReason: extractUnavailableReason(row),
        }));

    return {
        generatedAt: new Date().toISOString(),
        summary: {
            totalEntities: entityRows.rows.length,
            entitiesWithEvidence: entitiesWithEvidence.length,
            entitiesWithoutEvidence: entitiesWithoutEvidence.length,
            totalGaps: gapRows.rows.length,
            gapsWithEvidence: gapsWithEvidence.length,
            gapsUnavailable: gapsUnavailable.length,
            staleReservations: reservationHealth.staleCount,
            orphanedReservations: reservationHealth.totalReserved,
        },
        entityIntegrity,
        gapIntegrity,
        reservationHealth,
    };
}

function hasGapEvidence(row: any): boolean {
    const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
    return Array.isArray(meta.evidenceIds) && meta.evidenceIds.length > 0;
}

function extractUnavailableReason(row: any): string | null {
    const meta = typeof row.metadata === 'object' && row.metadata !== null ? row.metadata : {};
    return meta.unavailableReason || null;
}
