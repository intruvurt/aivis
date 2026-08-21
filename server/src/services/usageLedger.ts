import { executeTransaction, getPool } from './postgresql.js';

type ReserveOpts = {
    userId: string;
    organizationId?: string | null;
    requestId: string;
    feature: string;
    units?: number;
    metadata?: Record<string, unknown>;
};

export async function reserveUsage(opts: ReserveOpts) {
    const { userId, organizationId = null, requestId, feature, units = 1, metadata = {} } = opts;

    return await executeTransaction(async (client: any) => {
        const { rows } = await client.query(
            `INSERT INTO usage_events (user_id, organization_id, request_id, feature, units, status, metadata)
       VALUES ($1, $2, $3, $4, $5, 'RESERVED', $6::jsonb)
       ON CONFLICT (request_id) DO UPDATE SET metadata = usage_events.metadata
       RETURNING id, status, units`,
            [userId, organizationId, requestId, feature, units, JSON.stringify(metadata)]
        );

        return rows[0];
    });
}

export async function commitUsage(reservationId: string, committedUnits?: number) {
    return await executeTransaction(async (client: any) => {
        const { rows } = await client.query(
            `UPDATE usage_events
       SET status = 'COMMITTED', finalized_at = NOW()
       WHERE id = $1 AND status = 'RESERVED'
       RETURNING user_id, units`,
            [reservationId]
        );

        if (!rows[0]) return null;

        const userId = rows[0].user_id;
        const units = typeof committedUnits === 'number' ? committedUnits : rows[0].units || 1;

        await client.query(
            `INSERT INTO usage_daily (user_id, date, requests)
       VALUES ($1, CURRENT_DATE, $2)
       ON CONFLICT (user_id, date)
       DO UPDATE SET requests = usage_daily.requests + $2`,
            [userId, units]
        );

        return { userId, units };
    });
}

export async function releaseUsage(reservationId: string, opts?: { reason?: string }) {
    const reason = (opts && opts.reason) || null;
    return await executeTransaction(async (client: any) => {
        const meta = reason ? { released_reason: reason } : {};
        const { rows } = await client.query(
            `UPDATE usage_events
       SET status = 'RELEASED', finalized_at = NOW(), metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
       WHERE id = $1 AND status = 'RESERVED'
       RETURNING id`,
            [reservationId, JSON.stringify(meta)]
        );

        return rows[0] || null;
    });
}

export async function partiallySettleUsage(reservationId: string, settledUnits: number, opts?: { metadata?: Record<string, unknown> }) {
    return await executeTransaction(async (client: any) => {
        const meta = opts?.metadata || {};
        const { rows } = await client.query(
            `UPDATE usage_events
       SET status = 'PARTIAL', finalized_at = NOW(), metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb
       WHERE id = $1 AND status = 'RESERVED'
       RETURNING user_id`,
            [reservationId, settledUnits, JSON.stringify(meta)]
        );

        if (!rows[0]) return null;

        const userId = rows[0].user_id;
        await client.query(
            `INSERT INTO usage_daily (user_id, date, requests)
       VALUES ($1, CURRENT_DATE, $2)
       ON CONFLICT (user_id, date)
       DO UPDATE SET requests = usage_daily.requests + $2`,
            [userId, settledUnits]
        );

        return { userId, settledUnits };
    });
}

export default {
    reserveUsage,
    commitUsage,
    releaseUsage,
    partiallySettleUsage,
};

/**
 * Release stale RESERVED usage events that have exceeded a TTL.
 *
 * A reservation is "stale" when:
 * - status = 'RESERVED'
 * - created_at is older than the specified TTL (default 30 minutes)
 * - No terminal job state exists (the job either crashed or was never processed)
 *
 * This prevents orphaned reservations from silently blocking user quotas.
 * Should be run periodically (e.g., every 10 minutes via a cron or worker).
 *
 * @param staleAfterMs - How long a reservation can stay RESERVED before release (default: 30 min)
 * @returns Number of stale reservations released
 */
export async function cleanupStaleReservations(staleAfterMs: number = 30 * 60 * 1000): Promise<number> {
    const pool = getPool();
    const staleThreshold = new Date(Date.now() - staleAfterMs).toISOString();

    const result = await executeTransaction(async (client: any) => {
        // Find stale RESERVED rows
        const { rows } = await client.query(
            `SELECT id, user_id, feature, created_at
             FROM usage_events
             WHERE status = 'RESERVED' AND created_at < $1
             LIMIT 100`,
            [staleThreshold],
        );

        if (!rows.length) return 0;

        let released = 0;
        for (const row of rows) {
            try {
                const { rowCount } = await client.query(
                    `UPDATE usage_events
                     SET status = 'RELEASED', finalized_at = NOW(),
                         metadata = COALESCE(metadata, '{}'::jsonb) || '{"released_reason": "stale_reservation_cleanup"}'::jsonb
                     WHERE id = $1 AND status = 'RESERVED'`,
                    [row.id],
                );
                // Only count as released if the UPDATE actually changed a row.
                // If status was already settled, rowCount = 0 → skip.
                if (rowCount && rowCount > 0) {
                    released++;
                }
            } catch {
                // Skip individual failures — continue with others.
            }
        }
        return released;
    });

    if (result > 0) {
        console.log(`[usageLedger] Released ${result} stale reservations (older than ${staleAfterMs}ms)`);
    }
    return result;
}
