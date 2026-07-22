import { executeTransaction } from './postgresql.js';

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
