import { tenantQuery } from './postgresql.js';

export async function recordAgentRun(args: {
    userId?: string | null;
    agentId: string;
    provider?: string | null;
    model?: string | null;
    promptHash?: string | null;
    durationMs?: number | null;
    success?: boolean;
    reservationId?: string | null;
    rawOutput?: string | null;
}): Promise<{ inserted: boolean; id?: string | null }> {
    try {
        // Ensure table exists (idempotent)
        await tenantQuery(
            `CREATE TABLE IF NOT EXISTS agent_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID,
        agent_id TEXT NOT NULL,
        provider TEXT,
        model TEXT,
        prompt_hash TEXT,
        duration_ms INTEGER,
        success BOOLEAN DEFAULT TRUE,
        reservation_id TEXT,
        raw_output TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
        );

        const res = await tenantQuery(
            `INSERT INTO agent_runs
      (user_id, agent_id, provider, model, prompt_hash, duration_ms, success, reservation_id, raw_output)
      VALUES (NULLIF($1, ''), $2, NULLIF($3, ''), NULLIF($4, ''), NULLIF($5, ''), $6, $7, NULLIF($8, ''), NULLIF($9, ''))
      RETURNING id`,
            [
                args.userId || null,
                args.agentId,
                args.provider || null,
                args.model || null,
                args.promptHash || null,
                args.durationMs || null,
                args.success === false ? false : true,
                args.reservationId || null,
                args.rawOutput || null,
            ],
        );

        return { inserted: (res.rowCount ?? 0) > 0, id: (res.rows?.[0]?.id as string | undefined) ?? null };
    } catch (err: unknown) {
        // Telemetry should never block the primary flow — fail gracefully.
        console.warn('[agentTelemetry] failed to record run:', (err as any)?.message || err);
        return { inserted: false, id: null };
    }
}
