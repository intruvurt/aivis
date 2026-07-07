/**
 * telemetryRoutes.ts
 *
 * Simple telemetry read endpoints for attempt/attribution aggregates.
 */

import { Router } from 'express';
import type { Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { getPool } from '../services/postgresql.js';

const router = Router();

router.use(authRequired);

// GET /api/telemetry/attempts/heat?sinceMinutes=60
router.get('/attempts/heat', async (req: Request, res: Response) => {
    try {
        const minutes = Number(req.query.sinceMinutes ?? 60);
        const pool = getPool();

        const { rows } = await pool.query(
            `SELECT attempt_window_start AS window_start,
              COUNT(*)::int AS attempts,
              SUM(CASE WHEN attribution_type = 'explicit' THEN 1 ELSE 0 END)::int AS explicit_count,
              AVG(attribution_confidence)::numeric AS avg_attribution_confidence
       FROM probe_attempt_attributions
       WHERE created_at >= NOW() - ($1 * INTERVAL '1 minute')
       GROUP BY attempt_window_start
       ORDER BY attempt_window_start DESC
       LIMIT 200`,
            [minutes],
        );

        return res.json({ data: rows });
    } catch (err) {
        const msg = String((err as any)?.message || err);
        if (/probe_attempt_attributions|does not exist|relation .* does not exist/i.test(msg)) {
            return res.json({ data: [], table_missing: true });
        }
        console.error('[telemetry/attempts/heat] query failed:', err);
        return res.status(500).json({ error: 'Query failed' });
    }
});

export default router;
