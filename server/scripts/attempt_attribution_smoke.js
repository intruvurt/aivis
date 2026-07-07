#!/usr/bin/env node
// Simple smoke script: create table if missing and insert a test row.
import "../src/config/bootstrapEnv.js";
import { randomUUID } from "crypto";
import {
  validateDatabaseConnection,
  getPool,
  resetPool,
} from "../src/services/postgresql.js";

(async () => {
  console.log("DATABASE_URL set:", !!process.env.DATABASE_URL);
  try {
    const ok = await validateDatabaseConnection();
    console.log("DB reachable:", ok);
    if (!ok) {
      console.error("Database not reachable. Aborting smoke insert.");
      process.exit(2);
    }

    const pool = getPool();

    await pool.query(`
      CREATE TABLE IF NOT EXISTS probe_attempt_attributions (
        id bigserial PRIMARY KEY,
        telemetry_id text NOT NULL,
        scan_id text,
        probe_type text NOT NULL,
        model text,
        provider text,
        attempt boolean NOT NULL,
        attempt_window_start timestamptz,
        citation_domain text,
        citation_url text,
        attribution_type text,
        attribution_confidence numeric(5,4),
        answer_confidence numeric(5,4),
        evaluator_flags jsonb,
        raw_response text,
        created_at timestamptz DEFAULT NOW()
      );
    `);

    const telemetryId = randomUUID();
    const insertRes = await pool.query(
      `INSERT INTO probe_attempt_attributions (telemetry_id, probe_type, attempt) VALUES ($1,$2,$3) RETURNING id, created_at`,
      [telemetryId, "presence", true],
    );
    console.log("Inserted test row:", insertRes.rows[0]);
    process.exit(0);
  } catch (e) {
    console.error("Smoke failed:", e);
    process.exit(1);
  } finally {
    try {
      resetPool();
    } catch {}
  }
})();
