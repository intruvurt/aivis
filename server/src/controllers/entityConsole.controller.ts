import type { Request, Response } from "express";
import { getPool } from "../services/postgresql.js";
import { buildEntityConsole } from "../services/entityConsoleService.js";

const TEST_SCAN_LIMIT = 60;

/**
 * GET /api/citations/console?url=&window=
 * Read-only roll-up of the caller's own citation tests in the active workspace.
 */
export async function getEntityConsoleHandler(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const workspaceId = String((req as any).workspace?.id || "").trim() || null;

  const rawUrl =
    typeof req.query.url === "string"
      ? req.query.url.trim().slice(0, 2048)
      : "";
  const rawWindow = Number(req.query.window);
  const window = Number.isFinite(rawWindow)
    ? Math.min(Math.max(Math.trunc(rawWindow), 1), 20)
    : 5;

  try {
    const pool = getPool();
    const { rows: tests } = await pool.query(
      `SELECT id, url, status, summary, results, created_at, completed_at
         FROM citation_tests
        WHERE user_id = $1 AND workspace_id IS NOT DISTINCT FROM $2
        ORDER BY created_at DESC
        LIMIT $3`,
      [userId, workspaceId, TEST_SCAN_LIMIT],
    );

    let alerts: any[] = [];
    try {
      const alertRes = await pool.query(
        `SELECT id, url, previous_mention_rate, current_mention_rate, drop_magnitude, created_at
           FROM citation_drop_alerts
          WHERE user_id = $1 AND dismissed = FALSE
          ORDER BY created_at DESC
          LIMIT 20`,
        [userId],
      );
      alerts = alertRes.rows;
    } catch (alertErr: any) {
      console.warn(
        "[EntityConsole] Drop alerts unavailable (non-fatal):",
        alertErr?.message,
      );
    }

    const payload = buildEntityConsole(tests, alerts, rawUrl || null, window);
    return res.json({ success: true, console: payload });
  } catch (err: any) {
    console.error("[EntityConsole] Load failed:", err?.message || err);
    return res
      .status(500)
      .json({ error: "Could not load your citation results right now." });
  }
}
