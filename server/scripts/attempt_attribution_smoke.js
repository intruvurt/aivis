#!/usr/bin/env node
// Smoke script: create table if missing and insert a test row.
// Behavior: If `DATABASE_URL` is present and Postgres reachable, use Postgres.
// Otherwise fall back to local SQLite (tries better-sqlite3, then sqlite3, then sql.js).
import "../src/config/bootstrapEnv.js";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import {
  validateDatabaseConnection,
  getPool,
  resetPool,
} from "../src/services/postgresql.js";

const SQLITE_DB_PATH = path.resolve(
  new URL("..", import.meta.url).pathname,
  "../data/probe_attempts.sqlite",
);

async function runPostgresSmoke() {
  const ok = await validateDatabaseConnection();
  console.log("Postgres reachable:", ok);
  if (!ok) {
    throw new Error("Postgres not reachable");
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
  console.log("Inserted test row (pg):", insertRes.rows[0]);
}

function ensureDirForSqlite(dbPath) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function runSqliteSmoke() {
  ensureDirForSqlite(SQLITE_DB_PATH);

  // Try better-sqlite3 (sync, easiest)
  try {
    const BetterSqlite3 = (await import("better-sqlite3")).default;
    const db = new BetterSqlite3(SQLITE_DB_PATH);
    db.exec(`
      CREATE TABLE IF NOT EXISTS probe_attempt_attributions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telemetry_id TEXT NOT NULL,
        scan_id TEXT,
        probe_type TEXT NOT NULL,
        model TEXT,
        provider TEXT,
        attempt INTEGER NOT NULL,
        attempt_window_start TEXT,
        citation_domain TEXT,
        citation_url TEXT,
        attribution_type TEXT,
        attribution_confidence REAL,
        answer_confidence REAL,
        evaluator_flags TEXT,
        raw_response TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
    `);
    const telemetryId = randomUUID();
    const stmt = db.prepare(
      "INSERT INTO probe_attempt_attributions (telemetry_id, probe_type, attempt) VALUES (?, ?, ?)",
    );
    const info = stmt.run(telemetryId, "presence", 1);
    console.log("Inserted test row (sqlite better-sqlite3):", {
      id: info.lastInsertRowid,
      created_at: new Date().toISOString(),
    });
    db.close();
    return;
  } catch (e) {
    console.log(
      "better-sqlite3 not available or failed, falling back:",
      e && e.message ? e.message : e,
    );
  }

  // Try sqlite3 (node-sqlite3)
  try {
    const sqlite3 = (await import("sqlite3")).verbose();
    await new Promise((resolve, reject) => {
      const db = new sqlite3.Database(SQLITE_DB_PATH, (err) => {
        if (err) return reject(err);
        db.run(
          `
          CREATE TABLE IF NOT EXISTS probe_attempt_attributions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            telemetry_id TEXT NOT NULL,
            scan_id TEXT,
            probe_type TEXT NOT NULL,
            model TEXT,
            provider TEXT,
            attempt INTEGER NOT NULL,
            attempt_window_start TEXT,
            citation_domain TEXT,
            citation_url TEXT,
            attribution_type TEXT,
            attribution_confidence REAL,
            answer_confidence REAL,
            evaluator_flags TEXT,
            raw_response TEXT,
            created_at TEXT DEFAULT (datetime('now'))
          );
        `,
          [],
          (err2) => {
            if (err2) return reject(err2);
            const telemetryId = randomUUID();
            db.run(
              `INSERT INTO probe_attempt_attributions (telemetry_id, probe_type, attempt) VALUES (?,?,?)`,
              [telemetryId, "presence", 1],
              function (insErr) {
                if (insErr) return reject(insErr);
                console.log("Inserted test row (sqlite3):", {
                  id: this.lastID,
                  created_at: new Date().toISOString(),
                });
                db.close();
                resolve();
              },
            );
          },
        );
      });
    });
    return;
  } catch (e) {
    console.log(
      "sqlite3 not available or failed, falling back to sql.js:",
      e && e.message ? e.message : e,
    );
  }

  // Try sql.js (wasm, pure-js). May be slower but avoids native builds.
  try {
    const initSqlJs = (await import("sql.js")).default;
    const SQL = await initSqlJs({
      locateFile: (file) =>
        path.join(
          path.dirname(new URL(import.meta.url).pathname),
          "../../node_modules/sql.js/dist",
          file,
        ),
    });
    let db;
    if (fs.existsSync(SQLITE_DB_PATH)) {
      const filebuf = fs.readFileSync(SQLITE_DB_PATH);
      db = new SQL.Database(filebuf);
    } else {
      db = new SQL.Database();
    }
    db.run(`
      CREATE TABLE IF NOT EXISTS probe_attempt_attributions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telemetry_id TEXT NOT NULL,
        scan_id TEXT,
        probe_type TEXT NOT NULL,
        model TEXT,
        provider TEXT,
        attempt INTEGER NOT NULL,
        attempt_window_start TEXT,
        citation_domain TEXT,
        citation_url TEXT,
        attribution_type TEXT,
        attribution_confidence REAL,
        answer_confidence REAL,
        evaluator_flags TEXT,
        raw_response TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
    `);
    const telemetryId = randomUUID();
    db.run(
      `INSERT INTO probe_attempt_attributions (telemetry_id, probe_type, attempt) VALUES (?,?,?)`,
      [telemetryId, "presence", 1],
    );
    const data = db.export();
    fs.writeFileSync(SQLITE_DB_PATH, Buffer.from(data));
    console.log("Inserted test row (sql.js):", {
      telemetry_id: telemetryId,
      created_at: new Date().toISOString(),
    });
    return;
  } catch (e) {
    console.error(
      "All sqlite fallbacks failed:",
      e && e.message ? e.message : e,
    );
    throw e;
  }
}

(async () => {
  console.log("DATABASE_URL set:", !!process.env.DATABASE_URL);
  try {
    if (process.env.DATABASE_URL) {
      await runPostgresSmoke();
    } else {
      console.log("No DATABASE_URL; using local SQLite fallback.");
      await runSqliteSmoke();
    }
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
