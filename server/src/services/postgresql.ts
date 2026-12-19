import "dotenv/config";
import pg from "pg";
import format from "pg-format";
import type { Client, ClientBase, ClientConfig, Pool, PoolClient } from "pg";
import { existsSync } from "fs";
import { createHash } from "crypto";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { currentDir } from '../utils/runtimePaths.js';
import { IS_PRODUCTION } from "../config/runtime.js";
import { getTenantWorkspaceId } from "./requestContext.js";
import { AUDIT_SITE_SCOPE_PATCH_ID, AUDIT_SITE_SCOPE_STATEMENTS } from "./siteScopeSchema.js";
import { PATTERN_SITE_SCOPE_PATCH_ID, PATTERN_SITE_SCOPE_STATEMENTS } from "./patternSiteSchema.js";

const { Pool: PgPool, Client: PgClient } = pg;

/** Railway's private network (postgres.railway.internal) speaks plaintext, SSL
 *  must NOT be forced there or the connection is reset (read ECONNRESET). Public
 *  managed Postgres endpoints do use TLS. */
function isInternalNetworkDbUrl(input: string): boolean {
  return /\.railway\.internal\b/i.test(input) || /@[^/]*\.internal[:/]/i.test(input);
}

function normalizeDatabaseUrl(raw: string): string {
  const input = String(raw || "").trim();
  if (!input) return "";

  if (!IS_PRODUCTION) return input;

  // Internal Railway Postgres is plaintext on the private network, do not add
  // sslmode (forcing TLS there causes ECONNRESET). SSL is applied in getPool()
  // for public/managed endpoints, or via DATABASE_CA_CERT for full verification.
  if (isInternalNetworkDbUrl(input)) {
    return input.replace(/([?&])sslmode=(prefer|require|verify-ca|verify-full|disable)\b/gi, '$1sslmode=disable');
  }

  if (/sslmode=(prefer|require|verify-ca|verify-full)\b/i.test(input)) {
    return input.replace(/sslmode=(prefer|require|verify-ca|verify-full)\b/i, 'sslmode=require');
  }

  if (!/sslmode=/i.test(input)) {
    const sep = input.includes("?") ? "&" : "?";
    return `${input}${sep}sslmode=require`;
  }

  return input;
}

const DATABASE_URL = normalizeDatabaseUrl(
  process.env.DATABASE_URL?.trim() || "",
);

const __dirname = currentDir(import.meta.url);

export const dbConfigured = DATABASE_URL.length > 0;

let poolInstance: Pool | null = null;
export let migrationsRan = false;
/** Reset migration state for test isolation. Only call from tests. */
export function _resetMigrationsForTest(): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("_resetMigrationsForTest is test-only");
  }
  migrationsRan = false;
}
/** Force migration state for test isolation. Only call from tests. */
export function _setMigrationsRanForTest(value: boolean): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("_setMigrationsRanForTest is test-only");
  }
  migrationsRan = value;
}
let databaseAvailable = dbConfigured;
let lastDatabaseError: string | null = dbConfigured
  ? null
  : "DATABASE_URL not configured";
let lastDatabaseErrorTime: number = 0;
const DB_UNAVAILABLE_RETRY_MS = 60_000; // retry DB check after 60s

export function isDatabaseQuotaError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err || "");
  return /exceeded the compute time quota/i.test(message);
}

function shouldRetryDatabaseError(err: unknown): boolean {
  return !isDatabaseQuotaError(err);
}

export function isDatabaseAvailable(): boolean {
  return dbConfigured && databaseAvailable;
}

export function getDatabaseStatus(): {
  configured: boolean;
  available: boolean;
  lastError: string | null;
} {
  return {
    configured: dbConfigured,
    available: isDatabaseAvailable(),
    lastError: lastDatabaseError,
  };
}

function markDatabaseAvailable(): void {
  databaseAvailable = true;
  lastDatabaseError = null;
}

function markDatabaseUnavailable(err: unknown): void {
  databaseAvailable = false;
  lastDatabaseError =
    err instanceof Error
      ? err.message
      : String(err || "Unknown database error");
  lastDatabaseErrorTime = new Date().getTime();
}

let selfHealTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Background DB self-heal. If the server is running with the database
 * unavailable, e.g. it booted during a database restart or a network reset hit
 * during migrations (read ECONNRESET), this keeps probing and re-running
 * migrations. Once the DB is reachable again it restarts the process so the FULL
 * bootstrap (determinism gate, schema-readiness, and the DB-backed worker loops
 * that were skipped) re-runs against a healthy database.
 *
 * Without this, a transient DB blip at boot leaves the server permanently
 * degraded (no audits) until someone manually redeploys. No-op when the database
 * is healthy; disable with DB_SELF_HEAL_ENABLED=false.
 */
export function startDatabaseSelfHealLoop(): void {
  if (selfHealTimer || !dbConfigured) return;
  if (String(process.env.DB_SELF_HEAL_ENABLED ?? "true").toLowerCase() === "false") return;
  const intervalMs = Math.max(10_000, Number(process.env.DB_SELF_HEAL_INTERVAL_MS || 30_000));

  selfHealTimer = setInterval(() => {
    if (databaseAvailable) return; // healthy, nothing to heal
    void (async () => {
      try {
        // runMigrations() short-circuits once migrationsRan; reset so it retries.
        migrationsRan = false;
        await runMigrations();
        const recovered = databaseAvailable && (await validateDatabaseConnection().catch(() => false));
        if (recovered) {
          console.warn(
            "[DB] Self-heal: database recovered after a degraded start. Restarting to " +
            "initialize DB-backed workers and gates against the healthy database...",
          );
          if (selfHealTimer) clearInterval(selfHealTimer);
          selfHealTimer = null;
          // Exit non-zero so the platform restart policy (Railway ON_FAILURE)
          // brings the container back into a clean, healthy boot. The server was
          // already degraded/unusable, so this strictly improves availability.
          setTimeout(() => process.exit(1), 1500);
        }
      } catch (err: any) {
        console.warn(
          `[DB] Self-heal probe failed (still degraded): ${String(err?.message || err).slice(0, 120)}`,
        );
      }
    })();
  }, intervalMs);
  selfHealTimer.unref?.();
}

/**
 * Check if the pool is healthy by attempting a simple query
 */
export async function validateDatabaseConnection(): Promise<boolean> {
  try {
    if (!poolInstance) return false;
    const client = await poolInstance.connect();
    try {
      await client.query('SELECT 1');
      return true;
    } finally {
      client.release();
    }
  } catch {
    return false;
  }
}

/**
 * Force reset the pool to clear bad connections
 */
export function resetPool(): void {
  if (poolInstance) {
    // Emit diagnostic info to help track unexpected resets in production.
    console.warn('[DB Pool] resetPool invoked — ending existing pool', {
      at: new Date().toISOString(),
      stack: new Error('resetPool stack').stack?.split('\n').slice(2, 8).join('\n'),
    });
    poolInstance.end().catch((err: any) => {
      console.warn('[DB Pool] Error during reset:', err.message);
    });
    poolInstance = null;
  }
}

/** True when an error message is a pg-pool connection timeout (not a query error). */
function isConnectionTimeout(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /timeout exceeded when trying to connect/i.test(msg) ||
    /connection timeout/i.test(msg) ||
    /ECONNREFUSED/i.test(msg) ||
    /ENOTFOUND/i.test(msg);
}

/**
 * Run a DB callback only when the database is believed to be available.
 * On a connection-timeout error: marks the DB unavailable and rethrows.
 * On any other error: rethrows without flipping the availability flag.
 *
 * Use this in worker loops to automatically stop hammering a dead DB:
 *   await withDatabaseGuard(() => pool.query(...));
 */
export async function withDatabaseGuard<T>(fn: () => Promise<T>): Promise<T> {
  if (!isDatabaseAvailable()) {
    throw new Error('Database unavailable — skipping operation (self-heal in progress)');
  }
  try {
    const result = await fn();
    // A successful operation confirms the DB is alive.
    markDatabaseAvailable();
    return result;
  } catch (err) {
    if (isConnectionTimeout(err)) {
      markDatabaseUnavailable(err);
    }
    throw err;
  }
}

/**
 * Run `fn` inside a transaction that carries the current request's workspace as a
 * transaction-local GUC (`app.current_workspace_id`), which the workspace-scoped
 * RLS policies key off. Use this for tenant-scoped reads/writes once RLS
 * enforcement is enabled (restricted DB role).
 *
 * SET LOCAL semantics: the GUC is scoped to THIS transaction only, so it can never
 * leak across pooled requests. If no workspace is bound (background job, superuser
 * op), the GUC is left unset and the defensive policy stays permissive.
 */
export async function withTenantConnection<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const workspaceId = getTenantWorkspaceId();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    if (workspaceId) {
      // Transaction-local GUCs (set_config is_local=true === SET LOCAL):
      //  - current_workspace_id: the row filter the workspace RLS policy keys off.
      //  - bypass_rls=false: opt THIS transaction INTO enforcement. Connections that
      //    don't set it leave bypass at its permissive default, so turning the
      //    policies on never breaks legacy (non-tenant-scoped) queries.
      // Safe no-op under today's USING(true) policies; takes effect only once
      // enforceWorkspaceRlsPolicies() has installed the workspace policies.
      await client.query("SELECT set_config('app.current_workspace_id', $1, true)", [workspaceId]);
      await client.query("SELECT set_config('app.bypass_rls', 'false', true)");
    }
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Convenience wrapper: run a single parameterised query inside a tenant-scoped
 * transaction so RLS policies see the correct `app.current_workspace_id`.
 * Equivalent to `withTenantConnection(c => c.query(text, values))`.
 */
export async function tenantQuery<R extends import('pg').QueryResultRow = Record<string, unknown>>(
  text: string,
  values?: unknown[],
): Promise<import('pg').QueryResult<R>> {
  return withTenantConnection((client) => client.query<R>(text, values ?? []));
}

/** Quote a Postgres identifier (table/policy name) for safe DDL interpolation. */
function quoteIdent(ident: string): string {
  return '"' + ident.replace(/"/g, '""') + '"';
}

/**
 * Install workspace-scoped Row-Level Security — the real tenant-isolation retrofit.
 *
 * SAFE BY CONSTRUCTION. Enabling this cannot break existing queries or take the DB
 * down, by four independent guarantees:
 *
 *  1. Bypass-default. Policies read COALESCE(current_setting('app.bypass_rls', true),
 *     'true') — the `true` missing_ok flag makes an UNSET GUC return NULL (not raise,
 *     the exact bug that left the old app.tenant_id policies inert), and COALESCE then
 *     yields 'true' → bypass. So every legacy pool.query (which sets no GUC) still sees
 *     all rows, unchanged. Only withTenantConnection (bypass_rls=false +
 *     current_workspace_id) gets real isolation — migrate paths onto it at your pace.
 *  2. Column-aware. Applies ONLY to tables that genuinely have a workspace_id column
 *     (information_schema lookup), so it can never reference a missing column.
 *  3. No forced-but-policyless window. The workspace policy is CREATEd before the
 *     legacy `app_service_all USING(true)` catch-all is dropped. If anything fails the
 *     table keeps its permissive policy — it can never end up FORCE-RLS with no policy
 *     (the zero-rows outage state).
 *  4. Per-table isolation. Each table runs in its own try/catch; one failure is logged
 *     and skipped, never aborting the rest or startup.
 *
 * NOT run during normal bootstrap — invoked only when TENANT_RLS_ENFORCE=true, so a
 * deploy never changes enforcement state on its own.
 *
 * Runbook: enable on a staging DB first; with withTenantConnection, confirm a query
 * for workspace A returns zero of workspace B's rows; then set TENANT_RLS_ENFORCE=true
 * in production. To roll back, drop the *_ws_isolation policies (the catch-all having
 * been removed, recreate a permissive policy or simply disable FORCE RLS).
 */
export async function enforceWorkspaceRlsPolicies(
  existingClient?: PoolClient,
): Promise<{ applied: number; skipped: number }> {
  const client = existingClient ?? (await getPool().connect());
  const ownsClient = !existingClient;
  try {
    const { rows } = await client.query<{ tablename: string }>(`
      SELECT t.tablename
      FROM pg_tables t
      WHERE t.schemaname = 'public'
        AND EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_schema = 'public'
            AND c.table_name = t.tablename
            AND c.column_name = 'workspace_id'
        )
      ORDER BY t.tablename
    `);

    // Track which tables we've already applied RLS to, to avoid ALTER/CREATE churn on every boot.
    await client.query(`
      CREATE TABLE IF NOT EXISTS rls_applied_tables (
        tablename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Fetch applied set to filter work below
    const appliedRes = await client.query(`SELECT tablename FROM rls_applied_tables`);
    const appliedSet = new Set<string>(appliedRes.rows.map((r: any) => String(r.tablename)));

    let applied = 0;
    let skipped = 0;

    for (const { tablename } of rows) {
      if (appliedSet.has(tablename)) {
        // Skip tables that already had RLS applied in a prior run
        skipped++;
        continue;
      }
      // Safely quote identifiers: produce "public"."table_name"
      const qt = format.ident('public') + '.' + format.ident(tablename);
      const policyName = `${tablename}_ws_isolation`;
      const qp = format.ident(policyName);
      // Safer bypass predicate: default to false when GUC is unset (do not bypass RLS by default).
      // current_setting(..., true) returns NULL when unset; compare string values instead of casting
      // to avoid surprising truthy defaults. Access is granted only when bypass is explicitly 'true',
      // or the row has no workspace_id, or the workspace matches the transaction-local GUC.
      const predicate = `(
        current_setting('app.bypass_rls', true) = 'true'
        OR workspace_id IS NULL
        OR workspace_id::text = current_setting('app.current_workspace_id', true)
      )`;

      try {
        // Use pg-format to build statements with proper identifier quoting.
        await client.query(format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', 'public', tablename));
        await client.query(format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', 'public', tablename));
        await client.query(format('DROP POLICY IF EXISTS %I ON %I.%I', policyName, 'public', tablename));
        // Create the isolation policy FIRST so the table is never left forced-but-policyless.
        await client.query(
          format(
            'CREATE POLICY %I ON %I.%I AS PERMISSIVE FOR ALL TO PUBLIC USING %s WITH CHECK %s',
            policyName,
            'public',
            tablename,
            predicate,
            predicate,
          ),
        );
        // Only now remove the permissive catch-all that would OR-defeat isolation.
        await client.query(format('DROP POLICY IF EXISTS %I ON %I.%I', 'app_service_all', 'public', tablename));
        applied++;
        try {
          await client.query(`INSERT INTO rls_applied_tables (tablename) VALUES ($1) ON CONFLICT DO NOTHING`, [tablename]);
        } catch (e) {
          console.warn('[RLS] Could not record applied table in rls_applied_tables:', String((e as any)?.message || e).slice(0, 200));
        }
      } catch (err) {
        skipped++;
        console.warn(
          `[RLS] Skipped ${tablename} (retains existing permissive policy): ${(err as Error).message.slice(0, 140)}`,
        );
      }
    }

    console.info(`[RLS] Workspace isolation applied to ${applied} table(s); ${skipped} skipped.`);
    return { applied, skipped };
  } finally {
    if (ownsClient) client.release();
  }
}

export function getDatabaseClientConfig(applicationName: string): ClientConfig {
  // Strip sslmode/ssl params from URL so pg doesn't override our explicit ssl config
  let connectionString = DATABASE_URL;
  try {
    const u = new URL(DATABASE_URL);
    u.searchParams.delete("sslmode");
    u.searchParams.delete("ssl");
    connectionString = u.toString();
  } catch {
    // If URL parsing fails, use as-is
  }

  const config: ClientConfig = {
    connectionString,
    // NOTE: statement_timeout is intentionally NOT set here. Some managed
    // proxies (PgBouncer, Supavisor, etc.) reject unknown startup parameters
    // and refuse the connection. Apply statement_timeout via SET LOCAL after
    // BEGIN in the migration runner, or via set_config() after checkout for
    // pooled request clients.
    connectionTimeoutMillis: Number.parseInt(
      process.env.DB_POOL_CONNECTION_TIMEOUT_MS || "30000",
      10,
    ),
    application_name: applicationName,
  };

  // SSL policy, in priority order:
  //  1. Internal Railway Postgres (*.railway.internal) → NO SSL. The private
  //     network is plaintext; forcing TLS there resets the connection (ECONNRESET).
  //  2. CA cert provided → full verification.
  //  3. Other production (public/managed) → TLS without CA verification.
  const caCert = process.env.DATABASE_CA_CERT || process.env.PG_CA_CERT;
  // Fail-fast in production when connecting to an external DB without a CA cert
  // unless the operator explicitly opts-in to insecure TLS via DB_ALLOW_INSECURE_TLS=true.
  if (
    IS_PRODUCTION &&
    !caCert &&
    !isInternalNetworkDbUrl(connectionString) &&
    process.env.DB_ALLOW_INSECURE_TLS !== "true"
  ) {
    throw new Error(
      "Production DB connection requires a CA certificate (DATABASE_CA_CERT) when connecting to external hosts. To opt-in to insecure TLS set DB_ALLOW_INSECURE_TLS=true (NOT recommended).",
    );
  }
  if (isInternalNetworkDbUrl(connectionString)) {
    console.info("[DB SSL] Internal Railway Postgres, connecting without SSL (private network)");
    config.ssl = false;
  } else if (caCert) {
    console.info("[DB SSL] Using CA certificate for connection");
    config.ssl = {
      rejectUnauthorized: true,
      ca: [caCert],
    };
  } else if (IS_PRODUCTION) {
    console.info(
      "[DB SSL] No CA certificate provided; connecting with TLS (rejectUnauthorized=false)",
    );
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
}

export function createDatabaseClient(applicationName = "aivis-server"): Client {
  if (!dbConfigured) {
    throw new Error("DATABASE_URL not configured");
  }
  return new PgClient(getDatabaseClientConfig(applicationName));
}

export function getPool(): Pool {
  if (!dbConfigured) {
    throw new Error("DATABASE_URL not configured");
  }
  if (!poolInstance) {
    // Strip sslmode/ssl params from URL so pg doesn't override our explicit ssl config
    let connectionString = DATABASE_URL;
    try {
      const u = new URL(DATABASE_URL);
      u.searchParams.delete("sslmode");
      u.searchParams.delete("ssl");
      connectionString = u.toString();
    } catch {
      // If URL parsing fails, use as-is
    }

    const poolMin = Number.parseInt(process.env.DB_POOL_MIN || "2", 10);  // was 8 — low min avoids thundering-herd on restart
    const poolMax = Number.parseInt(process.env.DB_POOL_MAX || "10", 10); // was 30 — Supabase free/pro cap is 60; leave headroom
    const poolIdleTimeoutMillis = Number.parseInt(process.env.DB_POOL_IDLE_TIMEOUT_MS || "45000", 10);
    const poolConnectionTimeoutMillis = Number.parseInt(process.env.DB_POOL_CONNECTION_TIMEOUT_MS || "30000", 10);

    if (Number.isFinite(poolMin) && Number.isFinite(poolMax) && poolMin > poolMax) {
      throw new Error('DB_POOL_MIN cannot exceed DB_POOL_MAX');
    }

    const poolConfig: any = {
      connectionString,
      max: Number.isFinite(poolMax) ? poolMax : 30,
      min: Number.isFinite(poolMin) ? poolMin : 2,
      idleTimeoutMillis: Number.isFinite(poolIdleTimeoutMillis) ? poolIdleTimeoutMillis : 45_000,
      connectionTimeoutMillis: Number.isFinite(poolConnectionTimeoutMillis) ? poolConnectionTimeoutMillis : 30_000,
      // NOTE: statement_timeout is intentionally NOT set here. Some managed
      // proxies (PgBouncer, Supavisor, etc.) reject unknown startup parameters
      // and refuse the connection. Apply statement_timeout via SET LOCAL after
      // BEGIN in the migration runner, or via set_config() after checkout for
      // pooled request clients.
      allowExitOnIdle: false, // Keep pool alive even if idle
      application_name: 'aivis-server',
    };

    // SSL policy, in priority order:
    //  1. Internal Railway Postgres (*.railway.internal) → NO SSL. The private
    //     network is plaintext; forcing TLS there resets the connection (ECONNRESET).
    //  2. CA cert provided → full verification.
    //  3. Other production (public/managed) → TLS without CA verification.
    const caCert = process.env.DATABASE_CA_CERT || process.env.PG_CA_CERT;
    // Fail-fast in production when connecting to an external DB without a CA cert
    // unless the operator explicitly opts-in to insecure TLS via DB_ALLOW_INSECURE_TLS=true.
    if (
      IS_PRODUCTION &&
      !caCert &&
      !isInternalNetworkDbUrl(connectionString) &&
      process.env.DB_ALLOW_INSECURE_TLS !== 'true'
    ) {
      throw new Error(
        'Production DB connection requires a CA certificate (DATABASE_CA_CERT) when connecting to external hosts. To opt-in to insecure TLS set DB_ALLOW_INSECURE_TLS=true (NOT recommended).',
      );
    }
    if (isInternalNetworkDbUrl(connectionString)) {
      console.info("[DB SSL] Internal Railway Postgres, connecting without SSL (private network)");
      poolConfig.ssl = false;
    } else if (caCert) {
      console.info("[DB SSL] Using CA certificate for connection");
      poolConfig.ssl = {
        rejectUnauthorized: true,
        ca: [caCert],
      };
    } else if (IS_PRODUCTION) {
      console.info(
        "[DB SSL] No CA certificate provided; connecting with TLS (rejectUnauthorized=false)",
      );
      poolConfig.ssl = { rejectUnauthorized: false };
    }

    poolInstance = new PgPool(poolConfig);
    console.info(
      `[DB Pool] Config min=${poolConfig.min} max=${poolConfig.max} idleTimeoutMillis=${poolConfig.idleTimeoutMillis} connectionTimeoutMillis=${poolConfig.connectionTimeoutMillis}`,
    );

    // Add error handlers for connection pool events
    poolInstance.on('error', (err: any) => {
      console.error('[DB Pool Error]', {
        message: err.message,
        code: err.code,
        severity: err.severity,
      });
      // Mark DB unavailable so workers back off instead of hammering a dead pool.
      markDatabaseUnavailable(err);
    });

    poolInstance.on('connect', () => {
      // A successful connect means DB is reachable again — clear the unavailable flag.
      markDatabaseAvailable();
      if (process.env.DEBUG_DB_CONNECT === 'true') {
        console.log('[DB Pool] Connection established');
      }
    });

    // Warm up the pool by acquiring and immediately releasing min connections
    (async () => {
      try {
        const client = await poolInstance!.connect();
        await client.query('SELECT 1');
        client.release();
        console.log('[DB Pool] Warmup successful, pool ready');
      } catch (err: any) {
        console.warn('[DB Pool] Warmup failed:', err.message);
      }
    })();
  }
  return poolInstance;
}

async function runSingleMigration(
  client: ClientBase,
  query: string,
  description?: string,
): Promise<boolean> {
  try {
    await client.query(query);
    if (description) console.log(`  ✓ ${description}`);
    return true;
  } catch (err: any) {
    // Log but don't fail on idempotent operations that already exist
    if (description)
      console.error(`  ⚠ ${description}: ${String(err?.message || err).substring(0, 200)}`);
    return false;
  }
}

async function checkDatabaseInitialized(client: ClientBase): Promise<boolean> {
  try {
    const requiredTables = [
      "users",
      "audits",
      "analysis_cache",
    ];
    const result = await client.query(`
      SELECT COUNT(*)::int AS present_count
      FROM information_schema.tables 
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[])
    `, [requiredTables]);
    return Number(result.rows[0]?.present_count || 0) === requiredTables.length;
  } catch {
    return false;
  }
}

// ── Schema patch version gate ────────────────────────────────────────────────
// Hashes the full patch statement list. If the hash is already recorded in DB,
// the entire 400+ statement loop is skipped, reducing cold-start time from ~30s
// to a single round-trip.

function computePatchHash(stmts: string[]): string {
  return createHash("sha256")
    .update(stmts.join("\n"))
    .digest("hex")
    .slice(0, 16);
}

async function ensurePatchVersionTable(client: ClientBase): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_patch_versions (
      version_hash  TEXT        PRIMARY KEY,
      applied_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function isPatchVersionApplied(
  client: ClientBase,
  hash: string,
): Promise<boolean> {
  try {
    const res = await client.query(
      `SELECT 1 FROM schema_patch_versions WHERE version_hash = $1 LIMIT 1`,
      [hash],
    );
    return (res.rowCount ?? 0) > 0;
  } catch {
    return false;
  }
}

async function recordPatchVersion(
  client: ClientBase,
  hash: string,
): Promise<void> {
  await client.query(
    `INSERT INTO schema_patch_versions (version_hash) VALUES ($1) ON CONFLICT DO NOTHING`,
    [hash],
  );
}

/**
 * Self-healing column reconciler for critical tables.
 *
 * Why this exists: `CREATE TABLE IF NOT EXISTS` silently skips when the table
 * already exists, so any column added to the canonical CREATE statement AFTER
 * the table first materialized never appears — and a hash-gated patch that was
 * recorded after partial failures never retries. This reconciler runs UN-GATED
 * on every boot and converges critical tables to their canonical column set
 * with cheap idempotent `ADD COLUMN IF NOT EXISTS` statements (~no-ops when
 * the schema is already correct).
 *
 * Columns are added WITHOUT NOT NULL so reconciliation can never fail on
 * populated tables; the canonical CREATE keeps full constraints for fresh
 * installs. PK/FK identity columns are deliberately excluded — if those are
 * missing the table is unusable and needs human attention, not auto-repair.
 *
 * Failures here are logged as ERRORS (never swallowed silently).
 */
async function reconcileCriticalTableColumns(client: ClientBase): Promise<void> {
  // Ensure paid_jobs exists — it is defined only in the inline _ddl batch and
  // not in any .sql migration file, so a DB restored from a pre-deployment
  // snapshot will be missing it. The reconciler below only adds columns to
  // existing tables, so create the table here if absent.
  await client.query(`
    CREATE TABLE IF NOT EXISTS paid_jobs (
      id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id     UUID        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      user_id          UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      payment_id       UUID        NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
      job_type         TEXT        NOT NULL,
      status           TEXT        NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued','processing','running','complete','failed')),
      idempotency_key  TEXT        NOT NULL,
      credits_charged  INTEGER     NOT NULL DEFAULT 0,
      payment_reference TEXT,
      input            JSONB       NOT NULL,
      result           JSONB,
      result_hash      TEXT,
      attempts         INTEGER     NOT NULL DEFAULT 0,
      max_attempts     INTEGER     NOT NULL DEFAULT 3,
      locked_at        TIMESTAMPTZ,
      locked_by        TEXT,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at       TIMESTAMPTZ,
      completed_at       TIMESTAMPTZ,
      failed_at        TIMESTAMPTZ,
      error            TEXT,
      limits           JSONB       NOT NULL DEFAULT '{}'::jsonb,
      UNIQUE (payment_id),
      UNIQUE (idempotency_key)
    )
  `).catch((err: any) => {
    console.error(`[DB] RECONCILE FAILURE: could not ensure paid_jobs table — ${String(err?.message || err).slice(0, 140)}`);
  });

  const critical: Record<string, string[]> = {
    citation_ledger: [
      `source_type TEXT`,
      `position INT`,
      `mentioned BOOLEAN DEFAULT FALSE`,
      `cited BOOLEAN DEFAULT FALSE`,
      `context TEXT`,
      `sentiment TEXT`,
      `confidence NUMERIC(4,3)`,
      `model TEXT`,
      `raw_evidence TEXT`,
      `extracted_signal JSONB DEFAULT '{}'`,
      `evidence_hash TEXT`,
      `ledger_hash TEXT`,
      `created_at TIMESTAMPTZ DEFAULT NOW()`,
      `author_id TEXT`,
      `publisher_id TEXT`,
    ],
    // json_ld_entities columns that may be added in future patches.
    // PK, FK, and NOT NULL identity columns are intentionally excluded.
    json_ld_entities: [
      `entity_id TEXT`,
      `entity_types TEXT[] DEFAULT '{}'`,
      `name TEXT`,
      `is_in_graph BOOLEAN DEFAULT FALSE`,
      `graph_id TEXT`,
      `extraction_method TEXT DEFAULT 'playwright+manual'`,
      `confidence_score NUMERIC(4,3) DEFAULT 1.000`,
      `has_valid_context BOOLEAN DEFAULT TRUE`,
      `evidence_hash TEXT`,
      `content_hash TEXT`,
      `extracted_at TIMESTAMPTZ DEFAULT NOW()`,
    ],
    // notifications columns that may be added in future patches. The
    // `reference_id` column is queried by listNotificationsForUser() and was
    // added via a hash-gated ALTER; if that patch was recorded before the
    // column materialized, the notifications endpoint 500s. Reconciling here
    // (ungated, every boot) converges the table so the endpoint recovers.
    // `type` is expected by verifyCriticalSchema() and brandIntegrityService.
    notifications: [
      `reference_id TEXT`,
      `type VARCHAR(80)`,
      `is_read BOOLEAN NOT NULL DEFAULT FALSE`,
      `read_at TIMESTAMPTZ`,
      `metadata JSONB`,
    ],
  };

  for (const [table, columns] of Object.entries(critical)) {
    const exists = await client.query(`SELECT to_regclass($1) AS reg`, [`public.${table}`]);
    if (!exists.rows[0]?.reg) continue; // fresh install: canonical CREATE handles it
    let repaired = 0;
    for (const colDef of columns) {
      try {
        // Use pg-format to safely quote the table identifier and insert the
        // column definition as a raw SQL fragment.
        const addSql = format('ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS %s', 'public', table, colDef);
        await client.query(addSql);
        repaired++;
      } catch (err: any) {
        console.error(
          `[DB] RECONCILE FAILURE on ${table}: could not ensure column "${colDef}" — ${String(err?.message || err).slice(0, 140)}`,
        );
      }
    }
    if (repaired === columns.length) {
      console.log(`[DB] Reconciler: ${table} converged (${columns.length} columns verified)`);
    }
  }
}

async function ensureProbeLabTables(client: ClientBase): Promise<void> {
  const statements: string[] = [
    `CREATE TABLE IF NOT EXISTS probe_lab_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
      organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
      mode TEXT NOT NULL,
      probe_type TEXT NOT NULL,
      original_prompt_encrypted TEXT,
      normalized_prompt TEXT NOT NULL,
      normalization_version TEXT NOT NULL,
      model_provider TEXT NOT NULL,
      model_name TEXT NOT NULL,
      model_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      leakage_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
      why_this_model_was_selected TEXT NOT NULL,
      benchmark_eligible BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (benchmark_eligible = FALSE),
      CHECK (mode IN ('STANDARD_AUDIT', 'LLM_PROBE_LAB')),
      CHECK (probe_type IN ('BLIND_DISCOVERY', 'ASSISTED_EVALUATION', 'USER_SCENARIO'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_probe_lab_runs_user_created ON probe_lab_runs(user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_probe_lab_runs_workspace_created ON probe_lab_runs(workspace_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_probe_lab_runs_probe_type ON probe_lab_runs(probe_type, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS probe_lab_results (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      probe_run_id UUID NOT NULL REFERENCES probe_lab_runs(id) ON DELETE CASCADE,
      response_text TEXT NOT NULL,
      mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
      citations JSONB NOT NULL DEFAULT '[]'::jsonb,
      rank_position INTEGER,
      visibility_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
      benchmark_eligible BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (benchmark_eligible = FALSE)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_probe_lab_results_run_created ON probe_lab_results(probe_run_id, created_at DESC)`,
  ];

  for (const statement of statements) {
    await client.query(statement);
  }
}
// ─────────────────────────────────────────────────────────────────────────────

function assertLegacySnapshotRetired(): void {
  const blockedFiles = [
    resolve(__dirname, "../migrations/000_full_schema.sql"),
    resolve(__dirname, "../../db/migrations/000_full_schema.sql"),
    resolve(__dirname, "../../db/schema.sql"),
  ];

  const activeLegacy = blockedFiles.find((filePath) => existsSync(filePath));
  if (activeLegacy) {
    throw new Error(
      `Blocked legacy migration snapshot detected: ${activeLegacy}. Rename to *.RETIRED.sql and keep additive migrations only.`,
    );
  }
}

/** Create a direct PostgreSQL connection for migrations (bypasses PgBouncer pooling).
 *  Migrations must use direct connections because:
 *  1. PgBouncer transaction mode recycles connections between transactions
 *  2. Long-running ALTER TABLE operations need session-level durability
 *  3. Initial schema bootstrap must complete atomically
 */
/**
 * Run one schema-patch statement inside a SAVEPOINT.
 *
 * The patch loops in runMigrations() all run inside one BEGIN/COMMIT. Without
 * a savepoint, the first statement that fails puts the transaction into the
 * aborted state: every later statement then fails with "current transaction
 * is aborted", and the final COMMIT silently becomes a ROLLBACK. One bad
 * statement therefore discarded every schema patch on every boot.
 * Rolling back to the savepoint keeps the failure non-fatal, as intended.
 */
export async function queryInSavepoint(client: pg.Client, sql: string): Promise<void> {
  await client.query('SAVEPOINT aivis_patch_stmt');
  try {
    await client.query(sql);
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT aivis_patch_stmt');
    throw err;
  }
  await client.query('RELEASE SAVEPOINT aivis_patch_stmt');
}

/**
 * Apply statements one by one (each in a savepoint), re-running the failures
 * while a pass still makes progress, so dependency-ordered DDL converges.
 * Returns the statements that still fail. Never throws for a statement error.
 */
export async function applyStatementsUntilStable(
  client: pg.Client,
  statements: string[],
  label: string,
  maxPasses = 5,
): Promise<string[]> {
  let pending = statements;
  let lastErrors: string[] = [];
  for (let pass = 1; pending.length > 0 && pass <= maxPasses; pass++) {
    const failed: string[] = [];
    const errors: string[] = [];
    for (const stmt of pending) {
      try {
        await queryInSavepoint(client, stmt);
      } catch (stmtErr: any) {
        failed.push(stmt);
        errors.push(String(stmtErr?.message || stmtErr));
      }
    }
    console.log(`[DB] ${label} pass ${pass}: ${pending.length - failed.length} applied, ${failed.length} pending`);
    const stalled = failed.length === pending.length;
    pending = failed;
    lastErrors = errors;
    if (stalled) break;
  }
  pending.forEach((stmt, i) => {
    console.warn(
      `[DB] ${label} stmt still failing: ${stmt.replace(/\s+/g, ' ').slice(0, 100)}... | ${(lastErrors[i] || '').slice(0, 100)}`,
    );
  });
  return pending;
}

async function createMigrationClient(): Promise<pg.Client> {
  // Use DATABASE_DIRECT_URL if available (bypasses PgBouncer)
  // Fall back to DATABASE_URL for environments without separate pooler
  const directUrl = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL;
  if (!directUrl) {
    throw new Error('DATABASE_URL and DATABASE_DIRECT_URL are not configured');
  }

  const client = new PgClient({
    connectionString: normalizeDatabaseUrl(directUrl),
    // NOTE: statement_timeout is intentionally NOT set here. Some managed
    // proxies (PgBouncer, Supavisor, etc.) reject unknown startup parameters
    // and refuse the connection. The migration runner applies statement_timeout
    // and lock_timeout via SET LOCAL after BEGIN so the values are scoped to
    // the migration transaction and never leak through a pooled backend.
    connectionTimeoutMillis: 30_000,
    application_name: "aivis-migrations",
  });

  await client.connect();
  return client;
}

export async function runMigrations(): Promise<void> {
  if (migrationsRan || !dbConfigured) return;

  assertLegacySnapshotRetired();

  let client: pg.Client | null = null;
  const retriesFromEnv = Number(process.env.DB_MIGRATION_MAX_RETRIES || "");
  const maxRetries =
    Number.isFinite(retriesFromEnv) && retriesFromEnv > 0
      ? Math.floor(retriesFromEnv)
      : 3;
  let lastError: any;
  let freshBootstrapPatchPassDone = false;
  let bootstrapDeferredStatements: string[] = [];

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Use direct connection for migrations, not pooled connection
      client = await createMigrationClient();

      // CRITICAL: Acquire a Postgres advisory lock before running DDL.
      //
      // Multiple processes (web + workers × replicas) may execute migrations
      // during startup. Without coordination this can cause:
      //   - index creation races ("relation already exists")
      //   - constraint conflicts
      //   - inconsistent migration state
      //
      // Use pg_advisory_xact_lock because it is transaction-scoped and
      // automatically released at COMMIT/ROLLBACK. This is compatible with
      // PgBouncer transaction-mode pooling.
      //
      // Do NOT use pg_advisory_lock / pg_try_advisory_lock here. Those are
      // session-scoped locks. PgBouncer may assign different backend connections
      // between statements, making ownership and release unsafe.
      //
      // IMPORTANT: the lock acquisition and migration DDL must execute inside
      // the same database transaction. We open an explicit BEGIN below and
      // COMMIT at the end, so the lock holds for the entire migration.
      const lockKey = 0x41495649; // 'AIVI' in ASCII
      await client.query('BEGIN');
      let txCommitted = false;
      try {
        // Apply transaction-scoped timeouts via SET LOCAL so they never leak
        // through a pooled backend after COMMIT/ROLLBACK. These are NOT set in
        // the pg.Client startup config because some managed proxies (PgBouncer,
        // Supavisor, etc.) reject unknown startup parameters and refuse the
        // connection. lock_timeout bounds how long pg_advisory_xact_lock can
        // block waiting for another runner; statement_timeout bounds individual
        // DDL statements inside the migration transaction.
        await client.query("SET LOCAL lock_timeout = '60s'");
        await client.query("SET LOCAL statement_timeout = '180s'");

        await client.query(`SELECT pg_advisory_xact_lock($1)`, [lockKey]);

        // Check if core tables already exist
        const coreTablesExist = await checkDatabaseInitialized(client);
        if (coreTablesExist) {
          // Tables exist, but we still need to run idempotent ALTER/CREATE statements
          // to ensure newer columns and tables added after initial deployment are present.
          // Each statement runs independently so one failure doesn't block the rest.
          {
            const patchStatements = [
              `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
              `ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS raw_url TEXT`,
              `ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS url_hash TEXT`,
              `ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'fresh'`,
              `ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`,
              `ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS last_accessed_at TIMESTAMPTZ`,
              `ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS invalidated_at TIMESTAMPTZ`,
              `ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS hit_count INTEGER DEFAULT 0`,
              `UPDATE analysis_cache SET raw_url = COALESCE(raw_url, url) WHERE raw_url IS NULL`,
              `UPDATE analysis_cache SET url_hash = encode(digest(COALESCE(url, raw_url), 'sha256'), 'hex') WHERE url_hash IS NULL AND COALESCE(url, raw_url) IS NOT NULL`,
              `UPDATE analysis_cache SET analyzed_at = COALESCE(analyzed_at, created_at, NOW()) WHERE analyzed_at IS NULL`,
              `UPDATE analysis_cache SET expires_at = COALESCE(expires_at, analyzed_at + INTERVAL '7 days', NOW() + INTERVAL '7 days') WHERE expires_at IS NULL`,
              `UPDATE analysis_cache SET status = CASE
               WHEN invalidated_at IS NOT NULL THEN 'invalidated'
               WHEN expires_at <= NOW() THEN 'expired'
               WHEN analyzed_at <= NOW() - INTERVAL '1 day' THEN 'stale'
               ELSE COALESCE(status, 'fresh')
             END`,
              // Guarded NOT NULL enforcement moved below: ALTER ... SET NOT NULL is only applied
              // when the table contains no NULLs for the column to avoid partial migration failures.
              `ALTER TABLE analysis_cache ALTER COLUMN hit_count SET DEFAULT 0`,
              `ALTER TABLE analysis_cache ALTER COLUMN hit_count SET NOT NULL`,
              `ALTER TABLE analysis_cache DROP CONSTRAINT IF EXISTS analysis_cache_url_key`,
              `ALTER TABLE analysis_cache DROP CONSTRAINT IF EXISTS unique_url_hash`,
              `ALTER TABLE analysis_cache DROP CONSTRAINT IF EXISTS analysis_cache_status_check`,
              `ALTER TABLE analysis_cache ADD CONSTRAINT analysis_cache_status_check CHECK (status IN ('fresh', 'stale', 'expired', 'invalidated', 'revalidated'))`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_analysis_cache_url_hash_unique ON analysis_cache(url_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_analysis_cache_url_hash ON analysis_cache(url_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_analysis_cache_status_expires ON analysis_cache(status, expires_at)`,
              `ALTER TABLE analysis_cache DROP COLUMN IF EXISTS analyzed_at_timestamp`,
              `CREATE TABLE IF NOT EXISTS extraction_cache (
              url_hash CHAR(64) PRIMARY KEY,
              url TEXT NOT NULL,
              data JSONB NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              CONSTRAINT chk_extraction_cache_url_hash_format CHECK (url_hash ~ '^[0-9a-f]{64}$')
            )`,
              `CREATE INDEX IF NOT EXISTS idx_extraction_created_at ON extraction_cache(created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS prompt_citation_monitor_runs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              tested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              platform TEXT NOT NULL,
              prompt TEXT NOT NULL,
              intent_type TEXT NOT NULL CHECK (intent_type IN ('definition', 'how-to', 'comparison', 'problem')),
              target_page_url TEXT NOT NULL,
              expected_phrase TEXT NOT NULL,
              brand_mentioned BOOLEAN NOT NULL DEFAULT FALSE,
              concept_used BOOLEAN NOT NULL DEFAULT FALSE,
              exact_output_snippet TEXT,
              phrasing_match_score SMALLINT NOT NULL CHECK (phrasing_match_score BETWEEN 0 AND 5),
              citation_type TEXT NOT NULL CHECK (citation_type IN ('direct', 'partial', 'none')),
              position_in_answer TEXT NOT NULL CHECK (position_in_answer IN ('top', 'mid', 'bottom', 'none')),
              competing_sources_mentioned TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
              notes TEXT,
              action_taken TEXT,
              next_test_date DATE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_prompt_monitor_user_tested_at ON prompt_citation_monitor_runs(user_id, tested_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_prompt_monitor_user_platform ON prompt_citation_monitor_runs(user_id, platform)`,
              `CREATE INDEX IF NOT EXISTS idx_prompt_monitor_user_intent ON prompt_citation_monitor_runs(user_id, intent_type)`,
              `CREATE INDEX IF NOT EXISTS idx_prompt_monitor_next_test ON prompt_citation_monitor_runs(user_id, next_test_date) WHERE next_test_date IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS prompt_phrase_stability (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              phrase TEXT NOT NULL,
              first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              platforms_seen_on TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
              frequency_count INTEGER NOT NULL DEFAULT 0,
              variation_count INTEGER NOT NULL DEFAULT 0,
              stability_score NUMERIC(6,4) NOT NULL DEFAULT 0 CHECK (stability_score >= 0 AND stability_score <= 1),
              best_match_score SMALLINT NOT NULL DEFAULT 0 CHECK (best_match_score BETWEEN 0 AND 5),
              UNIQUE (user_id, phrase)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_phrase_stability_user_score ON prompt_phrase_stability(user_id, stability_score DESC, frequency_count DESC)`,
              `DROP INDEX IF EXISTS idx_user_sessions_token`,
              `ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS session_token_hash VARCHAR(128)`,
              `ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS session_token_last4 VARCHAR(4)`,
              `ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ`,
              `ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ DEFAULT NOW()`,
              `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_sessions' AND column_name = 'session_token') THEN EXECUTE $q$UPDATE user_sessions SET session_token_hash = encode(digest(session_token, 'sha256'), 'hex') WHERE session_token_hash IS NULL AND session_token IS NOT NULL$q$; END IF; END $$`,
              `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_sessions' AND column_name = 'session_token') THEN EXECUTE $q$UPDATE user_sessions SET session_token_last4 = RIGHT(session_token, 4) WHERE session_token_last4 IS NULL AND session_token IS NOT NULL$q$; END IF; END $$`,
              `ALTER TABLE user_sessions ALTER COLUMN session_token_hash SET NOT NULL`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_user_sessions_token_hash ON user_sessions(session_token_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_user_sessions_active ON user_sessions(user_id, revoked_at, expires_at DESC)`,
              `ALTER TABLE usage_daily ADD COLUMN IF NOT EXISTS scan_units NUMERIC(12,2) NOT NULL DEFAULT 1`,
              `ALTER TABLE usage_daily ADD COLUMN IF NOT EXISTS compute_units INTEGER NOT NULL DEFAULT 0`,
              `ALTER TABLE usage_daily ADD COLUMN IF NOT EXISTS entities_extracted INTEGER NOT NULL DEFAULT 0`,
              `ALTER TABLE usage_daily ADD COLUMN IF NOT EXISTS citations_generated INTEGER NOT NULL DEFAULT 0`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS stripe_last_event_id VARCHAR(255)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_last_event_id ON payments(stripe_last_event_id) WHERE stripe_last_event_id IS NOT NULL`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS normalized_url TEXT`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS run_group_id UUID DEFAULT gen_random_uuid()`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS prior_run_id UUID REFERENCES audits(id) ON DELETE SET NULL`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS snapshot_kind VARCHAR(20) DEFAULT 'snapshot'`,
              `UPDATE audits SET normalized_url = COALESCE(normalized_url, url) WHERE normalized_url IS NULL`,
              `UPDATE audits SET run_group_id = COALESCE(run_group_id, gen_random_uuid()) WHERE run_group_id IS NULL`,
              `UPDATE audits SET snapshot_kind = COALESCE(snapshot_kind, CASE WHEN prior_run_id IS NULL THEN 'snapshot' ELSE 'delta' END) WHERE snapshot_kind IS NULL`,
              `ALTER TABLE audits ALTER COLUMN run_group_id SET NOT NULL`,
              `ALTER TABLE audits ALTER COLUMN snapshot_kind SET NOT NULL`,
              `ALTER TABLE audits DROP CONSTRAINT IF EXISTS audits_snapshot_kind_check`,
              `ALTER TABLE audits ADD CONSTRAINT audits_snapshot_kind_check CHECK (snapshot_kind IN ('snapshot', 'delta'))`,
              `CREATE INDEX IF NOT EXISTS idx_audits_normalized_url_created ON audits(normalized_url, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_audits_run_group_created ON audits(run_group_id, created_at DESC)`,
              // ── Workspace infrastructure (may be missing if initial DDL batch failed partway) ──
              `CREATE TABLE IF NOT EXISTS organizations (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              name TEXT NOT NULL,
              slug VARCHAR(60) NOT NULL,
              owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              is_personal BOOLEAN NOT NULL DEFAULT FALSE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (owner_user_id, slug)
            )`,
              `CREATE TABLE IF NOT EXISTS workspaces (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
              name TEXT NOT NULL,
              slug VARCHAR(60) NOT NULL DEFAULT 'default',
              created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              is_default BOOLEAN NOT NULL DEFAULT FALSE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (organization_id, slug)
            )`,
              // Backfill: workspaces created before organization_id was added to the schema
              `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE`,
              `CREATE TABLE IF NOT EXISTS workspace_members (
              workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              role VARCHAR(20) NOT NULL DEFAULT 'member',
              joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              PRIMARY KEY (workspace_id, user_id)
            )`,
              `CREATE TABLE IF NOT EXISTS workspace_invites (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
              email TEXT NOT NULL,
              role VARCHAR(20) NOT NULL DEFAULT 'member',
              token TEXT UNIQUE NOT NULL,
              expires_at TIMESTAMPTZ NOT NULL,
              invited_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              accepted_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `ALTER TABLE workspace_invites ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES users(id) ON DELETE CASCADE`,
              `CREATE TABLE IF NOT EXISTS workspace_sites (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
              domain TEXT NOT NULL,
              label TEXT,
              created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (workspace_id, domain)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_workspace_sites_workspace ON workspace_sites(workspace_id)`,
              `CREATE INDEX IF NOT EXISTS idx_workspace_invites_token ON workspace_invites(token)`,
              `CREATE INDEX IF NOT EXISTS idx_workspace_invites_workspace ON workspace_invites(workspace_id)`,
              `CREATE TABLE IF NOT EXISTS public_report_links (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_id UUID NOT NULL UNIQUE REFERENCES audits(id) ON DELETE CASCADE,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
              slug VARCHAR(140) NOT NULL UNIQUE,
              share_message TEXT,
              public_token TEXT NOT NULL,
              expires_at TIMESTAMPTZ NOT NULL,
              is_active BOOLEAN NOT NULL DEFAULT TRUE,
              last_accessed_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS share_message TEXT`,
              `ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS entity_name TEXT`,
              `ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS report_title TEXT`,
              `ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS report_summary TEXT`,
              `ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS headline TEXT`,
              `ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS visibility_score INTEGER`,
              `ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS snapshot_json JSONB`,
              `CREATE INDEX IF NOT EXISTS idx_public_report_links_slug ON public_report_links(slug)`,
              `CREATE INDEX IF NOT EXISTS idx_public_report_links_workspace ON public_report_links(workspace_id)`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS tier_at_analysis VARCHAR(40)`,
              `CREATE TABLE IF NOT EXISTS github_app_installations (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id VARCHAR(255) NOT NULL,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
              installation_id INTEGER NOT NULL UNIQUE,
              account_login VARCHAR(255) NOT NULL,
              account_type VARCHAR(20) NOT NULL DEFAULT 'User',
              permissions JSONB NOT NULL DEFAULT '{}',
              repo_selection VARCHAR(20) NOT NULL DEFAULT 'all',
              suspended_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_github_app_inst_user ON github_app_installations(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_github_app_inst_workspace ON github_app_installations(workspace_id)`,
              `CREATE INDEX IF NOT EXISTS idx_github_app_inst_id ON github_app_installations(installation_id)`,
              `CREATE TABLE IF NOT EXISTS workspace_activity_log (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
              user_id UUID REFERENCES users(id) ON DELETE SET NULL,
              type VARCHAR(80) NOT NULL,
              metadata JSONB NOT NULL DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_workspace_activity_ws ON workspace_activity_log(workspace_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_workspace_activity_user ON workspace_activity_log(user_id, created_at DESC)`,
              // ── Support tickets (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS support_tickets (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              ticket_number VARCHAR(16) NOT NULL UNIQUE,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              subject VARCHAR(200) NOT NULL,
              category VARCHAR(32) NOT NULL DEFAULT 'general',
              priority VARCHAR(16) NOT NULL DEFAULT 'normal',
              status VARCHAR(32) NOT NULL DEFAULT 'open',
              description TEXT NOT NULL,
              metadata JSONB DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              resolved_at TIMESTAMPTZ
            )`,
              `CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status)`,
              `CREATE INDEX IF NOT EXISTS idx_support_tickets_number ON support_tickets(ticket_number)`,
              `CREATE TABLE IF NOT EXISTS support_ticket_messages (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
              sender_type VARCHAR(16) NOT NULL DEFAULT 'user',
              sender_id UUID,
              message TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON support_ticket_messages(ticket_id)`,
              // ── audits columns for MCP queue processor ──
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'completed'`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
              `CREATE INDEX IF NOT EXISTS idx_audits_status ON audits(status) WHERE status = 'queued'`,
              // ── Registry Memory: drift score tracking ──
              `ALTER TABLE drift_scores ADD COLUMN IF NOT EXISTS drift_delta NUMERIC`,
              // ── Incremental audit page hashes ──
              `CREATE TABLE IF NOT EXISTS audit_page_hashes (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              domain TEXT NOT NULL,
              path TEXT NOT NULL,
              content_hash VARCHAR(64) NOT NULL,
              change_count INTEGER NOT NULL DEFAULT 0,
              last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              last_changed_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (domain, path)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_audit_page_hashes_domain ON audit_page_hashes(domain)`,
              // ── Self-healing loop state ──
              `CREATE TABLE IF NOT EXISTS self_healing_preferences (
              user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
              mode VARCHAR(20) NOT NULL DEFAULT 'manual',
              enabled BOOLEAN NOT NULL DEFAULT TRUE,
              drop_threshold NUMERIC(6,2) NOT NULL DEFAULT 10,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE TABLE IF NOT EXISTS self_healing_events (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              domain TEXT NOT NULL,
              before_score NUMERIC(6,2) NOT NULL,
              after_score NUMERIC(6,2) NOT NULL,
              score_drop NUMERIC(6,2) NOT NULL,
              mention_drop NUMERIC(6,4) NOT NULL DEFAULT 0,
              mode VARCHAR(20) NOT NULL,
              status VARCHAR(30) NOT NULL,
              confidence NUMERIC(5,4) NOT NULL DEFAULT 0,
              reason TEXT,
              fix_plan JSONB NOT NULL DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_self_healing_events_user_time ON self_healing_events(user_id, created_at DESC)`,
              // ── Agency portfolio control system ──
              `CREATE TABLE IF NOT EXISTS portfolio_projects (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
              owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              organization_name TEXT NOT NULL,
              domain TEXT NOT NULL,
              plan VARCHAR(20) NOT NULL DEFAULT 'observer',
              status VARCHAR(20) NOT NULL DEFAULT 'active',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(workspace_id, domain)
            )`,
              `ALTER TABLE portfolio_projects ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
              `UPDATE portfolio_projects p
                SET workspace_id = (
                  SELECT wm.workspace_id
                    FROM workspace_members wm
                   WHERE wm.user_id = p.owner_user_id
                   ORDER BY CASE WHEN wm.role = 'owner' THEN 0 ELSE 1 END, wm.joined_at ASC
                   LIMIT 1
                )
              WHERE p.workspace_id IS NULL`,
              `CREATE INDEX IF NOT EXISTS idx_portfolio_projects_owner ON portfolio_projects(owner_user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_portfolio_projects_workspace ON portfolio_projects(workspace_id, created_at DESC)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_portfolio_projects_workspace_domain ON portfolio_projects(workspace_id, domain) WHERE workspace_id IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS portfolio_agents (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              project_id UUID NOT NULL REFERENCES portfolio_projects(id) ON DELETE CASCADE,
              agent_type VARCHAR(40) NOT NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'active',
              config JSONB NOT NULL DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(project_id, agent_type)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_portfolio_agents_project ON portfolio_agents(project_id)`,
              `CREATE TABLE IF NOT EXISTS portfolio_tasks (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              project_id UUID NOT NULL REFERENCES portfolio_projects(id) ON DELETE CASCADE,
              workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
              owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              issue TEXT NOT NULL,
              impact TEXT,
              priority VARCHAR(10) NOT NULL DEFAULT 'medium',
              auto_fixable BOOLEAN NOT NULL DEFAULT FALSE,
              status VARCHAR(20) NOT NULL DEFAULT 'open',
              payload JSONB NOT NULL DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `ALTER TABLE portfolio_tasks ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
              `UPDATE portfolio_tasks t
                SET workspace_id = p.workspace_id
               FROM portfolio_projects p
              WHERE t.workspace_id IS NULL
                AND t.project_id = p.id`,
              `CREATE INDEX IF NOT EXISTS idx_portfolio_tasks_owner ON portfolio_tasks(owner_user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_portfolio_tasks_workspace ON portfolio_tasks(workspace_id, created_at DESC)`,
              // ── Scans workspace migration (late addition to workspace infrastructure) ──
              `DO $$
              BEGIN
                IF NOT EXISTS (
                  SELECT 1
                  FROM pg_constraint
                  WHERE conname = 'scans_workspace_id_fkey'
                    AND conrelid = 'scans'::regclass
                ) THEN
                  ALTER TABLE scans ADD CONSTRAINT scans_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
                END IF;
              END
              $$`,
              `UPDATE scans s SET workspace_id = a.workspace_id FROM audits a WHERE s.audit_id = a.id AND s.workspace_id IS NULL`,
              // ── Product-led growth engine ──
              `CREATE TABLE IF NOT EXISTS growth_leads (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              domain TEXT NOT NULL,
              source VARCHAR(40) NOT NULL DEFAULT 'manual',
              status VARCHAR(20) NOT NULL DEFAULT 'queued',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(owner_user_id, domain)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_growth_leads_owner ON growth_leads(owner_user_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS growth_referrals (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              referral_code VARCHAR(100) NOT NULL,
              converted_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              bonus_credits NUMERIC(12,2) NOT NULL DEFAULT 5,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(owner_user_id, referral_code, converted_user_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_growth_referrals_owner ON growth_referrals(owner_user_id, created_at DESC)`,
              // ── Agent task queue ──
              `CREATE TABLE IF NOT EXISTS agent_tasks (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              task_type VARCHAR(40) NOT NULL,
              payload JSONB NOT NULL DEFAULT '{}',
              status VARCHAR(20) NOT NULL DEFAULT 'pending',
              result JSONB,
              error TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              started_at TIMESTAMPTZ,
              completed_at TIMESTAMPTZ
            )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_tasks_user ON agent_tasks(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_tasks_status ON agent_tasks(status) WHERE status = 'pending'`,
              // ── Niche Discovery Jobs (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS niche_discovery_jobs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              workspace_id UUID NOT NULL,
              query TEXT NOT NULL,
              location TEXT NOT NULL DEFAULT '',
              status VARCHAR(20) NOT NULL DEFAULT 'pending',
              discovered_urls JSONB DEFAULT '[]'::jsonb,
              scheduled_count INTEGER DEFAULT 0,
              audited_count INTEGER DEFAULT 0,
              error TEXT,
              created_at TIMESTAMPTZ DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_niche_discovery_user ON niche_discovery_jobs(user_id)`,
              // ── Auto Score Fix Jobs (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS auto_score_fix_jobs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
              audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
              target_url TEXT NOT NULL,
              vcs_provider VARCHAR(20) NOT NULL DEFAULT 'github',
              repo_owner TEXT NOT NULL,
              repo_name TEXT NOT NULL,
              repo_branch TEXT NOT NULL DEFAULT 'main',
              status VARCHAR(30) NOT NULL DEFAULT 'pending',
              credits_spent NUMERIC(12,2) NOT NULL DEFAULT 10,
              pr_number INTEGER,
              pr_url TEXT,
              pr_title TEXT,
              pr_body TEXT,
              fix_plan JSONB,
              evidence_snapshot JSONB,
              codegen_model_choice VARCHAR(48),
              error_message TEXT,
              implementation_duration_minutes INTEGER,
              checks_status VARCHAR(32) NOT NULL DEFAULT 'unknown',
              github_pr_merged_at TIMESTAMPTZ,
              rescan_status VARCHAR(24) NOT NULL DEFAULT 'not_scheduled',
              rescan_scheduled_for TIMESTAMPTZ,
              rescan_started_at TIMESTAMPTZ,
              rescan_completed_at TIMESTAMPTZ,
              rescan_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
              score_before NUMERIC(6,2),
              score_after NUMERIC(6,2),
              score_delta NUMERIC(6,2),
              screenshot_mode VARCHAR(8) NOT NULL DEFAULT 'auto',
              screenshot_capture_status VARCHAR(24) NOT NULL DEFAULT 'not_requested',
              screenshot_capture_error TEXT,
              before_screenshot_url TEXT,
              before_screenshot_captured_at TIMESTAMPTZ,
              after_screenshot_url TEXT,
              after_screenshot_captured_at TIMESTAMPTZ,
              expires_at TIMESTAMPTZ NOT NULL,
              approved_at TIMESTAMPTZ,
              rejected_at TIMESTAMPTZ,
              refund_processed_at TIMESTAMPTZ,
              refund_credits NUMERIC(12,2),
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_asf_jobs_user ON auto_score_fix_jobs(user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_asf_jobs_status ON auto_score_fix_jobs(status)`,
              `CREATE INDEX IF NOT EXISTS idx_asf_jobs_expires ON auto_score_fix_jobs(expires_at) WHERE status IN ('pending_approval', 'pending')`,
              `CREATE INDEX IF NOT EXISTS idx_asf_jobs_workspace ON auto_score_fix_jobs(workspace_id)`,
              `CREATE INDEX IF NOT EXISTS idx_asf_jobs_rescan_status ON auto_score_fix_jobs(rescan_status)`,
              // ── VCS Tokens (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS vcs_tokens (
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              provider VARCHAR(20) NOT NULL,
              encrypted_token TEXT NOT NULL,
              token_hint VARCHAR(12) NOT NULL,
              scopes TEXT[],
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              PRIMARY KEY(user_id, provider)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_vcs_tokens_user ON vcs_tokens(user_id)`,
              // ── OAuth 2.0 Tables (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS oauth_clients (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              client_id VARCHAR(64) NOT NULL UNIQUE,
              client_secret_hash VARCHAR(128) NOT NULL,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              name VARCHAR(120) NOT NULL,
              redirect_uris JSONB NOT NULL DEFAULT '[]',
              scopes JSONB NOT NULL DEFAULT '[]',
              enabled BOOLEAN NOT NULL DEFAULT TRUE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_oauth_clients_user ON oauth_clients(user_id)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_clients_client_id ON oauth_clients(client_id)`,
              `CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              code_hash VARCHAR(128) NOT NULL,
              client_id VARCHAR(64) NOT NULL,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              redirect_uri TEXT NOT NULL,
              scopes JSONB NOT NULL DEFAULT '[]',
              redeemed BOOLEAN NOT NULL DEFAULT FALSE,
              expires_at TIMESTAMPTZ NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_oauth_codes_hash ON oauth_authorization_codes(code_hash)`,
              `CREATE TABLE IF NOT EXISTS oauth_tokens (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              token_hash VARCHAR(128) NOT NULL,
              client_id VARCHAR(64) NOT NULL,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              scopes JSONB NOT NULL DEFAULT '[]',
              revoked BOOLEAN NOT NULL DEFAULT FALSE,
              expires_at TIMESTAMPTZ NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_oauth_tokens_hash ON oauth_tokens(token_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user ON oauth_tokens(user_id)`,
              // ── Visibility Snapshots (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS visibility_snapshots (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              prompt TEXT NOT NULL,
              engine VARCHAR(64) NOT NULL,
              brand_found BOOLEAN NOT NULL DEFAULT FALSE,
              position INT,
              cited_urls TEXT[],
              competitors TEXT[],
              sentiment VARCHAR(32),
              raw_text TEXT,
              captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_vs_engine_time ON visibility_snapshots(engine, captured_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_vs_brand_time ON visibility_snapshots(brand_found, captured_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_vs_captured ON visibility_snapshots(captured_at DESC)`,
              // ── Fixpack Status (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS fixpack_status (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
              fixpack_id VARCHAR(128) NOT NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'open',
              owner VARCHAR(255),
              started_at TIMESTAMPTZ,
              validated_at TIMESTAMPTZ,
              re_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
              blocked_at TIMESTAMPTZ,
              resolved_at TIMESTAMPTZ,
              reopened_at TIMESTAMPTZ,
              blocker_reason TEXT,
              lifecycle_state VARCHAR(32) NOT NULL DEFAULT 'opened',
              verification_status VARCHAR(24) NOT NULL DEFAULT 'not_requested',
              verification_notes TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(user_id, audit_id, fixpack_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_fixpack_status_user ON fixpack_status(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fixpack_status_audit ON fixpack_status(audit_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fixpack_status_lifecycle_state ON fixpack_status(lifecycle_state)`,
              `CREATE INDEX IF NOT EXISTS idx_fixpack_status_status ON fixpack_status(status)`,
              `CREATE INDEX IF NOT EXISTS idx_fixpack_status_verification_status ON fixpack_status(verification_status)`,
              // Extend fixpack_status with evidence-remediation tracking (BRAG evidence chain)
              `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS evidence_ids UUID[] DEFAULT '{}'::uuid[]`,
              `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS evidence_selectors JSONB DEFAULT '{}'::jsonb`,
              `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS remediation_outcome VARCHAR(20) DEFAULT 'pending' CHECK (remediation_outcome IN ('pending','applied','verified','failed'))`,
              `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS remediation_verified_at TIMESTAMPTZ`,
              `CREATE INDEX IF NOT EXISTS idx_fixpack_status_remediation_outcome ON fixpack_status(remediation_outcome)`,
              // Extend audit_evidence with remediation tracking
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS remediation_id UUID REFERENCES fixpack_status(id) ON DELETE SET NULL`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS remediation_status VARCHAR(20) DEFAULT 'awaiting_fix' CHECK (remediation_status IN ('awaiting_fix','fixed','not_fixed'))`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS post_fix_check_date TIMESTAMPTZ`,
              `CREATE INDEX IF NOT EXISTS idx_audit_evidence_remediation ON audit_evidence(remediation_id, remediation_status)`,
              // ── Phase 3: Score Decay & Persistence (longitudinal tracking moat) ──
              `CREATE TABLE IF NOT EXISTS score_trends (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_id TEXT REFERENCES entities(id) ON DELETE CASCADE,
              date DATE NOT NULL,
              score_0_100 INT NOT NULL,
              category_scores JSONB NOT NULL DEFAULT '{}',
              trend_basis VARCHAR(16) NOT NULL DEFAULT 'audit' CHECK (trend_basis IN ('audit','interpolated','forecasted')),
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_score_trends_entity_date ON score_trends(entity_id, date, trend_basis)`,
              `CREATE INDEX IF NOT EXISTS idx_score_trends_entity_created ON score_trends(entity_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS decay_forecasts (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_id TEXT REFERENCES entities(id) ON DELETE CASCADE,
              forecast_date DATE NOT NULL,
              predicted_score FLOAT NOT NULL,
              confidence FLOAT NOT NULL DEFAULT 0,
              decay_factors JSONB NOT NULL DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_decay_forecasts_entity_date ON decay_forecasts(entity_id, forecast_date DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_decay_forecasts_created ON decay_forecasts(created_at DESC)`,
              // ── GSC Intelligence Console (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS gsc_connections (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              google_account_email VARCHAR(320) NOT NULL,
              google_sub VARCHAR(255) NOT NULL,
              encrypted_refresh_token TEXT NOT NULL,
              encrypted_access_token TEXT NOT NULL,
              token_expires_at TIMESTAMPTZ,
              is_active BOOLEAN NOT NULL DEFAULT TRUE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(user_id, google_sub)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_connections_user ON gsc_connections(user_id)`,
              `CREATE TABLE IF NOT EXISTS gsc_properties (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              gsc_connection_id UUID NOT NULL REFERENCES gsc_connections(id) ON DELETE CASCADE,
              site_url TEXT NOT NULL,
              permission_level VARCHAR(40) NOT NULL DEFAULT 'siteUnverifiedUser',
              is_selected BOOLEAN NOT NULL DEFAULT FALSE,
              is_active BOOLEAN NOT NULL DEFAULT TRUE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(user_id, site_url)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_properties_user ON gsc_properties(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_properties_conn ON gsc_properties(gsc_connection_id)`,
              `CREATE TABLE IF NOT EXISTS gsc_snapshots (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              property_id UUID NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
              source_mode VARCHAR(20) NOT NULL DEFAULT 'snapshot',
              start_date DATE NOT NULL,
              end_date DATE NOT NULL,
              captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_snapshots_prop ON gsc_snapshots(property_id)`,
              `CREATE TABLE IF NOT EXISTS gsc_snapshots_pages (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              property_id UUID NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
              start_date DATE NOT NULL,
              end_date DATE NOT NULL,
              page TEXT NOT NULL,
              clicks DOUBLE PRECISION NOT NULL DEFAULT 0,
              impressions DOUBLE PRECISION NOT NULL DEFAULT 0,
              captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_snap_pages_prop ON gsc_snapshots_pages(property_id, start_date, end_date)`,
              `CREATE TABLE IF NOT EXISTS gsc_snapshots_queries (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              property_id UUID NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
              start_date DATE NOT NULL,
              end_date DATE NOT NULL,
              query TEXT NOT NULL,
              page TEXT NOT NULL,
              clicks DOUBLE PRECISION NOT NULL DEFAULT 0,
              impressions DOUBLE PRECISION NOT NULL DEFAULT 0,
              captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_snap_queries_prop ON gsc_snapshots_queries(property_id, start_date, end_date)`,
              `CREATE TABLE IF NOT EXISTS gsc_tool_runs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              property_id UUID NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
              tool_name VARCHAR(64) NOT NULL,
              source_mode VARCHAR(20) NOT NULL DEFAULT 'live_gsc',
              input_args JSONB NOT NULL DEFAULT '{}',
              output_summary JSONB NOT NULL DEFAULT '{}',
              executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_tool_runs_user ON gsc_tool_runs(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_tool_runs_prop ON gsc_tool_runs(property_id)`,
              `CREATE TABLE IF NOT EXISTS gsc_evidence_links (
              evidence_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              property_id UUID NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
              source_type VARCHAR(20) NOT NULL,
              source_ref TEXT NOT NULL,
              payload JSONB NOT NULL DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_evidence_user ON gsc_evidence_links(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_evidence_prop ON gsc_evidence_links(property_id)`,
              `CREATE TABLE IF NOT EXISTS gsc_snapshot_jobs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              property_id UUID NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
              status VARCHAR(20) NOT NULL DEFAULT 'pending',
              details JSONB,
              started_at TIMESTAMPTZ,
              finished_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_gsc_snapshot_jobs_user ON gsc_snapshot_jobs(user_id)`,
              // ── SSFR + Deterministic pipeline column reconciliation ──
              // These columns are required by the audit pipeline but were only
              // created inside the full DDL batch (which never runs after first deploy).
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS content_hash VARCHAR(64)`,
              `CREATE TABLE IF NOT EXISTS audit_evidence (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_run_id UUID,
              url TEXT,
              category VARCHAR(60),
              key VARCHAR(80),
              label VARCHAR(200),
              value_json JSONB,
              source VARCHAR(120),
              selector VARCHAR(255),
              attribute VARCHAR(120),
              status VARCHAR(20) NOT NULL DEFAULT 'present',
              confidence NUMERIC(3,2) DEFAULT 1.0,
              notes_json JSONB DEFAULT '[]'::jsonb,
              created_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS audit_id UUID`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS family VARCHAR(20)`,
              `ALTER TABLE audit_evidence ALTER COLUMN family TYPE TEXT`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS evidence_key TEXT`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS value JSONB DEFAULT '{}'`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'scraper'`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS confidence NUMERIC(5,2) DEFAULT 1.0`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS notes JSONB`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS evidence_id VARCHAR(20)`,
              `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS entity_id TEXT`,
              `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_evidence' AND column_name = 'category') THEN EXECUTE $q$ALTER TABLE audit_evidence ALTER COLUMN category DROP NOT NULL$q$; END IF; END $$`,
              `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_evidence' AND column_name = 'key') THEN EXECUTE $q$ALTER TABLE audit_evidence ALTER COLUMN key DROP NOT NULL$q$; END IF; END $$`,
              `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_evidence' AND column_name = 'label') THEN EXECUTE $q$ALTER TABLE audit_evidence ALTER COLUMN label DROP NOT NULL$q$; END IF; END $$`,
              `CREATE TABLE IF NOT EXISTS audit_rule_results (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_id UUID,
              rule_id VARCHAR(120) NOT NULL,
              family VARCHAR(20),
              passed BOOLEAN NOT NULL DEFAULT FALSE,
              weight NUMERIC(5,2) DEFAULT 1.0,
              score_contribution NUMERIC(5,2) DEFAULT 0,
              is_hard_blocker BOOLEAN NOT NULL DEFAULT FALSE,
              evidence_ids UUID[],
              explanation TEXT,
              created_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS audit_id UUID`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS family VARCHAR(20)`,
              `ALTER TABLE audit_rule_results ALTER COLUMN family TYPE TEXT`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS is_hard_blocker BOOLEAN NOT NULL DEFAULT FALSE`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS evidence_ids UUID[]`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS score_cap INTEGER`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS details JSONB`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS title TEXT`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS severity VARCHAR(12)`,
              `CREATE TABLE IF NOT EXISTS audit_score_snapshots (
              audit_id UUID PRIMARY KEY,
              user_id UUID NOT NULL,
              url TEXT NOT NULL,
              normalized_url TEXT NOT NULL,
              visibility_score NUMERIC(6,2) NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS prior_run_id UUID`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS workspace_id UUID`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS execution_class VARCHAR(40)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS information_gain VARCHAR(20)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS contradiction_status VARCHAR(20)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS blocker_count INTEGER NOT NULL DEFAULT 0`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS geo_signal_profile JSONB`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS contradiction_report JSONB`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS family_scores JSONB`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS final_score NUMERIC(6,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS score_cap INTEGER`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS score_version VARCHAR(20)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS framework_detected VARCHAR(60)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS crawlability_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS indexability_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS renderability_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS metadata_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS schema_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS entity_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS content_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS citation_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS trust_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS consensus_score NUMERIC(8,6)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS divergence_index NUMERIC(8,6)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS agreement_label VARCHAR(20)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS per_model_scores JSONB`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS scored_at TIMESTAMPTZ`,
              `DO $$ BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'fk_audit_score_snapshots_audit_id'
              ) THEN
                ALTER TABLE audit_score_snapshots
                  ADD CONSTRAINT fk_audit_score_snapshots_audit_id
                  FOREIGN KEY (audit_id) REFERENCES audits(id) ON DELETE CASCADE NOT VALID;
              END IF;
            END $$`,
              `CREATE OR REPLACE FUNCTION enforce_audit_score_snapshot_ownership()
             RETURNS trigger AS $$
             DECLARE
               audit_owner UUID;
               audit_workspace UUID;
             BEGIN
               SELECT a.user_id, a.workspace_id
                 INTO audit_owner, audit_workspace
                 FROM audits a
                WHERE a.id = NEW.audit_id;

               IF audit_owner IS NULL THEN
                 RAISE EXCEPTION 'audit % not found for score snapshot', NEW.audit_id;
               END IF;

               IF NEW.user_id IS DISTINCT FROM audit_owner THEN
                 RAISE EXCEPTION 'score snapshot owner mismatch for audit %', NEW.audit_id;
               END IF;

               IF NEW.workspace_id IS NULL THEN
                 NEW.workspace_id := audit_workspace;
               ELSIF NEW.workspace_id IS DISTINCT FROM audit_workspace THEN
                 RAISE EXCEPTION 'score snapshot workspace mismatch for audit %', NEW.audit_id;
               END IF;

               RETURN NEW;
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_enforce_audit_score_snapshot_ownership ON audit_score_snapshots`,
              `CREATE TRIGGER trg_enforce_audit_score_snapshot_ownership
             BEFORE INSERT OR UPDATE OF audit_id, user_id, workspace_id
             ON audit_score_snapshots
             FOR EACH ROW
             EXECUTE FUNCTION enforce_audit_score_snapshot_ownership()`,

              // ── Ensure audit_score_snapshots has pkey (may be missing after restore) ──
              // Dedup first: keep the row with the latest created_at per audit_id before
              // adding the constraint to avoid "could not create unique index" failures.
              `DO $$ BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'audit_score_snapshots'::regclass AND contype = 'p'
              ) THEN
                -- Remove duplicate audit_id rows (keep the newest by created_at, then ctid)
                DELETE FROM audit_score_snapshots a
                  USING audit_score_snapshots b
                  WHERE a.audit_id = b.audit_id
                    AND (a.created_at < b.created_at
                         OR (a.created_at = b.created_at AND a.ctid < b.ctid));
                ALTER TABLE audit_score_snapshots ADD PRIMARY KEY (audit_id);
              END IF;
            END $$`,
              // ── V1 Infrastructure Tables (projects, issues, fixes, PRs) ──
              `CREATE TABLE IF NOT EXISTS v1_projects (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              org_id UUID NOT NULL,
              domain TEXT NOT NULL,
              repo_owner TEXT,
              repo_name TEXT,
              repo_installation_id TEXT,
              auto_scan_enabled BOOLEAN NOT NULL DEFAULT FALSE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `ALTER TABLE v1_projects ADD COLUMN IF NOT EXISTS auto_scan_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
              `CREATE INDEX IF NOT EXISTS idx_v1_projects_org ON v1_projects(org_id)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_v1_projects_org_domain ON v1_projects(org_id, domain)`,
              `CREATE TABLE IF NOT EXISTS v1_audits (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              project_id UUID REFERENCES v1_projects(id) ON DELETE CASCADE,
              score INT,
              delta INT DEFAULT 0,
              status VARCHAR(20) NOT NULL DEFAULT 'queued',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_v1_audits_project ON v1_audits(project_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_v1_audits_status ON v1_audits(status)`,
              `CREATE TABLE IF NOT EXISTS v1_audit_categories (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_id UUID NOT NULL REFERENCES v1_audits(id) ON DELETE CASCADE,
              name TEXT NOT NULL,
              score INT NOT NULL DEFAULT 0
            )`,
              `CREATE INDEX IF NOT EXISTS idx_v1_audit_categories_audit ON v1_audit_categories(audit_id)`,
              `CREATE TABLE IF NOT EXISTS v1_issues (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_id UUID NOT NULL REFERENCES v1_audits(id) ON DELETE CASCADE,
              severity VARCHAR(20) NOT NULL DEFAULT 'medium',
              title TEXT NOT NULL,
              impact_score INT DEFAULT 0,
              effort VARCHAR(20) DEFAULT 'medium',
              auto_fixable BOOLEAN NOT NULL DEFAULT FALSE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_v1_issues_audit ON v1_issues(audit_id)`,
              `CREATE INDEX IF NOT EXISTS idx_v1_issues_severity ON v1_issues(severity)`,
              `CREATE TABLE IF NOT EXISTS v1_evidence (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              issue_id UUID NOT NULL REFERENCES v1_issues(id) ON DELETE CASCADE,
              url TEXT,
              message TEXT,
              raw JSONB DEFAULT '{}'
            )`,
              `CREATE INDEX IF NOT EXISTS idx_v1_evidence_issue ON v1_evidence(issue_id)`,
              `CREATE TABLE IF NOT EXISTS v1_fixes (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              issue_id UUID NOT NULL REFERENCES v1_issues(id) ON DELETE CASCADE,
              status VARCHAR(30) NOT NULL DEFAULT 'pending',
              expected_delta INT DEFAULT 0,
              actual_delta INT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_v1_fixes_issue ON v1_fixes(issue_id)`,
              `CREATE INDEX IF NOT EXISTS idx_v1_fixes_status ON v1_fixes(status)`,
              `CREATE TABLE IF NOT EXISTS v1_pull_requests (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              project_id UUID REFERENCES v1_projects(id) ON DELETE CASCADE,
              fix_id UUID REFERENCES v1_fixes(id) ON DELETE SET NULL,
              pr_url TEXT,
              pr_number INT,
              status VARCHAR(20) NOT NULL DEFAULT 'open',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_v1_prs_project ON v1_pull_requests(project_id)`,
              `CREATE INDEX IF NOT EXISTS idx_v1_prs_status ON v1_pull_requests(status)`,
              // ── Audit score timeline (added post-launch - visibility timeline) ──
              `CREATE TABLE IF NOT EXISTS audit_score_timeline (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id VARCHAR(255) NOT NULL,
              workspace_id UUID,
              url TEXT NOT NULL,
              score NUMERIC(5,2) NOT NULL,
              score_delta NUMERIC(6,2),
              event_type VARCHAR(50) NOT NULL DEFAULT 'manual_audit',
              event_label TEXT,
              audit_id UUID,
              fix_id UUID,
              captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_ast_user_url ON audit_score_timeline(user_id, url)`,
              `CREATE INDEX IF NOT EXISTS idx_ast_captured_at ON audit_score_timeline(captured_at DESC)`,
              // ── IndexNow Submissions (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS indexnow_submissions (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              urls JSONB NOT NULL DEFAULT '[]',
              submitted_count INTEGER NOT NULL DEFAULT 0,
              skipped_count INTEGER NOT NULL DEFAULT 0,
              error TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_indexnow_submissions_user ON indexnow_submissions(user_id)`,
              // ── Agent Tasks (added post-launch) ──
              `CREATE TABLE IF NOT EXISTS agent_tasks (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              task_type VARCHAR(60) NOT NULL,
              payload JSONB NOT NULL DEFAULT '{}',
              status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
              result JSONB,
              error TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              started_at TIMESTAMPTZ,
              completed_at TIMESTAMPTZ
            )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_tasks_user_status ON agent_tasks(user_id, status)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_tasks_pending ON agent_tasks(status, created_at) WHERE status = 'pending'`,
              // ── Partnership agreements (dual-party signing + tamper-lock) ──
              `CREATE TABLE IF NOT EXISTS partnership_agreements (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              slug VARCHAR(120) UNIQUE NOT NULL,
              title VARCHAR(300) NOT NULL,
              terms_html TEXT NOT NULL,
              terms_hash VARCHAR(128) NOT NULL,
              party_a_name VARCHAR(200) NOT NULL,
              party_a_email VARCHAR(320) NOT NULL,
              party_a_phone VARCHAR(40),
              party_a_org VARCHAR(200),
              party_b_name VARCHAR(200) NOT NULL,
              party_b_email VARCHAR(320) NOT NULL,
              party_b_phone VARCHAR(40),
              party_b_org VARCHAR(200),
              status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partially_signed','fully_signed','expired','revoked')),
              valid_until TIMESTAMPTZ,
              signing_deadline TIMESTAMPTZ NOT NULL,
              party_a_signed_at TIMESTAMPTZ,
              party_a_signature VARCHAR(200),
              party_a_ip INET,
              party_a_ua TEXT,
              party_b_signed_at TIMESTAMPTZ,
              party_b_signature VARCHAR(200),
              party_b_ip INET,
              party_b_ua TEXT,
              locked_at TIMESTAMPTZ,
              locked_hash VARCHAR(128),
              pdf_url TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_agreements_slug ON partnership_agreements(slug)`,
              `CREATE INDEX IF NOT EXISTS idx_agreements_status ON partnership_agreements(status)`,
              // ── Partnership agreements v2: OTP, access token, referral links, reminders ──
              `ALTER TABLE partnership_agreements ADD COLUMN IF NOT EXISTS access_token VARCHAR(64)`,
              `ALTER TABLE partnership_agreements ADD COLUMN IF NOT EXISTS otp_code_hash VARCHAR(128)`,
              `ALTER TABLE partnership_agreements ADD COLUMN IF NOT EXISTS otp_party VARCHAR(1)`,
              `ALTER TABLE partnership_agreements ADD COLUMN IF NOT EXISTS otp_expires_at TIMESTAMPTZ`,
              `ALTER TABLE partnership_agreements ADD COLUMN IF NOT EXISTS otp_attempts INT DEFAULT 0`,
              `ALTER TABLE partnership_agreements ADD COLUMN IF NOT EXISTS reminders_sent JSONB DEFAULT '[]'`,
              `CREATE TABLE IF NOT EXISTS agreement_referral_links (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              agreement_slug VARCHAR(120) NOT NULL,
              code VARCHAR(20) UNIQUE NOT NULL,
              created_by VARCHAR(200),
              expires_at TIMESTAMPTZ,
              clicks INT DEFAULT 0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_referral_links_code ON agreement_referral_links(code)`,
              `CREATE INDEX IF NOT EXISTS idx_referral_links_slug ON agreement_referral_links(agreement_slug)`,
              `CREATE TABLE IF NOT EXISTS agreement_referral_visits (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              link_code VARCHAR(20) NOT NULL,
              visitor_hash VARCHAR(64),
              referrer TEXT,
              visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_referral_visits_code ON agreement_referral_visits(link_code)`,

              // Partnership invoices – private PayPal payment tracking for partnership agreements
              `CREATE TABLE IF NOT EXISTS partnership_invoices (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              agreement_slug VARCHAR(120) NOT NULL,
              description TEXT NOT NULL,
              amount_usd DECIMAL(10,2) NOT NULL CHECK (amount_usd > 0),
              status VARCHAR(30) NOT NULL DEFAULT 'pending',
              paypal_order_id VARCHAR(64),
              created_by VARCHAR(320) NOT NULL,
              paid_by_email VARCHAR(320),
              paid_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_partnership_invoices_slug ON partnership_invoices(agreement_slug)`,
              `CREATE INDEX IF NOT EXISTS idx_partnership_invoices_status ON partnership_invoices(status)`,

              // ── Badge embed tracking (dofollow backlink badges) ──
              `CREATE TABLE IF NOT EXISTS badge_events (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              event_type VARCHAR(12) NOT NULL CHECK (event_type IN ('impression','click')),
              badge_owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
              referrer_url TEXT,
              referrer_domain TEXT,
              ip_hash VARCHAR(64),
              user_agent TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_badge_events_type ON badge_events(event_type)`,
              `CREATE INDEX IF NOT EXISTS idx_badge_events_owner ON badge_events(badge_owner_id)`,
              `CREATE INDEX IF NOT EXISTS idx_badge_events_created ON badge_events(created_at)`,

              // ── Fix outcomes (ROI tracking for fix learning) ──
              `CREATE TABLE IF NOT EXISTS fix_outcomes (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              fix_type VARCHAR(40) NOT NULL,
              fix_subtype VARCHAR(60),
              expected_delta NUMERIC(6,2) NOT NULL DEFAULT 0,
              actual_delta NUMERIC(6,2) NOT NULL DEFAULT 0,
              roi_ratio NUMERIC(6,2) NOT NULL DEFAULT 0,
              url TEXT NOT NULL,
              captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_fix_outcomes_user ON fix_outcomes(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fix_outcomes_type ON fix_outcomes(fix_type)`,
              `CREATE INDEX IF NOT EXISTS idx_fix_outcomes_url ON fix_outcomes(url)`,

              // ── Ensure audits.id has a PRIMARY KEY constraint (may be missing after a
              //    partial init batch or DB restore), pipeline_runs FKs require it.
              //    First deduplicate any orphan id collisions, then add the constraint. ──
              `DO $$ BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'audits'::regclass AND contype = 'p'
              ) THEN
                -- Remove duplicate ids (keep the newest row per id)
                DELETE FROM audits a USING audits b
                  WHERE a.id = b.id AND a.ctid < b.ctid;
                ALTER TABLE audits ADD PRIMARY KEY (id);
              END IF;
            END $$`,

              // ── Pipeline runs (self-healing audit pipeline orchestration) ──
              `CREATE TABLE IF NOT EXISTS pipeline_runs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
              target_url TEXT NOT NULL,
              mode VARCHAR(20) NOT NULL DEFAULT 'advisory',
              status VARCHAR(30) NOT NULL DEFAULT 'pending',
              audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
              scoring_result JSONB,
              classification_result JSONB,
              fixpacks JSONB DEFAULT '[]'::jsonb,
              rescan_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
              rescan_uplift JSONB,
              error_message TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_pipeline_runs_user ON pipeline_runs(user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_pipeline_runs_status ON pipeline_runs(status)`,
              `CREATE INDEX IF NOT EXISTS idx_pipeline_runs_url ON pipeline_runs(target_url)`,
              // ── Multi-tenant AI citation/mention tracker ──
              `CREATE TABLE IF NOT EXISTS tenants (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              name TEXT NOT NULL DEFAULT 'Personal',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE TABLE IF NOT EXISTS tenant_users (
              tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              role VARCHAR(20) NOT NULL DEFAULT 'owner',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              PRIMARY KEY (tenant_id, user_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_tenant_users_user ON tenant_users(user_id)`,
              `CREATE TABLE IF NOT EXISTS tracking_projects (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
              domain TEXT NOT NULL,
              competitor_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_projects_tenant ON tracking_projects(tenant_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS tracking_queries (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              project_id UUID NOT NULL REFERENCES tracking_projects(id) ON DELETE CASCADE,
              query TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_queries_project ON tracking_queries(project_id)`,
              `CREATE TABLE IF NOT EXISTS tracking_runs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              project_id UUID NOT NULL REFERENCES tracking_projects(id) ON DELETE CASCADE,
              status VARCHAR(20) NOT NULL DEFAULT 'queued',
              total_queries INTEGER NOT NULL DEFAULT 0,
              completed_queries INTEGER NOT NULL DEFAULT 0,
              error_message TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              completed_at TIMESTAMPTZ
            )`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_runs_project ON tracking_runs(project_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_runs_status ON tracking_runs(status)`,
              `CREATE TABLE IF NOT EXISTS tracking_results (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              run_id UUID NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
              query_id UUID NOT NULL REFERENCES tracking_queries(id) ON DELETE CASCADE,
              model VARCHAR(80) NOT NULL,
              mentioned BOOLEAN NOT NULL DEFAULT FALSE,
              cited BOOLEAN NOT NULL DEFAULT FALSE,
              position INTEGER,
              raw_response TEXT,
              competitor_mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_results_run ON tracking_results(run_id)`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_results_query ON tracking_results(query_id)`,
              `CREATE TABLE IF NOT EXISTS tracking_citations (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              result_id UUID NOT NULL REFERENCES tracking_results(id) ON DELETE CASCADE,
              url TEXT NOT NULL,
              domain TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_citations_result ON tracking_citations(result_id)`,
              `CREATE TABLE IF NOT EXISTS tracking_query_cache (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              query_hash VARCHAR(64) NOT NULL,
              model VARCHAR(80) NOT NULL,
              raw_response TEXT NOT NULL,
              expires_at TIMESTAMPTZ NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (query_hash, model)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_qcache_hash ON tracking_query_cache(query_hash, model)`,
              `CREATE INDEX IF NOT EXISTS idx_tracking_qcache_expires ON tracking_query_cache(expires_at)`,
              `CREATE TABLE IF NOT EXISTS llm_visibility_supervisor_runs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
              user_id UUID REFERENCES users(id) ON DELETE SET NULL,
              run_id UUID REFERENCES tracking_runs(id) ON DELETE SET NULL,
              query_id UUID REFERENCES tracking_queries(id) ON DELETE SET NULL,
              workflow TEXT NOT NULL,
              model TEXT NOT NULL,
              source_type TEXT NOT NULL,
              user_agent TEXT,
              response_hash VARCHAR(64) NOT NULL,
              response_chars INTEGER NOT NULL DEFAULT 0,
              url_count INTEGER NOT NULL DEFAULT 0,
              has_domain_citation BOOLEAN NOT NULL DEFAULT FALSE,
              status TEXT NOT NULL,
              risk_score SMALLINT NOT NULL DEFAULT 0,
              flags JSONB NOT NULL DEFAULT '[]'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_llm_supervisor_tenant_created ON llm_visibility_supervisor_runs(tenant_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_llm_supervisor_run_query ON llm_visibility_supervisor_runs(run_id, query_id)`,
              `CREATE INDEX IF NOT EXISTS idx_llm_supervisor_status ON llm_visibility_supervisor_runs(status, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS competitors (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              domain TEXT UNIQUE NOT NULL,
              first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_competitors_domain ON competitors(domain)`,
              `CREATE TABLE IF NOT EXISTS project_competitors (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              project_id UUID NOT NULL REFERENCES tracking_projects(id) ON DELETE CASCADE,
              competitor_id UUID NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
              score FLOAT NOT NULL DEFAULT 0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (project_id, competitor_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_project_competitors_project ON project_competitors(project_id, score DESC)`,
              `CREATE TABLE IF NOT EXISTS competitor_metrics (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              run_id UUID NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
              competitor_id UUID NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
              mentions INTEGER NOT NULL DEFAULT 0,
              citations INTEGER NOT NULL DEFAULT 0,
              avg_position FLOAT,
              UNIQUE (run_id, competitor_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_competitor_metrics_run ON competitor_metrics(run_id)`,
              `CREATE INDEX IF NOT EXISTS idx_competitor_metrics_competitor ON competitor_metrics(competitor_id)`,
              `CREATE TABLE IF NOT EXISTS entity_snapshots (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              run_id UUID NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
              query_id UUID NOT NULL REFERENCES tracking_queries(id) ON DELETE CASCADE,
              model TEXT NOT NULL,
              entity_detected BOOLEAN NOT NULL DEFAULT FALSE,
              entity_name TEXT,
              category TEXT,
              description TEXT,
              confidence FLOAT NOT NULL DEFAULT 0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (run_id, query_id, model)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_snapshots_run ON entity_snapshots(run_id)`,
              // citation_results additive columns (needed on already-initialized DBs)
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS mention_quality_score SMALLINT`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS is_false_positive BOOLEAN`,
              `ALTER TABLE citation_results ALTER COLUMN is_false_positive DROP DEFAULT`,
              `ALTER TABLE citation_tests ADD COLUMN IF NOT EXISTS brand_name TEXT`,
              // ── MentionJuice Score snapshots ──
              `CREATE TABLE IF NOT EXISTS mention_juice_snapshots (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              brand TEXT NOT NULL,
              domain TEXT NOT NULL,
              mention_juice_score FLOAT NOT NULL DEFAULT 0,
              tier VARCHAR(20) NOT NULL DEFAULT 'weak',
              total_mentions INTEGER NOT NULL DEFAULT 0,
              credibility_breakdown JSONB NOT NULL DEFAULT '{}',
              spam_filtered INTEGER NOT NULL DEFAULT 0,
              duplicate_filtered INTEGER NOT NULL DEFAULT 0,
              evidence_ids JSONB NOT NULL DEFAULT '[]',
              computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_mjs_user_brand ON mention_juice_snapshots(user_id, brand, computed_at DESC)`,
              // ── CitationRankScore snapshots ──
              `CREATE TABLE IF NOT EXISTS citation_rank_snapshots (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              brand TEXT NOT NULL,
              url TEXT NOT NULL,
              citation_rank_score FLOAT NOT NULL DEFAULT 0,
              model_coverage JSONB NOT NULL DEFAULT '{}',
              evidence_results JSONB NOT NULL DEFAULT '[]',
              queries_tested INTEGER NOT NULL DEFAULT 0,
              models_tested INTEGER NOT NULL DEFAULT 0,
              found_count INTEGER NOT NULL DEFAULT 0,
              computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_crs_user_url ON citation_rank_snapshots(user_id, url, computed_at DESC)`,
              // ── Fix: public_report_links.expires_at must allow NULL (permanent links) ──
              `ALTER TABLE public_report_links ALTER COLUMN expires_at DROP NOT NULL`,
              // ── Fix: evidence_ids column type mismatch (UUID[] → JSONB) to match fresh-DB schema ──
              `ALTER TABLE audit_rule_results ALTER COLUMN evidence_ids TYPE JSONB USING COALESCE(to_jsonb(evidence_ids), '[]'::jsonb)`,
              `ALTER TABLE audit_rule_results ALTER COLUMN evidence_ids SET DEFAULT '[]'::jsonb`,
              // ── Fix: alert_subscriptions + alert_notifications missing on existing DBs ──
              `CREATE TABLE IF NOT EXISTS alert_subscriptions (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id VARCHAR(255) NOT NULL,
              channel VARCHAR(20) NOT NULL,
              channel_config JSONB NOT NULL DEFAULT '{}',
              alert_types TEXT[] NOT NULL DEFAULT '{}',
              enabled BOOLEAN NOT NULL DEFAULT TRUE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (user_id, channel)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_alert_sub_user ON alert_subscriptions(user_id)`,
              `CREATE TABLE IF NOT EXISTS alert_notifications (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id VARCHAR(255) NOT NULL,
              alert_type VARCHAR(50) NOT NULL,
              title TEXT NOT NULL,
              body TEXT NOT NULL,
              metadata JSONB NOT NULL DEFAULT '{}',
              read_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_alert_notif_user ON alert_notifications(user_id, created_at DESC)`,
              // ── Evidence-first architecture: entities, drift_scores, job_queue_log ──
              `CREATE TABLE IF NOT EXISTS entities (
              id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
              name TEXT NOT NULL,
              domain TEXT,
              user_id UUID REFERENCES users(id) ON DELETE CASCADE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_entities_user ON entities(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_entities_domain ON entities(domain)`,
              `CREATE TABLE IF NOT EXISTS drift_scores (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              score INTEGER NOT NULL DEFAULT 0,
              evidence_count INTEGER NOT NULL DEFAULT 0,
              score_source VARCHAR(40) NOT NULL DEFAULT 'evidence',
              drift_delta NUMERIC,
              computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_drift_scores_entity ON drift_scores(entity_id, computed_at DESC)`,
              `CREATE TABLE IF NOT EXISTS job_queue_log (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              url TEXT NOT NULL,
              entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'queued',
              error_message TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              completed_at TIMESTAMPTZ
            )`,
              `CREATE INDEX IF NOT EXISTS idx_job_queue_status ON job_queue_log(status, created_at DESC)`,
              // ── Entity OS Core: pgvector + enhanced entity identity schema ──────
              // pgvector extension (non-fatal if unavailable on this host)
              `CREATE EXTENSION IF NOT EXISTS vector`,
              // Enhance the existing entities table with Entity OS Core columns
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS canonical_name TEXT`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS normalized_name TEXT`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS description TEXT`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS embedding vector(1536)`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS entity_type TEXT`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS collision_score FLOAT DEFAULT 0`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS clarity_score FLOAT DEFAULT 0`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS authority_score FLOAT DEFAULT 0`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active'`,
              `ALTER TABLE entities ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`,
              // Unique index on normalized_name for fast entity resolution
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_entities_normalized ON entities(normalized_name) WHERE normalized_name IS NOT NULL`,
              // Entity Variants: name collision surface (same entity, different surface names across sources)
              `CREATE TABLE IF NOT EXISTS entity_variants (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
            surface_name TEXT NOT NULL,
            source_url TEXT,
            context_snippet TEXT,
            embedding vector(1536),
            confidence FLOAT DEFAULT 0,
            is_conflict BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_variants_entity ON entity_variants(entity_id)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_variants_surface ON entity_variants(surface_name)`,
              // Entity Evidence: CITE backbone, deduplicated cross-source evidence per entity
              `CREATE TABLE IF NOT EXISTS entity_evidence (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
            evidence_type TEXT,
            source TEXT,
            snippet TEXT,
            hash TEXT UNIQUE,
            embedding vector(1536),
            weight FLOAT DEFAULT 1.0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_evidence_entity ON entity_evidence(entity_id)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_evidence_hash ON entity_evidence(hash)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_evidence_type ON entity_evidence(evidence_type)`,
              // Entity Collisions: moat table, semantic/name/category collision detection
              `CREATE TABLE IF NOT EXISTS entity_collisions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            entity_a TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
            entity_b TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
            collision_type TEXT,
            severity FLOAT,
            shared_signals JSONB DEFAULT '{}'::jsonb,
            resolved BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_collisions_a ON entity_collisions(entity_a)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_collisions_b ON entity_collisions(entity_b)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_collisions_type ON entity_collisions(collision_type)`,
              // Composite unique: prevent duplicate collision pairs regardless of direction
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_entity_collisions_pair ON entity_collisions(LEAST(entity_a, entity_b), GREATEST(entity_a, entity_b), collision_type)`,
              // Link audits to the Entity OS identity layer
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL`,
              `CREATE INDEX IF NOT EXISTS idx_audits_entity_id ON audits(entity_id)`,
              // HNSW vector indexes for embedding similarity search (non-fatal if pgvector absent)
              `CREATE INDEX IF NOT EXISTS idx_entities_embedding ON entities USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_evidence_embedding ON entity_evidence USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_variants_embedding ON entity_variants USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)`,
              // ── Forensic Pipeline: event log, ledger, and registry (append-only truth) ──────────
              // EVENT LOG (append-only truth)
              `CREATE TABLE IF NOT EXISTS scan_events (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              scan_id UUID NOT NULL,
              event_type TEXT NOT NULL,
              payload JSONB NOT NULL DEFAULT '{}',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_scan_events_scan ON scan_events(scan_id, created_at ASC)`,
              `CREATE INDEX IF NOT EXISTS idx_scan_events_type ON scan_events(event_type)`,
              // ── Audit Trace Sessions (homepage/public immutable execution artifacts) ───────────
              `CREATE TABLE IF NOT EXISTS audit_sessions (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              target_url TEXT NOT NULL,
              status VARCHAR(16) NOT NULL DEFAULT 'queued',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              completed_at TIMESTAMPTZ,
              final_score NUMERIC(8,4),
              final_score_vector JSONB,
              session_type VARCHAR(16) NOT NULL DEFAULT 'user_url',
              source VARCHAR(24) NOT NULL DEFAULT 'user_request',
              execution_class VARCHAR(24) NOT NULL DEFAULT 'observer',
              execution_time_ms INTEGER,
              event_schema_version INTEGER NOT NULL DEFAULT 1,
              CHECK (status IN ('queued', 'running', 'completed', 'failed')),
              CHECK (session_type IN ('homepage', 'user_url', 'api_call')),
              CHECK (source IN ('homepage_autorun', 'user_request', 'api'))
            )`,
              `CREATE INDEX IF NOT EXISTS idx_audit_sessions_target_completed ON audit_sessions(target_url, completed_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_audit_sessions_status_created ON audit_sessions(status, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS audit_events (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              session_id UUID NOT NULL REFERENCES audit_sessions(id) ON DELETE CASCADE,
              event_type TEXT NOT NULL,
              event_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              sequence_index INT NOT NULL,
              UNIQUE(session_id, sequence_index)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_audit_events_session_seq ON audit_events(session_id, sequence_index ASC)`,
              `CREATE INDEX IF NOT EXISTS idx_audit_events_type_created ON audit_events(event_type, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS audit_session_cache (
              url TEXT PRIMARY KEY,
              session_id UUID NOT NULL REFERENCES audit_sessions(id) ON DELETE CASCADE,
              last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              ttl_expires_at TIMESTAMPTZ NOT NULL
            )`,
              `CREATE INDEX IF NOT EXISTS idx_audit_session_cache_ttl ON audit_session_cache(ttl_expires_at)`,
              `CREATE OR REPLACE FUNCTION block_audit_events_mutation()
             RETURNS trigger AS $$
             BEGIN
               RAISE EXCEPTION 'audit_events is append-only';
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_block_audit_events_update ON audit_events`,
              `CREATE TRIGGER trg_block_audit_events_update
             BEFORE UPDATE ON audit_events
             FOR EACH ROW EXECUTE FUNCTION block_audit_events_mutation()`,
              `DROP TRIGGER IF EXISTS trg_block_audit_events_delete ON audit_events`,
              `CREATE TRIGGER trg_block_audit_events_delete
             BEFORE DELETE ON audit_events
             FOR EACH ROW EXECUTE FUNCTION block_audit_events_mutation()`,
              `CREATE OR REPLACE FUNCTION block_finalized_audit_session_mutation()
             RETURNS trigger AS $$
             BEGIN
               IF OLD.status IN ('completed', 'failed')
                 AND (to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD)) THEN
                 RAISE EXCEPTION 'finalized audit_sessions rows are immutable';
               END IF;
               RETURN NEW;
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_block_finalized_audit_session_update ON audit_sessions`,
              `CREATE TRIGGER trg_block_finalized_audit_session_update
             BEFORE UPDATE ON audit_sessions
             FOR EACH ROW EXECUTE FUNCTION block_finalized_audit_session_mutation()`,
              // SCANS (root entity, maps 1:1 to audits but decoupled for forensic replay)
              `CREATE TABLE IF NOT EXISTS scan_runs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
              url TEXT NOT NULL,
              domain TEXT NOT NULL,
              input_brand TEXT,
              status TEXT NOT NULL DEFAULT 'pending',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_scan_runs_audit ON scan_runs(audit_id)`,
              `CREATE INDEX IF NOT EXISTS idx_scan_runs_domain ON scan_runs(domain)`,
              // QUERIES (generated intent layer)
              `CREATE TABLE IF NOT EXISTS scan_queries (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
              query TEXT NOT NULL,
              query_type TEXT,
              priority INT DEFAULT 0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_scan_queries_scan ON scan_queries(scan_id)`,
              // PR 5: brand link on prompts (explicit binding only; never inferred or backfilled)
              `ALTER TABLE scan_queries ADD COLUMN IF NOT EXISTS brand_id TEXT`,
              // PR 5: append-only attribution checks, the producer output for prompt-to-brand links
              `CREATE TABLE IF NOT EXISTS prompt_attribution_checks (
              id BIGSERIAL PRIMARY KEY,
              scan_query_id UUID NOT NULL REFERENCES scan_queries(id) ON DELETE CASCADE,
              audit_id UUID NOT NULL,
              tenant_id UUID NOT NULL,
              brand_id TEXT NOT NULL,
              attribution_status TEXT NOT NULL CHECK (attribution_status IN ('verified','misattributed','unresolved')),
              evidence_hash TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (scan_query_id, brand_id, evidence_hash)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_prompt_attribution_checks_audit ON prompt_attribution_checks(audit_id)`,
              // Automatic check provenance: method, model version, the original response, and the reason
              `ALTER TABLE prompt_attribution_checks ADD COLUMN IF NOT EXISTS method TEXT`,
              `ALTER TABLE prompt_attribution_checks ADD COLUMN IF NOT EXISTS model_version TEXT`,
              `ALTER TABLE prompt_attribution_checks ADD COLUMN IF NOT EXISTS raw_response TEXT`,
              `ALTER TABLE prompt_attribution_checks ADD COLUMN IF NOT EXISTS reason TEXT`,
              // Manual review is an append-only override for ambiguous automated results only.
              // The automated row is never modified.
              `CREATE TABLE IF NOT EXISTS prompt_attribution_overrides (
              id BIGSERIAL PRIMARY KEY,
              check_id BIGINT NOT NULL REFERENCES prompt_attribution_checks(id) ON DELETE CASCADE,
              reviewer_user_id UUID NOT NULL,
              state TEXT NOT NULL CHECK (state IN ('verified','misattributed','unresolved')),
              note TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_prompt_attribution_overrides_check ON prompt_attribution_overrides(check_id)`,
              // SOURCES (authority layer, deduplicated by domain)
              `CREATE TABLE IF NOT EXISTS sources (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              domain TEXT NOT NULL,
              url TEXT NOT NULL,
              source_type TEXT NOT NULL DEFAULT 'web' CHECK (source_type IN ('web','pdf','api','social','news')),
              authority_score FLOAT DEFAULT 0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(url)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_sources_domain ON sources(domain)`,
              // CITATION LEDGER (core immutable evidence, append-only, never update rows)
              `CREATE TABLE IF NOT EXISTS citation_ledger (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
              query_id UUID NOT NULL REFERENCES scan_queries(id),
              source_id UUID NOT NULL REFERENCES sources(id),
              source_type TEXT NOT NULL CHECK (source_type IN ('web','pdf','api','social','news')),
              position INT NOT NULL,
              mentioned BOOLEAN NOT NULL DEFAULT FALSE,
              cited BOOLEAN NOT NULL DEFAULT FALSE,
              context TEXT,
              sentiment TEXT CHECK (sentiment IN ('positive','neutral','negative')),
              confidence NUMERIC(4,3) CHECK (confidence BETWEEN 0 AND 1),
              model TEXT NOT NULL,
              raw_evidence TEXT NOT NULL,
              extracted_signal JSONB NOT NULL DEFAULT '{}',
              evidence_hash TEXT NOT NULL,
              ledger_hash TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_citation_ledger_scan ON citation_ledger(scan_id)`,
              `CREATE INDEX IF NOT EXISTS idx_citation_ledger_query ON citation_ledger(query_id)`,
              `CREATE INDEX IF NOT EXISTS idx_citation_ledger_source ON citation_ledger(source_id)`,
              `CREATE INDEX IF NOT EXISTS idx_citation_ledger_cited ON citation_ledger(scan_id, cited)`,
              // Phase 5a: Author/Publisher Entity Specialization (CITE LEDGER moat)
              `CREATE TABLE IF NOT EXISTS authors (
              id TEXT PRIMARY KEY,
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              canonical_author_id TEXT UNIQUE,
              name_variants TEXT[] DEFAULT '{}',
              verification_status TEXT DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','disputed')),
              authority_score FLOAT DEFAULT 0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `ALTER TABLE authors ADD COLUMN IF NOT EXISTS entity_id TEXT REFERENCES entities(id) ON DELETE CASCADE`,
              `CREATE INDEX IF NOT EXISTS idx_authors_entity ON authors(entity_id)`,
              `CREATE INDEX IF NOT EXISTS idx_authors_canonical ON authors(canonical_author_id)`,
              `CREATE INDEX IF NOT EXISTS idx_authors_authority ON authors(authority_score DESC)`,
              `CREATE TABLE IF NOT EXISTS publishers (
              id TEXT PRIMARY KEY,
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              canonical_publisher_id TEXT UNIQUE,
              domain TEXT,
              verification_status TEXT DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','disputed')),
              authority_score FLOAT DEFAULT 0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `ALTER TABLE publishers ADD COLUMN IF NOT EXISTS entity_id TEXT REFERENCES entities(id) ON DELETE CASCADE`,
              `CREATE INDEX IF NOT EXISTS idx_publishers_entity ON publishers(entity_id)`,
              `CREATE INDEX IF NOT EXISTS idx_publishers_canonical ON publishers(canonical_publisher_id)`,
              `CREATE INDEX IF NOT EXISTS idx_publishers_domain ON publishers(domain)`,
              `CREATE INDEX IF NOT EXISTS idx_publishers_authority ON publishers(authority_score DESC)`,
              // Extend citation_ledger with author and publisher references
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS author_id TEXT REFERENCES authors(id) ON DELETE SET NULL`,
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS publisher_id TEXT REFERENCES publishers(id) ON DELETE SET NULL`,
              `CREATE INDEX IF NOT EXISTS idx_citation_ledger_author ON citation_ledger(author_id)`,
              `CREATE INDEX IF NOT EXISTS idx_citation_ledger_publisher ON citation_ledger(publisher_id)`,
              // FIX ARTIFACTS (evidence-bound executable patches)
              `CREATE TABLE IF NOT EXISTS fix_jobs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              legacy_fix_id UUID REFERENCES v1_fixes(id) ON DELETE SET NULL,
              issue_id UUID REFERENCES v1_issues(id) ON DELETE SET NULL,
              cite_ledger_id UUID REFERENCES citation_ledger(id),
              issue_fingerprint TEXT,
              target_url TEXT,
              status TEXT NOT NULL DEFAULT 'pending',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `ALTER TABLE fix_jobs ADD COLUMN IF NOT EXISTS legacy_fix_id UUID REFERENCES v1_fixes(id) ON DELETE SET NULL`,
              `CREATE INDEX IF NOT EXISTS idx_fix_jobs_issue ON fix_jobs(issue_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fix_jobs_cite_ledger ON fix_jobs(cite_ledger_id)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_fix_jobs_legacy_fix ON fix_jobs(legacy_fix_id) WHERE legacy_fix_id IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS fix_artifacts (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              fix_job_id UUID NOT NULL REFERENCES fix_jobs(id),
              issue_fingerprint TEXT NOT NULL,
              cite_ledger_id UUID NOT NULL REFERENCES citation_ledger(id),
              evidence_hash TEXT NOT NULL,
              patch_type TEXT NOT NULL CHECK (patch_type IN ('content_addition','schema_markup','meta_update','redirect','canonical')),
              patch_content TEXT NOT NULL,
              target_url TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_fix_artifacts_fix_job ON fix_artifacts(fix_job_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fix_artifacts_cite_ledger ON fix_artifacts(cite_ledger_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fix_artifacts_fingerprint ON fix_artifacts(issue_fingerprint)`,
              // ENTITY MENTIONS (link layer, entity_id references existing entities table)
              `CREATE TABLE IF NOT EXISTS entity_mention_links (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              citation_id UUID NOT NULL REFERENCES citation_ledger(id) ON DELETE CASCADE,
              relevance FLOAT DEFAULT 1.0,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_mention_links_entity ON entity_mention_links(entity_id)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_mention_links_citation ON entity_mention_links(citation_id)`,
              // ENTITY MENTIONS (cite-ledger-native graph ingestion links)
              `CREATE TABLE IF NOT EXISTS entity_mentions (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
              cite_ledger_id UUID NOT NULL REFERENCES citation_ledger(id) ON DELETE CASCADE,
              evidence_hash TEXT NOT NULL,
              claim_text TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (cite_ledger_id, entity_id, claim_text)
            )`,
              `ALTER TABLE entity_mentions ADD COLUMN IF NOT EXISTS cite_ledger_id UUID REFERENCES citation_ledger(id) ON DELETE CASCADE`,
              `ALTER TABLE entity_mentions ADD COLUMN IF NOT EXISTS evidence_hash TEXT`,
              `DELETE FROM entity_mentions WHERE cite_ledger_id IS NULL OR evidence_hash IS NULL`,
              `ALTER TABLE entity_mentions ALTER COLUMN cite_ledger_id SET NOT NULL`,
              `ALTER TABLE entity_mentions ALTER COLUMN evidence_hash SET NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_entity_mentions_scan ON entity_mentions(scan_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_mentions_entity ON entity_mentions(entity_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_mentions_cite_ledger ON entity_mentions(cite_ledger_id)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_mentions_evidence_hash ON entity_mentions(evidence_hash)`,
              // VISIBILITY REGISTRY (derived queryable state, upserted by pipeline)
              `CREATE TABLE IF NOT EXISTS visibility_registry (
              scan_id UUID PRIMARY KEY REFERENCES scan_runs(id) ON DELETE CASCADE,
              entity_clarity FLOAT,
              citation_coverage FLOAT,
              authority_alignment FLOAT,
              answer_presence FLOAT,
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              // QUERY COVERAGE (derived per-query state)
              `CREATE TABLE IF NOT EXISTS query_coverage (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
              query_id UUID NOT NULL REFERENCES scan_queries(id) ON DELETE CASCADE,
              appears BOOLEAN NOT NULL DEFAULT FALSE,
              citation_count INT DEFAULT 0,
              avg_position FLOAT,
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(scan_id, query_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_query_coverage_scan ON query_coverage(scan_id)`,
              // AUTHORITY REGISTRY (derived per-source state)
              `CREATE TABLE IF NOT EXISTS authority_registry (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
              source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
              mentions INT DEFAULT 0,
              citations INT DEFAULT 0,
              alignment_score FLOAT DEFAULT 0,
              UNIQUE(scan_id, source_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_authority_registry_scan ON authority_registry(scan_id)`,
              // GAPS (what users pay for, visibility failure surface)
              `CREATE TABLE IF NOT EXISTS scan_gaps (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              scan_id UUID NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
              gap_type TEXT NOT NULL,
              description TEXT,
              related_query_id UUID NOT NULL REFERENCES scan_queries(id),
              related_entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
              severity FLOAT DEFAULT 0.5,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_scan_gaps_scan ON scan_gaps(scan_id)`,
              `CREATE INDEX IF NOT EXISTS idx_scan_gaps_type ON scan_gaps(gap_type)`,
              `CREATE INDEX IF NOT EXISTS idx_scan_gaps_severity ON scan_gaps(scan_id, severity DESC)`,
              // Analyze compiler ledger (deterministic scan -> page pipeline)
              `CREATE TABLE IF NOT EXISTS analyze_jobs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID REFERENCES users(id) ON DELETE SET NULL,
              workspace_id UUID,
              source_type TEXT NOT NULL CHECK (source_type IN ('domain', 'url', 'keyword')),
              source_input TEXT NOT NULL,
              mode TEXT NOT NULL CHECK (mode IN ('visibility', 'content', 'audit')),
              depth TEXT NOT NULL CHECK (depth IN ('light', 'deep', 'recursive')),
              state TEXT NOT NULL CHECK (state IN ('SCAN_INIT','ENTITY_MAPPING','VISIBILITY_GAP_ANALYSIS','PAGE_SPEC_GENERATION','CONTENT_COMPILATION','SCHEMA_BINDING','GRAPH_LINKING','READY','PUBLISHED','FAILED')),
              attempt_count INT NOT NULL DEFAULT 0,
              idempotency_key TEXT,
              request_hash TEXT NOT NULL,
              current_stage_started_at TIMESTAMPTZ,
              completed_at TIMESTAMPTZ,
              failure_reason TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_analyze_jobs_state_created ON analyze_jobs(state, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_analyze_jobs_user_created ON analyze_jobs(user_id, created_at DESC)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_analyze_jobs_idempotency ON analyze_jobs(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS analyze_job_events (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              sequence BIGINT NOT NULL,
              stage TEXT NOT NULL,
              event_type TEXT NOT NULL,
              payload JSONB NOT NULL DEFAULT '{}'::jsonb,
              state_delta JSONB NOT NULL DEFAULT '{}'::jsonb,
              parent_hash TEXT,
              event_hash TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (job_id, sequence)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_analyze_job_events_job_seq ON analyze_job_events(job_id, sequence ASC)`,
              `ALTER TABLE analyze_job_events DROP CONSTRAINT IF EXISTS analyze_job_events_event_type_check`,
              `ALTER TABLE analyze_job_events ADD CONSTRAINT analyze_job_events_event_type_check CHECK (event_type IN ('SCAN_CREATED','ENTITIES_RESOLVED','GAP_ANALYZED','PAGE_SPEC_CREATED','PAGE_COMPILED','SCHEMA_BOUND','GRAPH_LINKED','READY_REACHED','PAGE_PUBLISHED','RESCAN_COMPLETED','STAGE_FAILED'))`,
              `CREATE TABLE IF NOT EXISTS entity_nodes (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              entity_key TEXT NOT NULL,
              name TEXT NOT NULL,
              entity_type TEXT NOT NULL,
              confidence DOUBLE PRECISION NOT NULL,
              metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (job_id, entity_key)
            )`,
              `CREATE TABLE IF NOT EXISTS entity_edges (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              from_entity_key TEXT NOT NULL,
              to_entity_key TEXT NOT NULL,
              edge_type TEXT NOT NULL CHECK (edge_type IN ('ENTITY_ENTITY', 'ENTITY_TOPIC', 'ENTITY_QUERY')),
              confidence DOUBLE PRECISION NOT NULL,
              metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (job_id, from_entity_key, to_entity_key, edge_type)
            )`,
              `CREATE TABLE IF NOT EXISTS entity_gap_models (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              entity_key TEXT NOT NULL,
              status TEXT NOT NULL CHECK (status IN ('represented', 'underrepresented', 'uncited')),
              opportunity_score DOUBLE PRECISION NOT NULL,
              citation_presence BOOLEAN NOT NULL,
              semantic_saturation DOUBLE PRECISION,
              authority_gap DOUBLE PRECISION,
              structural_absence JSONB NOT NULL DEFAULT '[]'::jsonb,
              missing_page_types JSONB NOT NULL DEFAULT '[]'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (job_id, entity_key)
            )`,
              `CREATE TABLE IF NOT EXISTS page_specs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              entity_key TEXT NOT NULL,
              intent TEXT NOT NULL CHECK (intent IN ('define', 'compare', 'explain', 'prove', 'demonstrate')),
              title TEXT NOT NULL,
              slug TEXT NOT NULL,
              target_query_cluster JSONB NOT NULL DEFAULT '[]'::jsonb,
              required_sections JSONB NOT NULL DEFAULT '[]'::jsonb,
              schema_type TEXT NOT NULL,
              priority DOUBLE PRECISION NOT NULL,
              internal_links JSONB NOT NULL DEFAULT '[]'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (job_id, slug)
            )`,
              `CREATE TABLE IF NOT EXISTS page_builds (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              page_spec_id UUID NOT NULL REFERENCES page_specs(id) ON DELETE CASCADE,
              title TEXT NOT NULL,
              slug TEXT NOT NULL,
              sections JSONB NOT NULL,
              claims JSONB NOT NULL DEFAULT '[]'::jsonb,
              internal_links JSONB NOT NULL DEFAULT '[]'::jsonb,
              render_markdown TEXT,
              render_html TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (job_id, page_spec_id)
            )`,
              `CREATE TABLE IF NOT EXISTS page_schema_bindings (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              page_build_id UUID NOT NULL REFERENCES page_builds(id) ON DELETE CASCADE,
              schema_payload JSONB NOT NULL,
              entity_mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (page_build_id)
            )`,
              `CREATE TABLE IF NOT EXISTS page_link_graph (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              from_page_build_id UUID NOT NULL REFERENCES page_builds(id) ON DELETE CASCADE,
              to_page_build_id UUID NOT NULL REFERENCES page_builds(id) ON DELETE CASCADE,
              reason TEXT NOT NULL CHECK (reason IN ('entity_overlap', 'shared_topic_cluster', 'reinforcement_gap')),
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (job_id, from_page_build_id, to_page_build_id, reason)
            )`,
              `CREATE TABLE IF NOT EXISTS publish_artifacts (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              page_build_id UUID NOT NULL REFERENCES page_builds(id) ON DELETE CASCADE,
              format TEXT NOT NULL CHECK (format IN ('html', 'markdown', 'jsonld', 'api')),
              artifact_path TEXT NOT NULL,
              artifact_hash TEXT NOT NULL,
              is_indexable BOOLEAN NOT NULL DEFAULT true,
              published_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (page_build_id, format)
            )`,
              `CREATE TABLE IF NOT EXISTS analyze_rescan_results (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              job_id UUID NOT NULL REFERENCES analyze_jobs(id) ON DELETE CASCADE,
              page_build_id UUID REFERENCES page_builds(id) ON DELETE SET NULL,
              pre_visibility DOUBLE PRECISION,
              post_visibility DOUBLE PRECISION,
              delta DOUBLE PRECISION,
              citations_found INT,
              ai_answer_presence BOOLEAN,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              // Deterministic audit ledger must exist for replay/event persistence.
              `CREATE TABLE IF NOT EXISTS audit_ledger_events (
              event_id TEXT PRIMARY KEY,
              trace_id TEXT NOT NULL,
              sequence BIGINT NOT NULL,
              ts BIGINT NOT NULL,
              event_type TEXT NOT NULL CHECK (event_type IN (
                'audit.started',
                'crawl.complete',
                'entity.resolved',
                'query.expanded',
                'citation.tested',
                'ai.reconciled',
                'score.computed',
                'audit.completed',
                'audit.failed'
              )),
              payload JSONB NOT NULL DEFAULT '{}'::jsonb,
              state_delta JSONB NOT NULL DEFAULT '{}'::jsonb,
              reducer_version TEXT NOT NULL,
              parent_hash TEXT,
              event_hash TEXT NOT NULL,
              UNIQUE (trace_id, sequence)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_ale_trace_seq ON audit_ledger_events (trace_id, sequence ASC)`,
              `CREATE INDEX IF NOT EXISTS idx_ale_ts ON audit_ledger_events (ts)`,
              `CREATE INDEX IF NOT EXISTS idx_ale_event_type ON audit_ledger_events (event_type)`,
              `CREATE TABLE IF NOT EXISTS audit_snapshots (
              id TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
              trace_id TEXT NOT NULL,
              sequence_at BIGINT NOT NULL,
              state JSONB NOT NULL,
              reducer_version TEXT NOT NULL,
              state_hash TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (trace_id, sequence_at, reducer_version)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_as_trace_seq ON audit_snapshots (trace_id, sequence_at DESC)`,
              `CREATE TABLE IF NOT EXISTS cite_ledger (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_run_id UUID NOT NULL,
              sequence INTEGER NOT NULL,
              brag_id VARCHAR(80) NOT NULL,
              content_hash VARCHAR(128) NOT NULL,
              previous_hash VARCHAR(128) NOT NULL,
              chain_hash VARCHAR(128) NOT NULL,
              created_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_cite_ledger_run ON cite_ledger(audit_run_id)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_cite_ledger_run_seq ON cite_ledger(audit_run_id, sequence)`,
              `ALTER TABLE cite_ledger ADD COLUMN IF NOT EXISTS entity_id TEXT`,
              `ALTER TABLE cite_ledger ADD COLUMN IF NOT EXISTS evidence_id VARCHAR(20)`,
              `CREATE TABLE IF NOT EXISTS cite_ledger_entity_links (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              cite_ledger_id UUID NOT NULL REFERENCES cite_ledger(id) ON DELETE CASCADE,
              audit_run_id UUID NOT NULL,
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              role TEXT DEFAULT 'subject' CHECK (role IN ('author','publisher','subject')),
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(cite_ledger_id, entity_id)
            )`,
              `ALTER TABLE cite_ledger_entity_links ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'subject' CHECK (role IN ('author','publisher','subject'))`,
              `CREATE INDEX IF NOT EXISTS idx_clel_entity ON cite_ledger_entity_links(entity_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_clel_audit_run ON cite_ledger_entity_links(audit_run_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_clel_role ON cite_ledger_entity_links(role)`,
              `CREATE OR REPLACE FUNCTION block_citation_ledger_mutation()
             RETURNS trigger AS $$
             BEGIN
               IF COALESCE(current_setting('app.allow_ledger_mutation', true), 'off') = 'on' THEN
                 IF TG_OP = 'DELETE' THEN
                   RETURN OLD;
                 END IF;
                 RETURN NEW;
               END IF;
               RAISE EXCEPTION 'immutable citation ledger: % is not allowed on %.%', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME;
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_block_citation_ledger_update ON citation_ledger`,
              `DROP TRIGGER IF EXISTS trg_block_citation_ledger_delete ON citation_ledger`,
              `CREATE TRIGGER trg_block_citation_ledger_update
             BEFORE UPDATE ON citation_ledger
             FOR EACH ROW EXECUTE FUNCTION block_citation_ledger_mutation()`,
              `CREATE TRIGGER trg_block_citation_ledger_delete
             BEFORE DELETE ON citation_ledger
             FOR EACH ROW EXECUTE FUNCTION block_citation_ledger_mutation()`,
              `DROP TRIGGER IF EXISTS trg_block_cite_ledger_update ON cite_ledger`,
              `DROP TRIGGER IF EXISTS trg_block_cite_ledger_delete ON cite_ledger`,
              `CREATE TRIGGER trg_block_cite_ledger_update
             BEFORE UPDATE ON cite_ledger
             FOR EACH ROW EXECUTE FUNCTION block_citation_ledger_mutation()`,
              `CREATE TRIGGER trg_block_cite_ledger_delete
             BEFORE DELETE ON cite_ledger
             FOR EACH ROW EXECUTE FUNCTION block_citation_ledger_mutation()`,
              `DROP TRIGGER IF EXISTS trg_block_fix_artifacts_update ON fix_artifacts`,
              `DROP TRIGGER IF EXISTS trg_block_fix_artifacts_delete ON fix_artifacts`,
              `CREATE TRIGGER trg_block_fix_artifacts_update
             BEFORE UPDATE ON fix_artifacts
             FOR EACH ROW EXECUTE FUNCTION block_citation_ledger_mutation()`,
              `CREATE TRIGGER trg_block_fix_artifacts_delete
             BEFORE DELETE ON fix_artifacts
             FOR EACH ROW EXECUTE FUNCTION block_citation_ledger_mutation()`,
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS evidence_hash TEXT`,
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS ledger_hash TEXT`,
              `CREATE TABLE IF NOT EXISTS audit_score_citation_refs (
              audit_id UUID NOT NULL REFERENCES audit_score_snapshots(audit_id) ON DELETE CASCADE,
              layer VARCHAR(24) NOT NULL CHECK (layer IN ('crawl','semantic','authority','citation','trust','final')),
              cite_hash VARCHAR(128) NOT NULL,
              cite_ledger_id UUID REFERENCES citation_ledger(id),
              evidence_hash TEXT,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              PRIMARY KEY (audit_id, layer, cite_ledger_id)
            )`,
              `ALTER TABLE audit_score_citation_refs ADD COLUMN IF NOT EXISTS cite_ledger_id UUID REFERENCES citation_ledger(id)`,
              `ALTER TABLE audit_score_citation_refs ADD COLUMN IF NOT EXISTS evidence_hash TEXT`,
              `UPDATE audit_score_citation_refs refs
               SET cite_ledger_id = cl.id,
                   evidence_hash = cl.evidence_hash
              FROM audit_score_snapshots snap
              JOIN scan_runs sr ON sr.id = snap.audit_id OR sr.audit_id = snap.audit_id
              JOIN citation_ledger cl ON cl.scan_id = sr.id
             WHERE refs.audit_id = snap.audit_id
               AND refs.cite_ledger_id IS NULL
               AND refs.cite_hash = cl.evidence_hash`,
              `DELETE FROM audit_score_citation_refs WHERE cite_ledger_id IS NULL OR evidence_hash IS NULL`,
              `ALTER TABLE audit_score_citation_refs ALTER COLUMN cite_ledger_id SET NOT NULL`,
              `ALTER TABLE audit_score_citation_refs ALTER COLUMN evidence_hash SET NOT NULL`,
              `DELETE FROM audit_score_citation_refs a
               USING audit_score_citation_refs b
              WHERE a.audit_id = b.audit_id
                AND a.layer = b.layer
                AND a.cite_ledger_id = b.cite_ledger_id
                AND a.ctid < b.ctid`,
              `ALTER TABLE audit_score_citation_refs DROP CONSTRAINT IF EXISTS audit_score_citation_refs_pkey`,
              `ALTER TABLE audit_score_citation_refs ADD PRIMARY KEY (audit_id, layer, cite_ledger_id)`,
              `CREATE INDEX IF NOT EXISTS idx_ascr_audit_layer ON audit_score_citation_refs(audit_id, layer)`,
              `CREATE INDEX IF NOT EXISTS idx_ascr_cite_ledger ON audit_score_citation_refs(cite_ledger_id)`,
              `CREATE INDEX IF NOT EXISTS idx_ascr_evidence_hash ON audit_score_citation_refs(evidence_hash)`,
              `CREATE OR REPLACE FUNCTION enforce_audit_score_cite_ref_lineage()
             RETURNS trigger AS $$
             DECLARE
               lineage_ok BOOLEAN;
             BEGIN
               SELECT EXISTS(
                 SELECT 1
                 FROM citation_ledger cl
                 JOIN scan_runs sr ON sr.id = cl.scan_id
                 WHERE cl.id = NEW.cite_ledger_id
                   AND (sr.audit_id = NEW.audit_id OR sr.id = NEW.audit_id)
               ) INTO lineage_ok;

               IF NOT lineage_ok THEN
                 RAISE EXCEPTION 'audit_score_citation_refs lineage mismatch for audit % and cite_ledger %', NEW.audit_id, NEW.cite_ledger_id;
               END IF;

               RETURN NEW;
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_enforce_audit_score_cite_ref_lineage ON audit_score_citation_refs`,
              `CREATE TRIGGER trg_enforce_audit_score_cite_ref_lineage
             BEFORE INSERT OR UPDATE OF audit_id, cite_ledger_id
             ON audit_score_citation_refs
             FOR EACH ROW
             EXECUTE FUNCTION enforce_audit_score_cite_ref_lineage()`,
              `CREATE OR REPLACE FUNCTION enforce_audit_score_citation_refs()
             RETURNS trigger AS $$
             DECLARE
               required_layers TEXT[] := ARRAY['crawl','semantic','authority','citation','trust','final'];
               required_layer TEXT;
               has_ref BOOLEAN;
             BEGIN
               IF NEW.final_score IS NULL
                  AND NEW.crawlability_score IS NULL
                  AND NEW.content_score IS NULL
                  AND NEW.citation_score IS NULL
                  AND NEW.trust_score IS NULL THEN
                 RETURN NEW;
               END IF;

               FOREACH required_layer IN ARRAY required_layers LOOP
                 SELECT EXISTS(
                   SELECT 1
                   FROM audit_score_citation_refs refs
                   WHERE refs.audit_id = NEW.audit_id
                     AND refs.layer = required_layer
                 ) INTO has_ref;

                 IF NOT has_ref THEN
                   RAISE EXCEPTION 'score snapshot % missing cite refs for layer %', NEW.audit_id, required_layer;
                 END IF;
               END LOOP;

               RETURN NEW;
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_enforce_audit_score_citation_refs ON audit_score_snapshots`,
              `CREATE CONSTRAINT TRIGGER trg_enforce_audit_score_citation_refs
             AFTER INSERT OR UPDATE ON audit_score_snapshots
             DEFERRABLE INITIALLY DEFERRED
             FOR EACH ROW EXECUTE FUNCTION enforce_audit_score_citation_refs()`,
              `DO $$
            DECLARE
              rec RECORD;
            BEGIN
              FOR rec IN
                SELECT schemaname, tablename
                FROM pg_tables
                WHERE schemaname = 'public'
                  AND tablename NOT IN ('schema_migrations')
              LOOP
                EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', rec.schemaname, rec.tablename);
                EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', rec.schemaname, rec.tablename);
              END LOOP;
            END
            $$`,
              // ── Agent Crew: autonomous publishing + evidence-backed content pipeline ──
              `CREATE TABLE IF NOT EXISTS crew_workflows (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
              name TEXT NOT NULL,
              pipeline_mode TEXT NOT NULL CHECK (pipeline_mode IN ('audit','velocity','growth')),
              topical_clusters TEXT[] NOT NULL DEFAULT '{}',
              schedule_cron TEXT,
              status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived')),
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_crew_workflows_user ON crew_workflows(user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_crew_workflows_workspace ON crew_workflows(workspace_id)`,
              `CREATE TABLE IF NOT EXISTS publishing_credentials (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
              platform TEXT NOT NULL CHECK (platform IN ('reddit','linkedin','devto','medium','twitter','bluesky')),
              encrypted_token BYTEA NOT NULL,
              scopes TEXT[] NOT NULL DEFAULT '{}',
              expires_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(user_id, platform)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_pub_creds_user ON publishing_credentials(user_id)`,
              `CREATE TABLE IF NOT EXISTS crew_discovery_threads (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              workflow_id UUID NOT NULL REFERENCES crew_workflows(id) ON DELETE CASCADE,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              platform TEXT NOT NULL,
              thread_url TEXT NOT NULL,
              thread_title TEXT,
              thread_body TEXT,
              comment_count INT NOT NULL DEFAULT 0,
              score INT NOT NULL DEFAULT 0,
              discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_crew_discovery_workflow ON crew_discovery_threads(workflow_id, discovered_at DESC)`,
              `CREATE TABLE IF NOT EXISTS crew_drafts (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              workflow_id UUID NOT NULL REFERENCES crew_workflows(id) ON DELETE CASCADE,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              scan_id UUID,
              discovery_thread_id UUID REFERENCES crew_discovery_threads(id) ON DELETE SET NULL,
              brag_ids TEXT[] NOT NULL DEFAULT '{}',
              evidence_snapshot JSONB NOT NULL DEFAULT '{}',
              content TEXT NOT NULL,
              platform TEXT NOT NULL,
              status TEXT NOT NULL DEFAULT 'pending_review'
                CHECK (status IN ('pending_review','approved','rejected','published','failed')),
              auditor_notes TEXT,
              compliance_result JSONB,
              published_url TEXT,
              published_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_crew_drafts_workflow ON crew_drafts(workflow_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_crew_drafts_user_status ON crew_drafts(user_id, status)`,
              `CREATE TABLE IF NOT EXISTS crew_citation_checks (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              workflow_id UUID NOT NULL REFERENCES crew_workflows(id) ON DELETE CASCADE,
              post_id UUID NOT NULL REFERENCES crew_drafts(id) ON DELETE CASCADE,
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              model_providers TEXT[] NOT NULL,
              queries TEXT[] NOT NULL,
              results JSONB NOT NULL DEFAULT '[]',
              checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_crew_citations_workflow ON crew_citation_checks(workflow_id, checked_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_crew_citations_post ON crew_citation_checks(post_id)`,

              // ── Intelligence Index (PR1: DDL + eligibility projection) ───────────
              // Privacy-safe, versioned aggregate layer over completed audit evidence.
              // See: server/src/migrations/migrate_intelligenceIndex.ts for full spec.
              `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
              `DO $$ BEGIN
              IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'intelligence_release_status') THEN
                CREATE TYPE intelligence_release_status AS ENUM ('draft', 'published', 'retracted');
              END IF;
            END $$;`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS industry TEXT`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS market TEXT`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS evidence_schema_version TEXT`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS methodology_version TEXT`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS exclude_from_aggregate_research BOOLEAN DEFAULT FALSE`,
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
              // No methodology_version back-fill: nothing writes the real version
              // per audit yet, so stamping '2026.1' onto every completed audit
              // whenever this patch re-ran labelled audits with a version they
              // were never scored under. The intelligence index already excludes
              // audits with no version, which is the honest outcome.
              `CREATE TABLE IF NOT EXISTS intelligence_index_releases (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              release_key TEXT NOT NULL UNIQUE,
              methodology_version TEXT NOT NULL,
              source_data_version TEXT NOT NULL,
              source_cutoff_at TIMESTAMPTZ NOT NULL,
              generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
              published_at TIMESTAMPTZ,
              retracted_at TIMESTAMPTZ,
              status intelligence_release_status NOT NULL DEFAULT 'draft',
              generated_by TEXT NOT NULL DEFAULT 'system',
              approved_by TEXT,
              approval_note TEXT,
              CHECK (
                (status = 'published' AND published_at IS NOT NULL)
                OR status <> 'published'
              )
            )`,
              `CREATE TABLE IF NOT EXISTS intelligence_index_rollups (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              release_id UUID NOT NULL
                REFERENCES intelligence_index_releases(id)
                ON DELETE RESTRICT,
              metric_key TEXT NOT NULL CHECK (metric_key IN ('citation_rate')),
              engine TEXT NOT NULL,
              industry TEXT,
              market TEXT,
              period_start DATE NOT NULL,
              period_end DATE NOT NULL,
              sample_size INTEGER NOT NULL CHECK (sample_size >= 30),
              cited_count INTEGER NOT NULL CHECK (cited_count >= 0 AND cited_count <= sample_size),
              metric_value NUMERIC(8,6) NOT NULL CHECK (metric_value >= 0 AND metric_value <= 1),
              confidence_low NUMERIC(8,6) NOT NULL CHECK (confidence_low >= 0 AND confidence_low <= 1),
              confidence_high NUMERIC(8,6) NOT NULL CHECK (confidence_high >= 0 AND confidence_high <= 1),
              segment JSONB NOT NULL DEFAULT '{}'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
              CHECK (confidence_low <= metric_value AND metric_value <= confidence_high),
              UNIQUE (release_id, metric_key, engine, industry, market, period_start, period_end, segment)
            )`,
              `CREATE INDEX IF NOT EXISTS intelligence_rollups_published_lookup_idx
              ON intelligence_index_rollups (metric_key, engine, period_start, period_end)`,
              `CREATE OR REPLACE VIEW intelligence_eligible_citation_observations AS
              SELECT
                encode(
                  digest(a.id::text || ':' || COALESCE(current_setting('app.intelligence_salt', true), 'default-salt'), 'sha256'),
                  'hex'
                ) AS audit_subject_hash,
                a.completed_at,
                cr.platform AS engine,
                a.industry,
                a.market,
                CASE
                  WHEN cr.mentioned = TRUE THEN 1
                  WHEN cr.mentioned = FALSE THEN 0
                  ELSE NULL
                END AS cited_flag,
                a.evidence_schema_version,
                a.methodology_version,
                cr.created_at AS observed_at
              FROM audits a
              JOIN citation_tests ct
                ON ct.url = a.url
                AND ct.user_id = a.user_id
                AND ct.status = 'completed'
                AND ct.completed_at IS NOT NULL
              JOIN citation_results cr
                ON cr.citation_test_id = ct.id
              WHERE
                a.status = 'completed'
                AND a.completed_at IS NOT NULL
                AND cr.mentioned IS NOT NULL
                AND cr.platform IS NOT NULL
                AND a.deleted_at IS NULL
                AND COALESCE(a.exclude_from_aggregate_research, FALSE) = FALSE
                AND a.evidence_schema_version IS NOT NULL
                AND a.methodology_version IS NOT NULL`,
              // Columns the live citation probe writes. They were only in the
              // first-boot DDL batch, so databases created earlier never got
              // them ("column attribution of relation citation_results does
              // not exist", 15 Dec) and every probe result row failed to save.
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS source_type VARCHAR(20)`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS citation_urls JSONB`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS attribution JSONB`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS model_used TEXT`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS model_role VARCHAR(20)`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS canonical_entity_id TEXT`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS matched_alias TEXT`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS match_rule VARCHAR(20) DEFAULT 'no_match'`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS match_evidence_ids JSONB DEFAULT '[]'::jsonb`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS match_confidence NUMERIC(4,3) DEFAULT 0`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS verification_status VARCHAR(20)`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS verification_score NUMERIC(4,3)`,
              // 'agency' is a sold tier (CanonicalTier, PayPal + Stripe plans) but the
              // first-boot users_tier_canonical CHECK omitted it, so provisioning an
              // Agency customer failed. Re-create the constraint with every canonical tier.
              `DO $$
               BEGIN
                 IF EXISTS (
                   SELECT 1 FROM pg_constraint
                    WHERE conname = 'users_tier_canonical' AND conrelid = 'users'::regclass
                      AND pg_get_constraintdef(oid) NOT LIKE '%agency%'
                 ) THEN
                   ALTER TABLE users DROP CONSTRAINT users_tier_canonical;
                   ALTER TABLE users ADD CONSTRAINT users_tier_canonical
                     CHECK (tier IN ('observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'));
                 END IF;
               END $$`,
              // paidJobsService writes paid_jobs.limits (per-job page/runtime/LLM caps)
              // but no CREATE TABLE declared it, so every paid job insert failed.
              `ALTER TABLE paid_jobs ADD COLUMN IF NOT EXISTS limits JSONB NOT NULL DEFAULT '{}'::jsonb`,
              // `payments` is shared by Stripe billing and the paid-job ledger. The
              // paid-job columns were only added in the first-boot DDL batch, so
              // databases created before that never got them and every paid-job
              // insert failed ("column network of relation payments does not
              // exist", 17 Dec production verification). Nullable and idempotent so
              // existing Stripe rows are untouched.
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS network TEXT`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS asset TEXT DEFAULT 'USDC'`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS amount NUMERIC(20,8)`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_wallet TEXT`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS payee_wallet TEXT DEFAULT ''`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS transaction_hash TEXT`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS tool_name TEXT`,
              `ALTER TABLE payments ADD COLUMN IF NOT EXISTS raw_header TEXT`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_transaction_hash ON payments(transaction_hash) WHERE transaction_hash IS NOT NULL`,
            ];
            // ── Patch version gate: skip 400+ serial round-trips if hash matches ──
            await ensurePatchVersionTable(client);
            const patchHash = computePatchHash(patchStatements);
            const alreadyApplied = await isPatchVersionApplied(client, patchHash);
            if (alreadyApplied) {
              console.log(
                `[DB] Schema patch skipped, version ${patchHash} already applied`,
              );
            } else {
              let patchOk = 0;
              let patchFail = 0;
              for (const stmt of patchStatements) {
                try {
                  await queryInSavepoint(client, stmt);
                  patchOk++;
                } catch (stmtErr: any) {
                  patchFail++;
                  // Log first 100 chars of the failing statement + error for debuggability
                  const stmtPreview = stmt.replace(/\s+/g, " ").substring(0, 100);
                  console.warn(
                    `[DB] Patch stmt failed (non-fatal): ${stmtPreview}... | ${stmtErr?.message?.substring(0, 80)}`,
                  );
                }
              }
              // Guarded NOT NULL enforcement for analysis_cache columns. Only apply NOT NULL
              // after backfill UPDATEs succeeded and there are no NULL values remaining.
              try {
                const chkRaw = await client.query(`SELECT COUNT(*)::int AS cnt FROM analysis_cache WHERE raw_url IS NULL`);
                if (Number(chkRaw.rows[0]?.cnt || 0) === 0) {
                  try {
                    const sql = format("ALTER TABLE %I.%I ALTER COLUMN %I SET NOT NULL", 'public', 'analysis_cache', 'raw_url');
                    await queryInSavepoint(client, sql);
                  } catch (e: unknown) {
                    const message = e instanceof Error ? e.message : String(e);
                    console.error('[DB] Failed to set NOT NULL on analysis_cache.raw_url:', message.slice(0, 200));
                  }
                }
                const chkUrlHash = await client.query(`SELECT COUNT(*)::int AS cnt FROM analysis_cache WHERE url_hash IS NULL`);
                if (Number(chkUrlHash.rows[0]?.cnt || 0) === 0) {
                  try {
                    const sql = format("ALTER TABLE %I.%I ALTER COLUMN %I SET NOT NULL", 'public', 'analysis_cache', 'url_hash');
                    await queryInSavepoint(client, sql);
                  } catch (e: unknown) {
                    const message = e instanceof Error ? e.message : String(e);
                    console.error('[DB] Failed to set NOT NULL on analysis_cache.url_hash:', message.slice(0, 200));
                  }
                }
                const chkAnalyzedAt = await client.query(`SELECT COUNT(*)::int AS cnt FROM analysis_cache WHERE analyzed_at IS NULL`);
                if (Number(chkAnalyzedAt.rows[0]?.cnt || 0) === 0) {
                  try {
                    const sql = format("ALTER TABLE %I.%I ALTER COLUMN %I SET NOT NULL", 'public', 'analysis_cache', 'analyzed_at');
                    await queryInSavepoint(client, sql);
                  } catch (e: unknown) {
                    const message = e instanceof Error ? e.message : String(e);
                    console.error('[DB] Failed to set NOT NULL on analysis_cache.analyzed_at:', message.slice(0, 200));
                  }
                }
                const chkExpiresAt = await client.query(`SELECT COUNT(*)::int AS cnt FROM analysis_cache WHERE expires_at IS NULL`);
                if (Number(chkExpiresAt.rows[0]?.cnt || 0) === 0) {
                  try {
                    const sql = format("ALTER TABLE %I.%I ALTER COLUMN %I SET NOT NULL", 'public', 'analysis_cache', 'expires_at');
                    await queryInSavepoint(client, sql);
                  } catch (e: unknown) {
                    const message = e instanceof Error ? e.message : String(e);
                    console.error('[DB] Failed to set NOT NULL on analysis_cache.expires_at:', message.slice(0, 200));
                  }
                }
              } catch (err) {
                console.error('[DB] Guarded NOT NULL enforcement check failed:', String((err as any)?.message || err).slice(0, 200));
              }

              if (patchFail === 0) {
                await recordPatchVersion(client, patchHash);
              } else {
                console.error(
                  `[DB] Patch ${patchHash} NOT recorded: ${patchFail} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(
                `[DB] Schema patch complete: ${patchOk} applied, ${patchFail} skipped (hash ${patchHash})`,
              );
            }
          }
          // ── Incremental patch 026: brand_integrity_configs + brand_threats ──
          // Separate hash-gated block so it runs even if the main patch hash is already applied.
          {
            const inc026: string[] = [
              `CREATE TABLE IF NOT EXISTS brand_integrity_configs (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              monitoring_enabled BOOLEAN DEFAULT true,
              check_interval_minutes INTEGER DEFAULT 60,
              next_check_at TIMESTAMPTZ DEFAULT NOW(),
              last_report JSONB,
              canonical_facts JSONB DEFAULT '[]'::jsonb,
              alert_channels TEXT[] DEFAULT '{email}'::text[],
              created_at TIMESTAMPTZ DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW(),
              UNIQUE(user_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_brand_integrity_next_check ON brand_integrity_configs(next_check_at) WHERE monitoring_enabled = true`,
              `CREATE TABLE IF NOT EXISTS brand_threats (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              type VARCHAR(64) NOT NULL,
              severity VARCHAR(32) NOT NULL,
              evidence TEXT,
              affected_models TEXT[] DEFAULT '{}'::text[],
              remediation_path TEXT,
              estimated_impact INTEGER,
              auto_remediable BOOLEAN DEFAULT false,
              brag_id TEXT,
              resolved_at TIMESTAMPTZ,
              resolution_method TEXT,
              detected_at TIMESTAMPTZ DEFAULT NOW(),
              created_at TIMESTAMPTZ DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_brand_threats_user_unresolved ON brand_threats(user_id, detected_at DESC) WHERE resolved_at IS NULL`,
              `CREATE INDEX IF NOT EXISTS idx_brand_threats_severity ON brand_threats(severity, detected_at DESC)`,
            ];
            await ensurePatchVersionTable(client);
            const inc026Hash = computePatchHash(inc026);
            const inc026Applied = await isPatchVersionApplied(client, inc026Hash);
            if (inc026Applied) {
              console.log(`[DB] Incremental patch 026 skipped, already applied`);
            } else {
              let ok026 = 0;
              let fail026 = 0;
              for (const stmt of inc026) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok026++;
                } catch (stmtErr: any) {
                  fail026++;
                  console.warn(`[DB] Inc026 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              if (fail026 === 0) {
                await recordPatchVersion(client, inc026Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc026Hash} NOT recorded: ${fail026} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 026 complete: ${ok026} applied, ${fail026} skipped`);
            }
          }

          // ── Incremental patch 027: graph scans/claims workspace_id drift repair ──
          // Ensures graph ingestion can write workspace-scoped rows even when older
          // patch hashes were recorded after partial statement failures.
          {
            const inc027: string[] = [
              `ALTER TABLE scans ADD COLUMN IF NOT EXISTS workspace_id UUID`,
              `ALTER TABLE claims ADD COLUMN IF NOT EXISTS workspace_id UUID`,
              `UPDATE scans s SET workspace_id = a.workspace_id FROM audits a WHERE s.audit_id = a.id AND s.workspace_id IS NULL`,
              `UPDATE claims c SET workspace_id = s.workspace_id FROM scans s WHERE c.scan_id = s.id AND c.workspace_id IS NULL`,
              `CREATE INDEX IF NOT EXISTS idx_scans_workspace ON scans (workspace_id)`,
              `CREATE INDEX IF NOT EXISTS idx_claims_workspace ON claims (workspace_id)`,
              `DO $$
              BEGIN
                IF NOT EXISTS (
                  SELECT 1
                  FROM pg_constraint
                  WHERE conname = 'scans_workspace_id_fkey'
                    AND conrelid = 'scans'::regclass
                ) THEN
                  ALTER TABLE scans ADD CONSTRAINT scans_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
                END IF;
              END
              $$`,
            ];
            await ensurePatchVersionTable(client);
            const inc027Hash = computePatchHash(inc027);
            const inc027Applied = await isPatchVersionApplied(client, inc027Hash);
            if (inc027Applied) {
              console.log(`[DB] Incremental patch 027 skipped, already applied`);
            } else {
              let ok027 = 0;
              let fail027 = 0;
              for (const stmt of inc027) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok027++;
                } catch (stmtErr: any) {
                  fail027++;
                  console.warn(`[DB] Inc027 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              if (fail027 === 0) {
                await recordPatchVersion(client, inc027Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc027Hash} NOT recorded: ${fail027} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 027 complete: ${ok027} applied, ${fail027} skipped`);
            }
          }

          // ── Incremental patch 028: audit checklist column repair ──
          // Restores the Google AI optimization checklist column for older databases
          // that recorded the schema version before the column existed.
          {
            const inc028: string[] = [
              `ALTER TABLE audits ADD COLUMN IF NOT EXISTS google_ai_optimization_checklist JSONB`,
              `UPDATE audits
                SET google_ai_optimization_checklist = result->'google_ai_optimization_checklist'
              WHERE google_ai_optimization_checklist IS NULL
                AND result ? 'google_ai_optimization_checklist'`,
              `CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_gin ON audits USING GIN (google_ai_optimization_checklist)`,
              `CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_status ON audits ((google_ai_optimization_checklist->>'checklist_status'))`,
              `CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_score ON audits (((google_ai_optimization_checklist->>'checklist_score')::numeric))`,
            ];
            await ensurePatchVersionTable(client);
            const inc028Hash = computePatchHash(inc028);
            const inc028Applied = await isPatchVersionApplied(client, inc028Hash);
            if (inc028Applied) {
              console.log(`[DB] Incremental patch 028 skipped, already applied`);
            } else {
              let ok028 = 0;
              let fail028 = 0;
              for (const stmt of inc028) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok028++;
                } catch (stmtErr: any) {
                  fail028++;
                  console.warn(`[DB] Inc028 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              if (fail028 === 0) {
                await recordPatchVersion(client, inc028Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc028Hash} NOT recorded: ${fail028} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 028 complete: ${ok028} applied, ${fail028} skipped`);
            }
          }

          // ── Incremental patch 029: MCP deduction recovery + agent metering tables ──
          // Required for deployments that already recorded prior schema hashes before
          // these tables existed.
          {
            const inc029: string[] = [
              `CREATE TABLE IF NOT EXISTS agent_api_keys (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
              key_hash VARCHAR(128) NOT NULL,
              key_prefix VARCHAR(24),
              name VARCHAR(120) NOT NULL DEFAULT 'Agent key',
              is_active BOOLEAN NOT NULL DEFAULT TRUE,
              expires_at TIMESTAMPTZ,
              last_used_at TIMESTAMPTZ,
              metadata JSONB,
              created_at TIMESTAMPTZ DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW()
            )`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_api_keys_key_hash ON agent_api_keys(key_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_api_keys_user_active ON agent_api_keys(user_id, is_active)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_api_keys_workspace ON agent_api_keys(workspace_id)`,
              `CREATE TABLE IF NOT EXISTS agent_usage (
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              date DATE NOT NULL,
              credits_remaining INTEGER NOT NULL DEFAULT 0,
              created_at TIMESTAMPTZ DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW(),
              PRIMARY KEY (user_id, date),
              CONSTRAINT chk_agent_usage_credits_non_negative CHECK (credits_remaining >= 0)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_usage_date ON agent_usage(date)`,
              `CREATE TABLE IF NOT EXISTS mcp_credit_deduction_failures (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              tool_name VARCHAR(120) NOT NULL,
              credit_cost NUMERIC(12,2) NOT NULL,
              trace_id VARCHAR(120) NOT NULL,
              request_id VARCHAR(255) NOT NULL,
              dedupe_key CHAR(64) NOT NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'pending',
              attempts INTEGER NOT NULL DEFAULT 0,
              next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              processed_at TIMESTAMPTZ,
              last_error TEXT,
              metadata JSONB,
              created_at TIMESTAMPTZ DEFAULT NOW(),
              updated_at TIMESTAMPTZ DEFAULT NOW(),
              CONSTRAINT chk_mcp_credit_deduction_status CHECK (status IN ('pending', 'completed', 'failed')),
              CONSTRAINT chk_mcp_credit_deduction_attempts_non_negative CHECK (attempts >= 0)
            )`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_credit_deduction_dedupe ON mcp_credit_deduction_failures(dedupe_key)`,
              `CREATE INDEX IF NOT EXISTS idx_mcp_credit_deduction_status_next ON mcp_credit_deduction_failures(status, next_attempt_at)`,
              `CREATE INDEX IF NOT EXISTS idx_mcp_credit_deduction_user_created ON mcp_credit_deduction_failures(user_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS agent_request_log (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              trace_id VARCHAR(120) NOT NULL,
              user_id UUID REFERENCES users(id) ON DELETE SET NULL,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
              source VARCHAR(30) NOT NULL,
              tool_name VARCHAR(160),
              canonical_tool VARCHAR(160),
              auth_type VARCHAR(40),
              api_key_id UUID,
              tier VARCHAR(40) NOT NULL,
              client_ip TEXT,
              user_agent TEXT,
              request_hash CHAR(64),
              idempotency_key TEXT,
              status VARCHAR(30) NOT NULL DEFAULT 'pending',
              elapsed_ms INTEGER,
              quota_consumed NUMERIC(12,2) NOT NULL DEFAULT 0,
              error_code VARCHAR(120),
              error_message TEXT,
              created_at TIMESTAMPTZ DEFAULT NOW(),
              completed_at TIMESTAMPTZ
            )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_request_log_user_created ON agent_request_log(user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_request_log_source_created ON agent_request_log(source, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_request_log_tool_created ON agent_request_log(canonical_tool, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_request_log_status_created ON agent_request_log(status, created_at DESC)`,
            ];
            await ensurePatchVersionTable(client);
            const inc029Hash = computePatchHash(inc029);
            const inc029Applied = await isPatchVersionApplied(client, inc029Hash);
            if (inc029Applied) {
              console.log(`[DB] Incremental patch 029 skipped, already applied`);
            } else {
              let ok029 = 0;
              let fail029 = 0;
              for (const stmt of inc029) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok029++;
                } catch (stmtErr: any) {
                  fail029++;
                  console.warn(`[DB] Inc029 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              if (fail029 === 0) {
                await recordPatchVersion(client, inc029Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc029Hash} NOT recorded: ${fail029} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 029 complete: ${ok029} applied, ${fail029} skipped`);
            }
          }

          // ── Incremental patch 030: mention digest dispatch ledger backfill ──
          // Some initialized environments can miss this table when base DDL evolved
          // after their initial schema bootstrap.
          {
            const inc030: string[] = [
              `CREATE TABLE IF NOT EXISTS mention_digest_dispatches (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              digest_week_key VARCHAR(16) NOT NULL,
              mention_volume INTEGER NOT NULL DEFAULT 0,
              source_count INTEGER NOT NULL DEFAULT 0,
              metadata JSONB,
              sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE(user_id, digest_week_key)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_mention_digest_dispatches_user_sent ON mention_digest_dispatches(user_id, sent_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_mention_digest_dispatches_week ON mention_digest_dispatches(digest_week_key)`,
            ];
            await ensurePatchVersionTable(client);
            const inc030Hash = computePatchHash(inc030);
            const inc030Applied = await isPatchVersionApplied(client, inc030Hash);
            if (inc030Applied) {
              console.log(`[DB] Incremental patch 030 skipped, already applied`);
            } else {
              let ok030 = 0;
              let fail030 = 0;
              for (const stmt of inc030) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok030++;
                } catch (stmtErr: any) {
                  fail030++;
                  console.warn(`[DB] Inc030 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              if (fail030 === 0) {
                await recordPatchVersion(client, inc030Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc030Hash} NOT recorded: ${fail030} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 030 complete: ${ok030} applied, ${fail030} skipped`);
            }
          }

          // ── Incremental patch 031: benchmark anti-join index coverage ──
          {
            const inc031: string[] = [
              `CREATE INDEX IF NOT EXISTS idx_audits_url ON audits(url) WHERE url IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_analysis_cache_url_visibility ON analysis_cache(url) WHERE result->>'visibility_score' IS NOT NULL`,
            ];
            await ensurePatchVersionTable(client);
            const inc031Hash = computePatchHash(inc031);
            const inc031Applied = await isPatchVersionApplied(client, inc031Hash);
            if (inc031Applied) {
              console.log(`[DB] Incremental patch 031 skipped, already applied`);
            } else {
              let ok031 = 0;
              let fail031 = 0;
              for (const stmt of inc031) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok031++;
                } catch (stmtErr: any) {
                  fail031++;
                  console.warn(`[DB] Inc031 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              if (fail031 === 0) {
                await recordPatchVersion(client, inc031Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc031Hash} NOT recorded: ${fail031} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 031 complete: ${ok031} applied, ${fail031} skipped`);
            }
          }

          // ── Incremental patch 032: Auto Score Fix post-merge column backfill ──
          // Existing production databases may have initialized auto_score_fix_jobs
          // before screenshot capture and rollback metadata were added to the base
          // DDL. The post-merge rescan loop selects these columns every minute, so
          // backfill them independently from the already-applied base schema hash.
          {
            const inc032: string[] = [
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS deterministic_patches_count INTEGER DEFAULT 0`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(256) UNIQUE`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS auto_rolled_back BOOLEAN DEFAULT FALSE`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS screenshot_mode VARCHAR(8) NOT NULL DEFAULT 'auto'`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS screenshot_capture_status VARCHAR(24) NOT NULL DEFAULT 'not_requested'`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS screenshot_capture_error TEXT`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS before_screenshot_url TEXT`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS before_screenshot_captured_at TIMESTAMPTZ`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS after_screenshot_url TEXT`,
              `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS after_screenshot_captured_at TIMESTAMPTZ`,
            ];
            await ensurePatchVersionTable(client);
            const inc032Hash = computePatchHash(inc032);
            const inc032Applied = await isPatchVersionApplied(client, inc032Hash);
            if (inc032Applied) {
              console.log(`[DB] Incremental patch 032 skipped, already applied`);
            } else {
              let ok032 = 0;
              let fail032 = 0;
              for (const stmt of inc032) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok032++;
                } catch (stmtErr: any) {
                  fail032++;
                  console.warn(`[DB] Inc032 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              if (fail032 === 0) {
                await recordPatchVersion(client, inc032Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc032Hash} NOT recorded: ${fail032} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 032 complete: ${ok032} applied, ${fail032} skipped`);
            }
          }

          // ── Incremental patch 033: citation_ledger hash-integrity column repair ──
          // CRITICAL: production databases initialized before the cite-ledger hash
          // chain was added have a citation_ledger table WITHOUT evidence_hash /
          // ledger_hash. CREATE TABLE IF NOT EXISTS never adds columns to an existing
          // table, so the main schema patch's "UPDATE audit_score_citation_refs SET
          // evidence_hash = cl.evidence_hash" failed with "column cl.evidence_hash does
          // not exist". That breaks loadCanonicalScoreCiteRows() (SELECT evidence_hash),
          // which throws inside persistScoreSnapshot(), degrading EVERY audit to a blank
          // success:false / score:0 result. This patch restores the columns, backfills
          // deterministic hashes, and re-runs the score->cite linkage.
          {
            const inc033: string[] = [
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS evidence_hash TEXT`,
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS ledger_hash TEXT`,
              // Deterministic backfill: sha256(raw_evidence | source_type | extracted_signal)
              `UPDATE citation_ledger
               SET evidence_hash = encode(
                 digest(
                   coalesce(raw_evidence, '') || '|' ||
                   coalesce(source_type, '') || '|' ||
                   coalesce(extracted_signal::text, ''),
                   'sha256'
                 ), 'hex')
             WHERE evidence_hash IS NULL`,
              // Chain anchor: sha256(evidence_hash | scan_id | id)
              `UPDATE citation_ledger
               SET ledger_hash = encode(
                 digest(
                   coalesce(evidence_hash, '') || '|' ||
                   coalesce(scan_id::text, '') || '|' ||
                   coalesce(id::text, ''),
                   'sha256'
                 ), 'hex')
             WHERE ledger_hash IS NULL`,
              `CREATE INDEX IF NOT EXISTS idx_citation_ledger_evidence_hash ON citation_ledger(evidence_hash)`,
              // Re-run the score->cite linkage the main patch could not complete.
              `UPDATE audit_score_citation_refs refs
               SET cite_ledger_id = cl.id,
                   evidence_hash = cl.evidence_hash
              FROM audit_score_snapshots snap
              JOIN scan_runs sr ON sr.id = snap.audit_id OR sr.audit_id = snap.audit_id
              JOIN citation_ledger cl ON cl.scan_id = sr.id
             WHERE refs.audit_id = snap.audit_id
               AND refs.cite_ledger_id IS NULL`,
            ];
            await ensurePatchVersionTable(client);
            const inc033Hash = computePatchHash(inc033);
            const inc033Applied = await isPatchVersionApplied(client, inc033Hash);
            if (inc033Applied) {
              console.log(`[DB] Incremental patch 033 skipped, already applied`);
            } else {
              let ok033 = 0;
              let fail033 = 0;
              for (const stmt of inc033) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok033++;
                } catch (stmtErr: any) {
                  fail033++;
                  console.warn(`[DB] Inc033 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail033 === 0) {
                await recordPatchVersion(client, inc033Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc033Hash} NOT recorded: ${fail033} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 033 complete: ${ok033} applied, ${fail033} skipped`);
            }
          }

          // ── Incremental patch 034: per-audit execution trace (queryable) ──
          // Immutable, append-only stage trace for every audit job, so blank or
          // degraded audits can be reconstructed and queried (where did the
          // pipeline collapse, with byte/evidence/citation counts + reasons).
          {
            const inc034: string[] = [
              `CREATE TABLE IF NOT EXISTS audit_execution_trace (
               id BIGSERIAL PRIMARY KEY,
               trace_id TEXT,
               job_id TEXT,
               url TEXT,
               stage VARCHAR(48) NOT NULL,
               elapsed_ms INTEGER,
               fields JSONB NOT NULL DEFAULT '{}'::jsonb,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_aet_trace ON audit_execution_trace(trace_id)`,
              `CREATE INDEX IF NOT EXISTS idx_aet_job ON audit_execution_trace(job_id)`,
              `CREATE INDEX IF NOT EXISTS idx_aet_stage_created ON audit_execution_trace(stage, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_aet_created ON audit_execution_trace(created_at DESC)`,
            ];
            await ensurePatchVersionTable(client);
            const inc034Hash = computePatchHash(inc034);
            const inc034Applied = await isPatchVersionApplied(client, inc034Hash);
            if (inc034Applied) {
              console.log(`[DB] Incremental patch 034 skipped, already applied`);
            } else {
              let ok034 = 0;
              let fail034 = 0;
              for (const stmt of inc034) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok034++;
                } catch (stmtErr: any) {
                  fail034++;
                  console.warn(`[DB] Inc034 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail034 === 0) {
                await recordPatchVersion(client, inc034Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc034Hash} NOT recorded: ${fail034} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 034 complete: ${ok034} applied, ${fail034} skipped`);
            }
          }

          // ── Incremental patch 035: native Postgres GraphRAG layer (evidence-bound) ──
          // Graph nodes/edges/communities for the GraphRAG indexer. Every node and
          // edge is HARD-BOUND to the immutable cite ledger via cite_ledger_id
          // (FK -> citation_ledger.id, the unique PK). evidence_hash is NOT unique,
          // so it cannot be an FK target; it is carried as a denormalized NOT NULL
          // traceability column. pgvector embedding columns + hnsw indexes are
          // applied per-statement and skipped gracefully if pgvector is unavailable.
          {
            const inc035: string[] = [
              `CREATE TABLE IF NOT EXISTS graph_nodes (
               id BIGSERIAL PRIMARY KEY,
               cite_ledger_id UUID NOT NULL REFERENCES citation_ledger(id) ON DELETE CASCADE,
               evidence_hash TEXT NOT NULL,
               scan_id UUID,
               node_type TEXT NOT NULL,
               label TEXT NOT NULL,
               norm_label TEXT NOT NULL,
               properties JSONB NOT NULL DEFAULT '{}'::jsonb,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE TABLE IF NOT EXISTS graph_edges (
               id BIGSERIAL PRIMARY KEY,
               cite_ledger_id UUID NOT NULL REFERENCES citation_ledger(id) ON DELETE CASCADE,
               evidence_hash TEXT NOT NULL,
               source_node_id BIGINT NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
               target_node_id BIGINT NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
               edge_type TEXT NOT NULL,
               weight DOUBLE PRECISION NOT NULL DEFAULT 1.0,
               properties JSONB NOT NULL DEFAULT '{}'::jsonb,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE TABLE IF NOT EXISTS graph_communities (
               id BIGSERIAL PRIMARY KEY,
               level INT NOT NULL DEFAULT 0,
               community_key TEXT NOT NULL,
               scan_id UUID,
               summary TEXT,
               evidence_hashes TEXT[] NOT NULL DEFAULT '{}',
               node_count INT NOT NULL DEFAULT 0,
               metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE (level, community_key)
             )`,
              `CREATE TABLE IF NOT EXISTS graph_community_membership (
               community_id BIGINT NOT NULL REFERENCES graph_communities(id) ON DELETE CASCADE,
               node_id BIGINT NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
               PRIMARY KEY (community_id, node_id)
             )`,
              // Dedup guards (idempotent indexing): one node per (cite, type, normalized label),
              // one edge per (source, target, type).
              `CREATE UNIQUE INDEX IF NOT EXISTS uq_graph_nodes_dedup ON graph_nodes(cite_ledger_id, node_type, norm_label)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS uq_graph_edges_dedup ON graph_edges(source_node_id, target_node_id, edge_type)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_nodes_evidence ON graph_nodes(evidence_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_nodes_scan ON graph_nodes(scan_id)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_nodes_type_label ON graph_nodes(node_type, norm_label)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_edges_source_target ON graph_edges(source_node_id, target_node_id)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_edges_evidence ON graph_edges(evidence_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_comm_scan ON graph_communities(scan_id)`,
              // pgvector embeddings, guarded by per-statement try/catch below.
              `ALTER TABLE graph_nodes ADD COLUMN IF NOT EXISTS embedding vector(1536)`,
              `ALTER TABLE graph_communities ADD COLUMN IF NOT EXISTS embedding vector(1536)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_nodes_embedding ON graph_nodes USING hnsw (embedding vector_cosine_ops)`,
              `CREATE INDEX IF NOT EXISTS idx_graph_comm_embedding ON graph_communities USING hnsw (embedding vector_cosine_ops)`,
            ];
            await ensurePatchVersionTable(client);
            const inc035Hash = computePatchHash(inc035);
            const inc035Applied = await isPatchVersionApplied(client, inc035Hash);
            if (inc035Applied) {
              console.log(`[DB] Incremental patch 035 skipped, already applied`);
            } else {
              let ok035 = 0;
              let fail035 = 0;
              for (const stmt of inc035) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok035++;
                } catch (stmtErr: any) {
                  fail035++;
                  console.warn(`[DB] Inc035 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail035 === 0) {
                await recordPatchVersion(client, inc035Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc035Hash} NOT recorded: ${fail035} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 035 complete: ${ok035} applied, ${fail035} skipped`);
            }
          }

          // ── Incremental patch 036: restore drift repair ─────────────────────────
          // The Neon→Railway data restore dropped several code-required tables, and
          // the "already initialized" short-circuit never recreated them, leaving the
          // platform in degraded mode (blank audits, empty benchmark, broken cite/
          // graph persistence). This hash-gated, per-statement-non-fatal patch creates
          // every confirmed-missing table idempotently, in FK-dependency order, so a
          // future restore self-heals on deploy instead of failing one feature at a time.
          {
            const inc036: string[] = [
              // credit_ledger (billing / MCP per-call charges)
              `CREATE TABLE IF NOT EXISTS credit_ledger (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               type VARCHAR(40) NOT NULL,
               delta NUMERIC(12,2) NOT NULL,
               source VARCHAR(30) NOT NULL,
               request_id TEXT,
               stripe_event_id TEXT,
               metadata JSONB,
               created_at TIMESTAMPTZ DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created ON credit_ledger(user_id, created_at DESC)`,
              // scans → claims → claim_clusters → cluster_members (graph ingestion)
              `CREATE TABLE IF NOT EXISTS scans (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
               url TEXT NOT NULL,
               status TEXT NOT NULL DEFAULT 'pending',
               execution_class TEXT,
               model_count SMALLINT DEFAULT 0,
               triple_check BOOLEAN DEFAULT FALSE,
               workspace_id UUID,
               created_at TIMESTAMPTZ DEFAULT now()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_scans_audit ON scans (audit_id)`,
              `CREATE TABLE IF NOT EXISTS claims (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               scan_id UUID REFERENCES scans(id) ON DELETE CASCADE,
               subject_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
               predicate TEXT NOT NULL,
               object_value TEXT,
               object_raw TEXT,
               object_number DOUBLE PRECISION,
               value_type TEXT,
               confidence REAL,
               domain_authority REAL,
               freshness REAL,
               source_url TEXT,
               embedding vector(768),
               workspace_id UUID,
               created_at TIMESTAMPTZ DEFAULT now()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_claims_scan ON claims (scan_id)`,
              `CREATE TABLE IF NOT EXISTS claim_clusters (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               subject_id TEXT REFERENCES entities(id) ON DELETE CASCADE,
               predicate TEXT NOT NULL,
               created_at TIMESTAMPTZ DEFAULT now(),
               UNIQUE (subject_id, predicate)
             )`,
              `CREATE TABLE IF NOT EXISTS cluster_members (
               cluster_id UUID NOT NULL REFERENCES claim_clusters(id) ON DELETE CASCADE,
               claim_id UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
               PRIMARY KEY (cluster_id, claim_id)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_cluster_members_claim ON cluster_members (claim_id)`,
              // citation_scheduled_jobs (citation scheduling loop)
              `CREATE TABLE IF NOT EXISTS citation_scheduled_jobs (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               target_url TEXT NOT NULL,
               niche TEXT,
               niche_keywords TEXT[] DEFAULT '{}',
               interval_hours INTEGER NOT NULL DEFAULT 24,
               is_active BOOLEAN NOT NULL DEFAULT TRUE,
               last_run_at TIMESTAMPTZ,
               next_run_at TIMESTAMPTZ,
               last_ranking_id VARCHAR(64),
               run_count INTEGER NOT NULL DEFAULT 0,
               created_at TIMESTAMPTZ DEFAULT NOW(),
               updated_at TIMESTAMPTZ DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_citation_sched_active ON citation_scheduled_jobs(is_active) WHERE is_active = TRUE`,
              // brand_mentions (mention digest)
              `CREATE TABLE IF NOT EXISTS brand_mentions (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               brand TEXT NOT NULL,
               domain TEXT NOT NULL DEFAULT '',
               source VARCHAR(50) NOT NULL,
               url TEXT NOT NULL,
               title TEXT,
               snippet TEXT,
               sentiment VARCHAR(10) DEFAULT 'neutral',
               workspace_id UUID,
               detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE(user_id, source, url)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_brand_mentions_user_brand ON brand_mentions(user_id, LOWER(brand), detected_at DESC)`,
              // visibility_events (SonarBenchmark source table)
              `CREATE TABLE IF NOT EXISTS visibility_events (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               scan_id TEXT,
               entity TEXT NOT NULL,
               prompt TEXT NOT NULL,
               model_used TEXT NOT NULL,
               cited_sources TEXT[] NOT NULL DEFAULT '{}',
               missing_sources TEXT[] NOT NULL DEFAULT '{}',
               position_rank INTEGER,
               entity_present BOOLEAN NOT NULL DEFAULT FALSE,
               raw_answer TEXT,
               probed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_visibility_events_entity_probed ON visibility_events(LOWER(entity), probed_at DESC)`,
              // RLS parity with the rest of the schema (service role bypasses; permissive policy as safety net)
              `DO $$
              DECLARE t TEXT;
              BEGIN
                FOREACH t IN ARRAY ARRAY['credit_ledger','scans','claims','claim_clusters','cluster_members','citation_scheduled_jobs','brand_mentions','visibility_events'] LOOP
                  IF to_regclass('public.' || t) IS NOT NULL THEN
                    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
                    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
                    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='app_service_all') THEN
                      EXECUTE format('CREATE POLICY app_service_all ON public.%I USING (true) WITH CHECK (true)', t);
                    END IF;
                  END IF;
                END LOOP;
              END
              $$`,
            ];
            await ensurePatchVersionTable(client);
            const inc036Hash = computePatchHash(inc036);
            const inc036Applied = await isPatchVersionApplied(client, inc036Hash);
            if (inc036Applied) {
              console.log(`[DB] Incremental patch 036 skipped, already applied`);
            } else {
              let ok036 = 0;
              let fail036 = 0;
              for (const stmt of inc036) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok036++;
                } catch (stmtErr: any) {
                  fail036++;
                  console.warn(`[DB] Inc036 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 120)}`);
                }
              }
              if (fail036 === 0) {
                await recordPatchVersion(client, inc036Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc036Hash} NOT recorded: ${fail036} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 036 complete: ${ok036} applied, ${fail036} skipped`);
            }
          }

          // ── Incremental patch 037: AI model invocation telemetry ────────────────
          // Per-call observability for every model inference (success rate, latency,
          // token usage, model+version) plus a per-(model,org,day) rollup that the
          // SLA / token-anomaly / billing-reconciliation queries read instead of the
          // raw rows. Closes the Token Governance + Model Governance + per-model
          // reliability gaps. Capture is best-effort and never blocks inference.
          {
            const inc037: string[] = [
              `CREATE TABLE IF NOT EXISTS model_invocations (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               request_id TEXT,
               trace_id TEXT,
               org_id UUID,
               user_id UUID,
               provider TEXT NOT NULL,
               model_id TEXT NOT NULL,
               model_version TEXT,
               purpose TEXT,
               http_status INTEGER,
               error_code TEXT,
               success BOOLEAN NOT NULL DEFAULT TRUE,
               latency_ms INTEGER,
               tokens_prompt INTEGER NOT NULL DEFAULT 0,
               tokens_completion INTEGER NOT NULL DEFAULT 0,
               tokens_total INTEGER NOT NULL DEFAULT 0,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_model_invocations_model_created ON model_invocations(model_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_model_invocations_org_created ON model_invocations(org_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_model_invocations_created ON model_invocations(created_at DESC)`,
              // Per (model, org, day) rollup, SLA + anomaly + reconciliation source.
              `CREATE TABLE IF NOT EXISTS model_usage_daily (
               day DATE NOT NULL,
               model_id TEXT NOT NULL,
               org_id UUID,
               requests INTEGER NOT NULL DEFAULT 0,
               successes INTEGER NOT NULL DEFAULT 0,
               failures INTEGER NOT NULL DEFAULT 0,
               tokens_prompt BIGINT NOT NULL DEFAULT 0,
               tokens_completion BIGINT NOT NULL DEFAULT 0,
               tokens_total BIGINT NOT NULL DEFAULT 0,
               latency_ms_sum BIGINT NOT NULL DEFAULT 0,
               latency_ms_max INTEGER NOT NULL DEFAULT 0,
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               PRIMARY KEY (day, model_id, org_id)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_model_usage_daily_day ON model_usage_daily(day DESC)`,
              // model_usage_daily org_id is part of the PK; NULL org needs a unique
              // partial index so the upsert ON CONFLICT works for system calls.
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_model_usage_daily_nullorg ON model_usage_daily(day, model_id) WHERE org_id IS NULL`,
              `DO $$
              BEGIN
                IF to_regclass('public.model_invocations') IS NOT NULL THEN
                  EXECUTE 'ALTER TABLE public.model_invocations ENABLE ROW LEVEL SECURITY';
                  EXECUTE 'ALTER TABLE public.model_invocations FORCE ROW LEVEL SECURITY';
                  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='model_invocations' AND policyname='app_service_all') THEN
                    EXECUTE 'CREATE POLICY app_service_all ON public.model_invocations USING (true) WITH CHECK (true)';
                  END IF;
                END IF;
                IF to_regclass('public.model_usage_daily') IS NOT NULL THEN
                  EXECUTE 'ALTER TABLE public.model_usage_daily ENABLE ROW LEVEL SECURITY';
                  EXECUTE 'ALTER TABLE public.model_usage_daily FORCE ROW LEVEL SECURITY';
                  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='model_usage_daily' AND policyname='app_service_all') THEN
                    EXECUTE 'CREATE POLICY app_service_all ON public.model_usage_daily USING (true) WITH CHECK (true)';
                  END IF;
                END IF;
              END
              $$`,
            ];
            await ensurePatchVersionTable(client);
            const inc037Hash = computePatchHash(inc037);
            const inc037Applied = await isPatchVersionApplied(client, inc037Hash);
            if (inc037Applied) {
              console.log(`[DB] Incremental patch 037 skipped, already applied`);
            } else {
              let ok037 = 0;
              let fail037 = 0;
              for (const stmt of inc037) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok037++;
                } catch (stmtErr: any) {
                  fail037++;
                  console.warn(`[DB] Inc037 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 120)}`);
                }
              }
              if (fail037 === 0) {
                await recordPatchVersion(client, inc037Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc037Hash} NOT recorded: ${fail037} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 037 complete: ${ok037} applied, ${fail037} skipped`);
            }
          }

          // ── Incremental patch 038: GraphRAG schema alignment ────────────────────
          // Patch 035 (already applied in prod) carries the evidence-bound graph
          // tables. This additive patch brings the live schema fully in line with the
          // reviewed GraphRAG spec without mutating 035 (which is hash-gated): node
          // mutation tracking (updated_at + trigger), weighted community membership,
          // and a node_type taxonomy CHECK. Each statement is idempotent / guarded so
          // re-running is a no-op. The indexer must emit node_type ∈ the CHECK set.
          {
            const inc038: string[] = [
              // 1. graph_nodes.updated_at + BEFORE UPDATE trigger (node mutation tracking)
              `ALTER TABLE graph_nodes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
              `CREATE OR REPLACE FUNCTION update_graph_nodes_timestamp()
               RETURNS TRIGGER AS $graph_ts$
               BEGIN
                 NEW.updated_at = NOW();
                 RETURN NEW;
               END;
               $graph_ts$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_graph_nodes_updated ON graph_nodes`,
              `CREATE TRIGGER trg_graph_nodes_updated
               BEFORE UPDATE ON graph_nodes
               FOR EACH ROW EXECUTE FUNCTION update_graph_nodes_timestamp()`,
              // 2. weighted community membership (Leiden membership strength)
              `ALTER TABLE graph_community_membership ADD COLUMN IF NOT EXISTS membership_score DOUBLE PRECISION NOT NULL DEFAULT 1.0`,
              // 3. node_type taxonomy CHECK, added only if absent and no row violates it,
              //    so it never fails the migration on legacy data.
              `DO $graph_check$
               BEGIN
                 IF to_regclass('public.graph_nodes') IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM pg_constraint
                      WHERE conname = 'graph_nodes_node_type_check'
                        AND conrelid = 'graph_nodes'::regclass
                    )
                    AND NOT EXISTS (
                      SELECT 1 FROM graph_nodes
                      WHERE node_type NOT IN ('brand','entity','page','claim','topic','signal')
                    )
                 THEN
                   ALTER TABLE graph_nodes
                     ADD CONSTRAINT graph_nodes_node_type_check
                     CHECK (node_type IN ('brand','entity','page','claim','topic','signal'));
                 END IF;
               END
               $graph_check$`,
            ];
            await ensurePatchVersionTable(client);
            const inc038Hash = computePatchHash(inc038);
            const inc038Applied = await isPatchVersionApplied(client, inc038Hash);
            if (inc038Applied) {
              console.log(`[DB] Incremental patch 038 skipped, already applied`);
            } else {
              let ok038 = 0;
              let fail038 = 0;
              for (const stmt of inc038) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok038++;
                } catch (stmtErr: any) {
                  fail038++;
                  console.warn(`[DB] Inc038 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail038 === 0) {
                await recordPatchVersion(client, inc038Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc038Hash} NOT recorded: ${fail038} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 038 complete: ${ok038} applied, ${fail038} skipped`);
            }
          }

          // ── Incremental patch 039: referral tables restore repair ───────────────
          // The Neon→Railway restore dropped the referral tables (not covered by the
          // schema-readiness check), so /api/auth/referral/me 500'd and the Profile
          // referral section showed "Referral data unavailable". Recreate them in FK
          // order, idempotently, with RLS, same self-heal pattern as patch 036.
          {
            const inc039: string[] = [
              `CREATE TABLE IF NOT EXISTS referral_codes (
               user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
               code VARCHAR(24) UNIQUE NOT NULL,
               created_at TIMESTAMPTZ DEFAULT NOW(),
               updated_at TIMESTAMPTZ DEFAULT NOW()
             )`,
              `CREATE TABLE IF NOT EXISTS referral_attributions (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               referrer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               referred_user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               referral_code VARCHAR(24) NOT NULL,
               status VARCHAR(20) NOT NULL DEFAULT 'pending',
               credits_awarded_referrer INT NOT NULL DEFAULT 0,
               credits_awarded_referred INT NOT NULL DEFAULT 0,
               rejected_reason TEXT,
               created_at TIMESTAMPTZ DEFAULT NOW(),
               awarded_at TIMESTAMPTZ,
               updated_at TIMESTAMPTZ DEFAULT NOW(),
               UNIQUE(referrer_user_id, referred_user_id)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_referral_attr_referrer ON referral_attributions(referrer_user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_referral_attr_referred ON referral_attributions(referred_user_id)`,
              `CREATE TABLE IF NOT EXISTS referral_credit_ledger (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               counterparty_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
               attribution_id UUID REFERENCES referral_attributions(id) ON DELETE SET NULL,
               delta_credits INT NOT NULL,
               reason VARCHAR(80) NOT NULL,
               created_at TIMESTAMPTZ DEFAULT NOW()
             )`,
              `DO $referral_rls$
              DECLARE t TEXT;
              BEGIN
                FOREACH t IN ARRAY ARRAY['referral_codes','referral_attributions','referral_credit_ledger'] LOOP
                  IF to_regclass('public.' || t) IS NOT NULL THEN
                    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
                    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
                    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='app_service_all') THEN
                      EXECUTE format('CREATE POLICY app_service_all ON public.%I USING (true) WITH CHECK (true)', t);
                    END IF;
                  END IF;
                END LOOP;
              END
              $referral_rls$`,
            ];
            await ensurePatchVersionTable(client);
            const inc039Hash = computePatchHash(inc039);
            const inc039Applied = await isPatchVersionApplied(client, inc039Hash);
            if (inc039Applied) {
              console.log(`[DB] Incremental patch 039 skipped, already applied`);
            } else {
              let ok039 = 0;
              let fail039 = 0;
              for (const stmt of inc039) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok039++;
                } catch (stmtErr: any) {
                  fail039++;
                  console.warn(`[DB] Inc039 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail039 === 0) {
                await recordPatchVersion(client, inc039Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc039Hash} NOT recorded: ${fail039} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 039 complete: ${ok039} applied, ${fail039} skipped`);
            }
          }

          // ── Incremental patch 040: billing tables restore repair ─────────────────
          // The subscriptions/payments/usage tables live in the bootstrap CREATE
          // batch, which is skipped on already-initialized (restored) databases,
          // so a DB restored from a snapshot taken before they were added lacks
          // them, and BillingReconciliation logs `relation "subscriptions" does not
          // exist`. Recreate them idempotently (mirrors the bootstrap definitions).
          {
            const inc040: string[] = [
              `CREATE TABLE IF NOT EXISTS payments (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               stripe_customer_id VARCHAR(255),
               stripe_subscription_id VARCHAR(255),
               plan VARCHAR(50),
               status VARCHAR(50),
               current_period_start TIMESTAMPTZ,
               current_period_end TIMESTAMPTZ,
               last_synced_at TIMESTAMPTZ,
               stripe_last_event_id VARCHAR(255),
               created_at TIMESTAMPTZ DEFAULT NOW(),
               updated_at TIMESTAMPTZ DEFAULT NOW()
             )`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_last_event_id ON payments(stripe_last_event_id) WHERE stripe_last_event_id IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS subscriptions (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               stripe_subscription_id VARCHAR(255) UNIQUE NOT NULL,
               status VARCHAR(40) NOT NULL,
               price_id VARCHAR(255),
               current_period_end TIMESTAMPTZ,
               created_at TIMESTAMPTZ DEFAULT NOW(),
               updated_at TIMESTAMPTZ DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status)`,
              `CREATE TABLE IF NOT EXISTS usage (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
               audits_used INT NOT NULL DEFAULT 0,
               period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               period_end TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '1 month'),
               created_at TIMESTAMPTZ DEFAULT NOW(),
               updated_at TIMESTAMPTZ DEFAULT NOW()
             )`,
            ];
            const inc040Hash = computePatchHash(inc040);
            const inc040Applied = await isPatchVersionApplied(client, inc040Hash);
            if (inc040Applied) {
              console.log(`[DB] Incremental patch 040 skipped, already applied`);
            } else {
              let ok040 = 0;
              let fail040 = 0;
              for (const stmt of inc040) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok040++;
                } catch (stmtErr: any) {
                  fail040++;
                  console.warn(`[DB] Inc040 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail040 === 0) {
                await recordPatchVersion(client, inc040Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc040Hash} NOT recorded: ${fail040} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 040 complete: ${ok040} applied, ${fail040} skipped`);
            }
          }

          // ── Incremental patch 041: audit evidence persistence reconciliation ────────
          // Restored databases may have audit_rule_results without audit_run_id, or
          // with audit_id NOT NULL even when queue audit IDs are not rows in audits.
          // The audit worker must never lose ledger evidence because this secondary
          // table drifted, so reconcile the table before workers start.
          try {
            const inc041: string[] = [
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS audit_run_id UUID`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS audit_id UUID`,
              `ALTER TABLE audit_rule_results ALTER COLUMN audit_id DROP NOT NULL`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS description TEXT`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS score_impact NUMERIC(5,2) DEFAULT 0`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS hard_blocker BOOLEAN DEFAULT FALSE`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS evidence_ids_json JSONB DEFAULT '[]'::jsonb`,
              `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS remediation_key VARCHAR(80)`,
              `ALTER TABLE scan_runs ALTER COLUMN audit_id DROP NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_audit_rule_results_run ON audit_rule_results(audit_run_id)`,
              `CREATE INDEX IF NOT EXISTS idx_scan_runs_audit_nullable ON scan_runs(audit_id) WHERE audit_id IS NOT NULL`,
            ];
            const inc041Hash = computePatchHash(inc041);
            const inc041Applied = await isPatchVersionApplied(client, inc041Hash);
            if (inc041Applied) {
              console.log(`[DB] Incremental patch 041 skipped, already applied`);
            } else {
              let ok041 = 0;
              let fail041 = 0;
              for (const stmt of inc041) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok041++;
                } catch (stmtErr: any) {
                  fail041++;
                  console.warn(`[DB] Inc041 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail041 === 0) {
                await recordPatchVersion(client, inc041Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc041Hash} NOT recorded: ${fail041} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 041 complete: ${ok041} applied, ${fail041} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 041 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 042: billing entitlement tables + subscriptions cols ──
          // The canonical entitlement service (services/entitlements.ts) queries
          // workspace_usage and one_time_purchases, and reads plan_key /
          // billing_interval / workspace_id / current_period_start / trial_end /
          // cancel_at_period_end / stripe_customer_id / stripe_price_id from
          // subscriptions. Those two tables are never created in the bootstrap, and
          // the subscriptions ALTERs live in the bootstrap batch that the
          // already-initialized short-circuit skips, so on restored databases
          // getWorkspaceEntitlements() throws and every workspace silently falls
          // back to observer. Create/extend them idempotently here.
          try {
            const inc042: string[] = [
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS workspace_id UUID`,
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT`,
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS stripe_price_id TEXT`,
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_key TEXT`,
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_interval TEXT`,
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS current_period_start TIMESTAMPTZ`,
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN DEFAULT FALSE`,
              `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_end TIMESTAMPTZ`,
              `CREATE INDEX IF NOT EXISTS idx_subscriptions_workspace_status ON subscriptions(workspace_id, status, updated_at DESC)`,
              `CREATE TABLE IF NOT EXISTS workspace_usage (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               workspace_id UUID NOT NULL,
               usage_key TEXT NOT NULL,
               period_start TIMESTAMPTZ NOT NULL,
               period_end TIMESTAMPTZ NOT NULL,
               used_count INTEGER NOT NULL DEFAULT 0,
               limit_count INTEGER NOT NULL DEFAULT 0,
               source_plan_key TEXT,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE (workspace_id, usage_key, period_start, period_end)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_workspace_usage_lookup ON workspace_usage(workspace_id, usage_key, period_end DESC)`,
              `CREATE TABLE IF NOT EXISTS one_time_purchases (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               workspace_id UUID,
               user_id UUID NOT NULL,
               plan_key TEXT NOT NULL,
               stripe_customer_id TEXT,
               stripe_session_id TEXT UNIQUE,
               stripe_payment_intent_id TEXT,
               stripe_price_id TEXT,
               status TEXT NOT NULL DEFAULT 'active',
               purchased_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               expires_at TIMESTAMPTZ,
               metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_one_time_purchases_owner ON one_time_purchases(user_id, plan_key, status, expires_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_one_time_purchases_workspace ON one_time_purchases(workspace_id, status, expires_at DESC)`,
            ];
            const inc042Hash = computePatchHash(inc042);
            const inc042Applied = await isPatchVersionApplied(client, inc042Hash);
            if (inc042Applied) {
              console.log(`[DB] Incremental patch 042 skipped, already applied`);
            } else {
              let ok042 = 0;
              let fail042 = 0;
              for (const stmt of inc042) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok042++;
                } catch (stmtErr: any) {
                  fail042++;
                  console.warn(`[DB] Inc042 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail042 === 0) {
                await recordPatchVersion(client, inc042Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc042Hash} NOT recorded: ${fail042} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 042 complete: ${ok042} applied, ${fail042} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 042 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 043: users billing/test columns restore repair ───────
          // These user columns are added only via the bootstrap additive-ALTER batch,
          // which the already-initialized short-circuit skips on restored DBs. The
          // billing reconciliation reads u.is_test and u.stripe_subscription_id, and the
          // entitlement fallback reads u.tier; without these columns the reconciliation
          // query errors (`column u.is_test does not exist`). Add them idempotently.
          try {
            const inc043: string[] = [
              `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_test BOOLEAN DEFAULT FALSE`,
              `ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id VARCHAR(255)`,
              `ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id VARCHAR(255)`,
              `ALTER TABLE users ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ`,
              `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_reset_date TIMESTAMPTZ`,
            ];
            const inc043Hash = computePatchHash(inc043);
            const inc043Applied = await isPatchVersionApplied(client, inc043Hash);
            if (inc043Applied) {
              console.log(`[DB] Incremental patch 043 skipped, already applied`);
            } else {
              let ok043 = 0;
              let fail043 = 0;
              for (const stmt of inc043) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok043++;
                } catch (stmtErr: any) {
                  fail043++;
                  console.warn(`[DB] Inc043 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail043 === 0) {
                await recordPatchVersion(client, inc043Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc043Hash} NOT recorded: ${fail043} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 043 complete: ${ok043} applied, ${fail043} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 043 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 043e: evidence credit ledger ───────────────────
          // Immutable reserve/commit/release ledger for Evidence Credits. This is
          // the billing-grade trace surface for multimodal extraction metering.
          try {
            const inc043e: string[] = [
              `CREATE TABLE IF NOT EXISTS evidence_credit_ledger (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
               evidence_entry_id UUID,
               event_type TEXT NOT NULL CHECK (event_type IN ('RESERVE', 'COMMIT', 'RELEASE', 'REFUND', 'ADJUSTMENT')),
               source_type TEXT NOT NULL CHECK (source_type IN ('HTML_EXTRACTION', 'IMAGE_OCR', 'PDF_PAGE', 'VIDEO_MINUTE', 'AUDIO_TRANSCRIPT')),
               quantity INTEGER NOT NULL DEFAULT 0,
               multiplier INTEGER NOT NULL DEFAULT 1,
               final_cost INTEGER NOT NULL DEFAULT 0,
              included_credit_amount INTEGER NOT NULL DEFAULT 0,
              purchased_credit_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
              purchased_credit_reservation_id UUID,
              funding_source TEXT,
               billing_period TEXT NOT NULL,
               idempotency_key TEXT NOT NULL,
               reservation_key TEXT NOT NULL,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE (workspace_id, idempotency_key)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_evidence_credit_ledger_reservation ON evidence_credit_ledger(workspace_id, reservation_key, created_at ASC)`,
              `CREATE INDEX IF NOT EXISTS idx_evidence_credit_ledger_billing_period ON evidence_credit_ledger(workspace_id, billing_period, event_type, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_evidence_credit_ledger_audit ON evidence_credit_ledger(audit_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_evidence_credit_ledger_evidence_entry ON evidence_credit_ledger(evidence_entry_id, created_at DESC)`,
            ];
            const inc043eHash = computePatchHash(inc043e);
            const inc043eApplied = await isPatchVersionApplied(client, inc043eHash);
            if (inc043eApplied) {
              console.log(`[DB] Incremental patch 043e skipped, already applied`);
            } else {
              let ok043e = 0;
              let fail043e = 0;
              for (const stmt of inc043e) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok043e++;
                } catch (stmtErr: any) {
                  fail043e++;
                  console.warn(`[DB] Inc043e stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail043e === 0) {
                await recordPatchVersion(client, inc043eHash);
              } else {
                console.error(
                  `[DB] Patch ${inc043eHash} NOT recorded: ${fail043e} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 043e complete: ${ok043e} applied, ${fail043e} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 043e skipped due to error: ${err?.message || 'unknown error'}`);
          }

          try {
            const inc043f: string[] = [
              `ALTER TABLE evidence_credit_ledger ADD COLUMN IF NOT EXISTS included_credit_amount INTEGER NOT NULL DEFAULT 0`,
              `ALTER TABLE evidence_credit_ledger ADD COLUMN IF NOT EXISTS purchased_credit_amount NUMERIC(12,2) NOT NULL DEFAULT 0`,
              `ALTER TABLE evidence_credit_ledger ADD COLUMN IF NOT EXISTS purchased_credit_reservation_id UUID`,
              `ALTER TABLE evidence_credit_ledger ADD COLUMN IF NOT EXISTS funding_source TEXT`,
            ];
            const inc043fHash = computePatchHash(inc043f);
            const inc043fApplied = await isPatchVersionApplied(client, inc043fHash);
            if (inc043fApplied) {
              console.log(`[DB] Incremental patch 043f skipped, already applied`);
            } else {
              let ok043f = 0;
              let fail043f = 0;
              for (const stmt of inc043f) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok043f++;
                } catch (stmtErr: any) {
                  fail043f++;
                  console.warn(`[DB] Inc043f stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail043f === 0) {
                await recordPatchVersion(client, inc043fHash);
              } else {
                console.error(`[DB] Patch ${inc043fHash} NOT recorded: ${fail043f} statement(s) failed - will retry on next boot`);
              }
              console.log(`[DB] Incremental patch 043f complete: ${ok043f} applied, ${fail043f} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 043f skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 044: multi-agent teams orchestration traceability ──
          // Lightweight native orchestration storage for coordinated agent teams. The
          // tables distinguish workspace-member deployed teams from agent-runtime
          // execution traces, while preserving evidence traceability through scan_id,
          // citation hashes, and optional cite-ledger FK rows.
          try {
            const inc044: string[] = [
              `CREATE TABLE IF NOT EXISTS user_agent_teams (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
               name TEXT NOT NULL,
               description TEXT,
               blueprint_key TEXT NOT NULL,
               status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'error', 'completed')),
               schedule JSONB,
               config JSONB NOT NULL DEFAULT '{}'::jsonb,
               metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
               last_run_at TIMESTAMPTZ,
               next_run_at TIMESTAMPTZ,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE TABLE IF NOT EXISTS team_agents (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               team_id UUID NOT NULL REFERENCES user_agent_teams(id) ON DELETE CASCADE,
               agent_key TEXT NOT NULL,
               name TEXT NOT NULL,
               role TEXT NOT NULL,
               order_index INT NOT NULL DEFAULT 0,
               system_prompt TEXT,
               config JSONB NOT NULL DEFAULT '{}'::jsonb,
               status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'error')),
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE (team_id, agent_key)
             )`,
              `CREATE TABLE IF NOT EXISTS agent_orchestrations (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               team_id UUID NOT NULL REFERENCES user_agent_teams(id) ON DELETE CASCADE,
               scan_id UUID REFERENCES scans(id) ON DELETE SET NULL,
               status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
               trigger_type TEXT NOT NULL DEFAULT 'scheduled' CHECK (trigger_type IN ('scheduled', 'manual', 'webhook', 'event')),
               started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               completed_at TIMESTAMPTZ,
               duration_ms INT,
               input_context JSONB,
               final_output TEXT,
               final_score INT CHECK (final_score IS NULL OR (final_score >= 0 AND final_score <= 100)),
               metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
               error_message TEXT
             )`,
              `CREATE TABLE IF NOT EXISTS agent_execution_steps (
               id BIGSERIAL PRIMARY KEY,
               orchestration_id UUID NOT NULL REFERENCES agent_orchestrations(id) ON DELETE CASCADE,
               team_agent_id UUID NOT NULL REFERENCES team_agents(id) ON DELETE CASCADE,
               cite_ledger_id UUID REFERENCES citation_ledger(id) ON DELETE SET NULL,
               scan_id UUID REFERENCES scans(id) ON DELETE SET NULL,
               step_status TEXT NOT NULL DEFAULT 'completed' CHECK (step_status IN ('pending', 'running', 'completed', 'failed')),
               started_at TIMESTAMPTZ,
               completed_at TIMESTAMPTZ,
               input_prompt TEXT,
               output_content TEXT,
               tokens_used INT,
               model_used TEXT,
               evidence_hashes TEXT[] NOT NULL DEFAULT '{}',
               citations_used JSONB,
               metadata JSONB NOT NULL DEFAULT '{}'::jsonb
             )`,
              `CREATE TABLE IF NOT EXISTS agent_execution_step_citations (
               step_id BIGINT NOT NULL REFERENCES agent_execution_steps(id) ON DELETE CASCADE,
               cite_ledger_id UUID NOT NULL REFERENCES citation_ledger(id) ON DELETE CASCADE,
               evidence_hash TEXT NOT NULL,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               PRIMARY KEY (step_id, cite_ledger_id)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_user_agent_teams_user ON user_agent_teams(user_id, status)`,
              `CREATE INDEX IF NOT EXISTS idx_user_agent_teams_workspace ON user_agent_teams(workspace_id, status) WHERE workspace_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_user_agent_teams_next_run ON user_agent_teams(next_run_at) WHERE status = 'active'`,
              `CREATE INDEX IF NOT EXISTS idx_team_agents_team ON team_agents(team_id, order_index)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_orchestrations_team ON agent_orchestrations(team_id, started_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_orchestrations_scan ON agent_orchestrations(scan_id) WHERE scan_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_agent_execution_steps_orch ON agent_execution_steps(orchestration_id)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_execution_steps_cite ON agent_execution_steps(cite_ledger_id) WHERE cite_ledger_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_agent_execution_steps_scan ON agent_execution_steps(scan_id) WHERE scan_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_agent_execution_step_citations_cite ON agent_execution_step_citations(cite_ledger_id)`,
              `CREATE OR REPLACE FUNCTION update_agent_teams_timestamp()
             RETURNS TRIGGER AS $$
             BEGIN
               NEW.updated_at = NOW();
               RETURN NEW;
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_user_agent_teams_updated ON user_agent_teams`,
              `CREATE TRIGGER trg_user_agent_teams_updated
             BEFORE UPDATE ON user_agent_teams
             FOR EACH ROW EXECUTE FUNCTION update_agent_teams_timestamp()`,
            ];
            const inc044Hash = computePatchHash(inc044);
            const inc044Applied = await isPatchVersionApplied(client, inc044Hash);
            if (inc044Applied) {
              console.log(`[DB] Incremental patch 044 skipped, already applied`);
            } else {
              let ok044 = 0;
              let fail044 = 0;
              for (const stmt of inc044) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok044++;
                } catch (stmtErr: any) {
                  fail044++;
                  console.warn(`[DB] Inc044 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail044 === 0) {
                await recordPatchVersion(client, inc044Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc044Hash} NOT recorded: ${fail044} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 044 complete: ${ok044} applied, ${fail044} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 044 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 045: dataset pipeline + citations restore repair ──
          // dataset_entries, dataset_citations and citations live in the bootstrap
          // CREATE batch, which is skipped on already-initialized / restored
          // databases. A DB restored from a snapshot taken before they were added
          // (or where the bootstrap batch aborted partway) lacks them, producing
          // repeating `relation "dataset_entries"/"citations" does not exist`
          // errors and silently dropping every dataset-capture insert. Recreate
          // them idempotently here so they exist even though the main patch hash is
          // already applied. The vertical CHECK is widened to the full DatasetVertical
          // enum (see datasetPipeline.ts) — the previous 3-value constraint did not
          // match the application and would have rejected citation_remediation /
          // ecommerce_visibility rows even once the table existed.
          try {
            const inc045: string[] = [
              `CREATE TABLE IF NOT EXISTS dataset_entries (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL,
               vertical VARCHAR(30) NOT NULL CHECK (vertical IN ('ai_governance','incident_response','agentic_interaction','citation_remediation','ecommerce_visibility')),
               stage VARCHAR(20) NOT NULL DEFAULT 'ingested' CHECK (stage IN ('ingested','annotated','synthesized','audited')),
               origin VARCHAR(12) NOT NULL DEFAULT 'real' CHECK (origin IN ('real','synthetic')),
               source_url TEXT NOT NULL DEFAULT '',
               title TEXT NOT NULL DEFAULT '',
               content TEXT NOT NULL DEFAULT '',
               labels JSONB NOT NULL DEFAULT '{}'::jsonb,
               ground_truth JSONB,
               audit_hash VARCHAR(64),
               provenance_jsonld JSONB,
               confidence FLOAT NOT NULL DEFAULT 0,
               human_reviewed BOOLEAN NOT NULL DEFAULT FALSE,
               tags TEXT[] NOT NULL DEFAULT '{}',
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS source_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL`,
              `ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS source_dedupe_key VARCHAR(128)`,
              `CREATE INDEX IF NOT EXISTS idx_dataset_entries_user ON dataset_entries(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_dataset_entries_vertical ON dataset_entries(vertical)`,
              `CREATE INDEX IF NOT EXISTS idx_dataset_entries_stage ON dataset_entries(stage)`,
              `CREATE INDEX IF NOT EXISTS idx_dataset_entries_origin ON dataset_entries(origin)`,
              `CREATE INDEX IF NOT EXISTS idx_dataset_entries_audit_hash ON dataset_entries(audit_hash) WHERE audit_hash IS NOT NULL`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_dataset_entries_audit_dedupe_unique ON dataset_entries(user_id, source_audit_id, source_dedupe_key) WHERE source_audit_id IS NOT NULL AND source_dedupe_key IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS dataset_citations (
               id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
               dataset_entry_id    UUID         NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
               user_id             UUID         NOT NULL,
               retrieval_event_id  TEXT         NOT NULL DEFAULT '',
               citation_hash       TEXT         NOT NULL,
               authority_weight    FLOAT        NOT NULL DEFAULT 0,
               source_url          TEXT         NOT NULL DEFAULT '',
               model_id            TEXT,
               vertical            VARCHAR(30),
               created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
               CONSTRAINT uq_dataset_citations_hash UNIQUE (citation_hash)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_dc_entry      ON dataset_citations(dataset_entry_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_dc_user       ON dataset_citations(user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_dc_retrieval  ON dataset_citations(retrieval_event_id)`,
              `CREATE TABLE IF NOT EXISTS citations (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
               extracted_entity_id UUID REFERENCES extracted_entities(id) ON DELETE SET NULL,
               url_hash TEXT NOT NULL,
               source TEXT,
               target_entity TEXT,
               mention_count INT NOT NULL DEFAULT 1,
               confidence DOUBLE PRECISION,
               context JSONB,
               run_id UUID,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `ALTER TABLE citations ADD COLUMN IF NOT EXISTS run_id UUID`,
              `CREATE INDEX IF NOT EXISTS idx_citations_url_hash ON citations(url_hash)`,
              `CREATE INDEX IF NOT EXISTS idx_citations_source ON citations(source)`,
              `CREATE INDEX IF NOT EXISTS idx_citations_target_entity ON citations(target_entity)`,
              `CREATE INDEX IF NOT EXISTS idx_citations_run_id ON citations(run_id)`,
            ];
            await ensurePatchVersionTable(client);
            const inc045Hash = computePatchHash(inc045);
            const inc045Applied = await isPatchVersionApplied(client, inc045Hash);
            if (inc045Applied) {
              console.log(`[DB] Incremental patch 045 skipped, already applied`);
            } else {
              let ok045 = 0;
              let fail045 = 0;
              for (const stmt of inc045) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok045++;
                } catch (stmtErr: any) {
                  fail045++;
                  console.warn(`[DB] Inc045 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail045 === 0) {
                await recordPatchVersion(client, inc045Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc045Hash} NOT recorded: ${fail045} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 045 complete: ${ok045} applied, ${fail045} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 045 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 046: user agent deployments + execution trace ──
          // Mirrors migrations/034_user_agent_deployments.sql for already-initialized
          // databases, MINUS the Supabase-style auth.uid() RLS policies (this runs on
          // self-managed Postgres with no `auth` schema; RLS is enforced app-side, the
          // same way the sibling user_agent_teams table is). userAgentService.ts polls
          // user_agents on a schedule, so its absence floods logs with
          // `relation "user_agents" does not exist`.
          try {
            const inc046: string[] = [
              `CREATE TABLE IF NOT EXISTS user_agents (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
               name TEXT NOT NULL,
               blueprint_key TEXT NOT NULL CHECK (blueprint_key IN ('competitor-monitor', 'citation-guardian', 'brand-sentinel')),
               description TEXT,
               config JSONB NOT NULL DEFAULT '{}'::jsonb,
               status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'error')),
               last_run_at TIMESTAMPTZ,
               next_run_at TIMESTAMPTZ,
               metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_user_agents_user_created ON user_agents(user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_user_agents_due ON user_agents(next_run_at ASC) WHERE status = 'active' AND next_run_at IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS agent_executions (
               id BIGSERIAL PRIMARY KEY,
               user_agent_id UUID NOT NULL REFERENCES user_agents(id) ON DELETE CASCADE,
               audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
               status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'completed', 'failed')),
               output_summary TEXT,
               evidence_hashes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
               ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               completed_at TIMESTAMPTZ,
               metadata JSONB NOT NULL DEFAULT '{}'::jsonb
             )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_executions_agent_ran ON agent_executions(user_agent_id, ran_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_executions_audit ON agent_executions(audit_id) WHERE audit_id IS NOT NULL`,
              `CREATE OR REPLACE FUNCTION touch_user_agents_updated_at()
             RETURNS TRIGGER AS $$
             BEGIN
               NEW.updated_at = NOW();
               RETURN NEW;
             END;
             $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_user_agents_updated_at ON user_agents`,
              `CREATE TRIGGER trg_user_agents_updated_at
               BEFORE UPDATE ON user_agents
               FOR EACH ROW
               EXECUTE FUNCTION touch_user_agents_updated_at()`,
            ];
            await ensurePatchVersionTable(client);
            const inc046Hash = computePatchHash(inc046);
            const inc046Applied = await isPatchVersionApplied(client, inc046Hash);
            if (inc046Applied) {
              console.log(`[DB] Incremental patch 046 skipped, already applied`);
            } else {
              let ok046 = 0;
              let fail046 = 0;
              for (const stmt of inc046) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok046++;
                } catch (stmtErr: any) {
                  fail046++;
                  console.warn(`[DB] Inc046 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail046 === 0) {
                await recordPatchVersion(client, inc046Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc046Hash} NOT recorded: ${fail046} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 046 complete: ${ok046} applied, ${fail046} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 046 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 047: orphaned graph-expansion + cloudflare tables ──
          // Mirrors migrations/014_cloudflare_visibility_signals.sql and the still-
          // orphaned tables from migrations/019_graph_expansion_pipeline.sql
          // (entity_relationships, content_pages, rss_events). visibility_events from
          // 019 is already created inline above, so it is intentionally NOT repeated.
          // These four tables are read/written by live code with NO CREATE anywhere
          // (cloudflareMetricsService.ts, entityRelationshipEngine.ts,
          // graphExportService.ts, contentExpansionEngine.ts, rssFeedService.ts,
          // visibilityEventLedger.ts) — same orphaned-table class of bug as inc046.
          // Deviations from the .sql spec, required by the inline schema on prod:
          //   • entity_relationships.from/to_entity_id are TEXT and reference the
          //     Graph Knowledge Layer's graph_entities(id) (TEXT) — NOT the Entity OS
          //     `entities` table. The graph layer resolves nodes by canonical_name
          //     (see entityRelationshipEngine.resolveEntityId), so its edges belong to
          //     graph_entities. On existing DBs inc048 repoints this FK.
          //   • No Supabase-style RLS (prod has no `auth` schema; enforced app-side).
          // content_pages is created before rss_events for its page_id FK.
          try {
            const inc047: string[] = [
              `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
              `CREATE TABLE IF NOT EXISTS cloudflare_metrics (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID REFERENCES users(id) ON DELETE SET NULL,
               workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
               url TEXT NOT NULL,
               url_hash TEXT NOT NULL,
               requests INTEGER NOT NULL DEFAULT 0,
               cached_requests INTEGER NOT NULL DEFAULT 0,
               cache_hit_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
               ai_crawler_hits INTEGER NOT NULL DEFAULT 0,
               human_hits INTEGER NOT NULL DEFAULT 0,
               edge_bytes BIGINT NOT NULL DEFAULT 0,
               origin_bytes BIGINT NOT NULL DEFAULT 0,
               avg_ttfb_ms INTEGER,
               source JSONB NOT NULL DEFAULT '{}'::jsonb,
               observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               CONSTRAINT chk_cloudflare_metrics_url_hash_format CHECK (url_hash ~ '^[0-9a-f]{64}$')
             )`,
              `CREATE INDEX IF NOT EXISTS idx_cloudflare_metrics_url_hash_observed ON cloudflare_metrics (url_hash, observed_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_cloudflare_metrics_workspace_observed ON cloudflare_metrics (workspace_id, observed_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_cloudflare_metrics_user_observed ON cloudflare_metrics (user_id, observed_at DESC)`,
              `CREATE TABLE IF NOT EXISTS entity_relationships (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               from_entity_id TEXT REFERENCES graph_entities(id) ON DELETE CASCADE,
               to_entity_id TEXT REFERENCES graph_entities(id) ON DELETE CASCADE,
               relationship_type TEXT NOT NULL
                 CHECK (relationship_type IN (
                   'mentions','competes_with','explains','fails_at',
                   'improves','is_part_of','replaces'
                 )),
               strength DOUBLE PRECISION NOT NULL DEFAULT 0.5
                 CHECK (strength >= 0 AND strength <= 1),
               evidence_url TEXT,
               scan_id UUID REFERENCES scans(id) ON DELETE SET NULL,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE UNIQUE INDEX IF NOT EXISTS entity_relationships_dedup ON entity_relationships (from_entity_id, to_entity_id, relationship_type)`,
              `CREATE INDEX IF NOT EXISTS entity_relationships_from_idx ON entity_relationships (from_entity_id, relationship_type)`,
              `CREATE INDEX IF NOT EXISTS entity_relationships_to_idx ON entity_relationships (to_entity_id, relationship_type)`,
              `CREATE INDEX IF NOT EXISTS entity_relationships_scan_idx ON entity_relationships (scan_id) WHERE scan_id IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS content_pages (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               scan_id UUID REFERENCES scans(id) ON DELETE SET NULL,
               entity TEXT NOT NULL,
               page_type TEXT NOT NULL
                 CHECK (page_type IN ('definition','comparison','failure_state','evidence')),
               title TEXT NOT NULL,
               slug TEXT NOT NULL UNIQUE,
               html_body TEXT,
               jsonld JSONB,
               internal_links TEXT[] NOT NULL DEFAULT '{}',
               gap_ids TEXT[] NOT NULL DEFAULT '{}',
               status TEXT NOT NULL DEFAULT 'draft'
                 CHECK (status IN ('draft','published','archived')),
               indexed_at TIMESTAMPTZ,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS content_pages_entity_idx ON content_pages (entity)`,
              `CREATE INDEX IF NOT EXISTS content_pages_type_status_idx ON content_pages (page_type, status)`,
              `CREATE INDEX IF NOT EXISTS content_pages_slug_idx ON content_pages (slug)`,
              `CREATE TABLE IF NOT EXISTS rss_events (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               event_type TEXT NOT NULL
                 CHECK (event_type IN (
                   'gap_discovered','citation_failure',
                   'page_published','graph_updated'
                 )),
               title TEXT NOT NULL,
               description TEXT NOT NULL,
               link TEXT,
               entity TEXT,
               scan_id UUID REFERENCES scans(id) ON DELETE SET NULL,
               page_id UUID REFERENCES content_pages(id) ON DELETE CASCADE,
               emitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS rss_events_emitted_idx ON rss_events (emitted_at DESC)`,
              `CREATE INDEX IF NOT EXISTS rss_events_type_idx ON rss_events (event_type, emitted_at DESC)`,
            ];
            await ensurePatchVersionTable(client);
            const inc047Hash = computePatchHash(inc047);
            const inc047Applied = await isPatchVersionApplied(client, inc047Hash);
            if (inc047Applied) {
              console.log(`[DB] Incremental patch 047 skipped, already applied`);
            } else {
              let ok047 = 0;
              let fail047 = 0;
              for (const stmt of inc047) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok047++;
                } catch (stmtErr: any) {
                  fail047++;
                  console.warn(`[DB] Inc047 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail047 === 0) {
                await recordPatchVersion(client, inc047Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc047Hash} NOT recorded: ${fail047} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 047 complete: ${ok047} applied, ${fail047} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 047 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 048: split graph entity registry into graph_entities ──
          // The Graph Knowledge Layer (claims/claim_clusters/entity_edges/
          // entity_relationships) previously FK-referenced the Entity OS `entities`
          // table, whose shape (name NOT NULL, entity_type, vector(1536)) is
          // INCOMPATIBLE with the graph layer's inserts (canonical_name, type,
          // vector(768)). The collision made graphIngestionService fail on every
          // audit (swallowed as GRAPH_PERSIST_DEGRADED), so the graph layer never
          // populated. This patch creates the dedicated graph_entities table and
          // repoints every graph FK to it. The graph tables have never populated, so
          // the FK swap operates on empty data and is safe. The Entity OS `entities`
          // table is left untouched.
          try {
            const inc048: string[] = [
              `CREATE EXTENSION IF NOT EXISTS vector`,
              `CREATE TABLE IF NOT EXISTS graph_entities (
               id             TEXT        PRIMARY KEY DEFAULT gen_random_uuid()::text,
               canonical_name TEXT        NOT NULL,
               type           TEXT,
               embedding      vector(768),
               created_at     TIMESTAMPTZ DEFAULT now()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_graph_entities_name ON graph_entities (canonical_name)`,
              // Repoint each graph FK from entities → graph_entities. Introspect the
              // existing constraint name (Postgres auto-names vary), drop it, re-add
              // pointing at graph_entities. Guarded so a fresh DB (already pointing at
              // graph_entities) is a no-op.
              `DO $repoint_claims$
             DECLARE cname text;
             BEGIN
               IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='claims') THEN
                 SELECT con.conname INTO cname
                 FROM pg_constraint con
                 JOIN pg_class rel ON rel.oid = con.conrelid
                 JOIN pg_class fref ON fref.oid = con.confrelid
                 JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
                 WHERE con.contype='f' AND rel.relname='claims' AND att.attname='subject_id' AND fref.relname='entities'
                 LIMIT 1;
                 IF cname IS NOT NULL THEN
                   EXECUTE format('ALTER TABLE claims DROP CONSTRAINT %I', cname);
                   EXECUTE 'ALTER TABLE claims ADD CONSTRAINT claims_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES graph_entities(id) ON DELETE SET NULL';
                 END IF;
               END IF;
             END
             $repoint_claims$`,
              `DO $repoint_clusters$
             DECLARE cname text;
             BEGIN
               IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='claim_clusters') THEN
                 SELECT con.conname INTO cname
                 FROM pg_constraint con
                 JOIN pg_class rel ON rel.oid = con.conrelid
                 JOIN pg_class fref ON fref.oid = con.confrelid
                 JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
                 WHERE con.contype='f' AND rel.relname='claim_clusters' AND att.attname='subject_id' AND fref.relname='entities'
                 LIMIT 1;
                 IF cname IS NOT NULL THEN
                   EXECUTE format('ALTER TABLE claim_clusters DROP CONSTRAINT %I', cname);
                   EXECUTE 'ALTER TABLE claim_clusters ADD CONSTRAINT claim_clusters_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES graph_entities(id) ON DELETE CASCADE';
                 END IF;
               END IF;
             END
             $repoint_clusters$`,
              `DO $repoint_edges$
             DECLARE cname text;
             BEGIN
               IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='entity_edges' AND column_name='from_entity') THEN
                 FOR cname IN
                   SELECT con.conname
                   FROM pg_constraint con
                   JOIN pg_class rel ON rel.oid = con.conrelid
                   JOIN pg_class fref ON fref.oid = con.confrelid
                   JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
                   WHERE con.contype='f' AND rel.relname='entity_edges' AND att.attname IN ('from_entity','to_entity') AND fref.relname='entities'
                 LOOP
                   EXECUTE format('ALTER TABLE entity_edges DROP CONSTRAINT %I', cname);
                 END LOOP;
                 IF NOT EXISTS (
                   SELECT 1 FROM pg_constraint con
                   JOIN pg_class rel ON rel.oid = con.conrelid
                   JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
                   WHERE con.contype='f' AND rel.relname='entity_edges' AND att.attname='from_entity'
                 ) THEN
                   EXECUTE 'ALTER TABLE entity_edges ADD CONSTRAINT entity_edges_from_entity_fkey FOREIGN KEY (from_entity) REFERENCES graph_entities(id) ON DELETE CASCADE';
                   EXECUTE 'ALTER TABLE entity_edges ADD CONSTRAINT entity_edges_to_entity_fkey FOREIGN KEY (to_entity) REFERENCES graph_entities(id) ON DELETE CASCADE';
                 END IF;
               END IF;
             END
             $repoint_edges$`,
              `DO $repoint_rels$
             DECLARE cname text;
             BEGIN
               IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='entity_relationships') THEN
                 FOR cname IN
                   SELECT con.conname
                   FROM pg_constraint con
                   JOIN pg_class rel ON rel.oid = con.conrelid
                   JOIN pg_class fref ON fref.oid = con.confrelid
                   JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
                   WHERE con.contype='f' AND rel.relname='entity_relationships' AND att.attname IN ('from_entity_id','to_entity_id') AND fref.relname='entities'
                 LOOP
                   EXECUTE format('ALTER TABLE entity_relationships DROP CONSTRAINT %I', cname);
                 END LOOP;
                 IF NOT EXISTS (
                   SELECT 1 FROM pg_constraint con
                   JOIN pg_class rel ON rel.oid = con.conrelid
                   JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
                   WHERE con.contype='f' AND rel.relname='entity_relationships' AND att.attname='from_entity_id'
                 ) THEN
                   EXECUTE 'ALTER TABLE entity_relationships ADD CONSTRAINT entity_relationships_from_entity_id_fkey FOREIGN KEY (from_entity_id) REFERENCES graph_entities(id) ON DELETE CASCADE';
                   EXECUTE 'ALTER TABLE entity_relationships ADD CONSTRAINT entity_relationships_to_entity_id_fkey FOREIGN KEY (to_entity_id) REFERENCES graph_entities(id) ON DELETE CASCADE';
                 END IF;
               END IF;
             END
             $repoint_rels$`,
            ];
            await ensurePatchVersionTable(client);
            const inc048Hash = computePatchHash(inc048);
            const inc048Applied = await isPatchVersionApplied(client, inc048Hash);
            if (inc048Applied) {
              console.log(`[DB] Incremental patch 048 skipped, already applied`);
            } else {
              let ok048 = 0;
              let fail048 = 0;
              for (const stmt of inc048) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok048++;
                } catch (stmtErr: any) {
                  fail048++;
                  console.warn(`[DB] Inc048 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail048 === 0) {
                await recordPatchVersion(client, inc048Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc048Hash} NOT recorded: ${fail048} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 048 complete: ${ok048} applied, ${fail048} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 048 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 049: GraphRAG telemetry schema (entities + events) ────
          // Supports presence/persistence probes, entity graph tracking, and remediation pipelines.
          // Dual-persists with in-memory graph (fast) + PostgreSQL (durable).
          try {
            const inc049: string[] = [
              `CREATE TABLE IF NOT EXISTS telemetry_events (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               type TEXT NOT NULL CHECK (type IN ('presence_probe', 'persistence_probe', 'graph_update', 'remediation')),
               url TEXT NOT NULL,
               telemetry_id TEXT UNIQUE NOT NULL,
               entity_id TEXT,
               data JSONB DEFAULT '{}',
               brag JSONB,
               score DOUBLE PRECISION,
               timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_url ON telemetry_events(url, timestamp DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_type ON telemetry_events(type, timestamp DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_telemetry_id ON telemetry_events(telemetry_id)`,

              `CREATE TABLE IF NOT EXISTS entity_nodes (
               id TEXT PRIMARY KEY,
               name TEXT NOT NULL,
               type TEXT DEFAULT 'concept',
               canonical_url TEXT,
               presence_score DOUBLE PRECISION DEFAULT 0,
               persistence_score DOUBLE PRECISION DEFAULT 1.0,
               mentions INTEGER DEFAULT 0,
               last_seen TIMESTAMPTZ DEFAULT NOW(),
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_nodes_name ON entity_nodes(name)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_nodes_presence ON entity_nodes(presence_score DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_nodes_persistence ON entity_nodes(persistence_score DESC)`,

              `CREATE TABLE IF NOT EXISTS entity_edges (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               from_entity TEXT NOT NULL REFERENCES entity_nodes(id) ON DELETE CASCADE,
               to_entity TEXT NOT NULL REFERENCES entity_nodes(id) ON DELETE CASCADE,
               type TEXT NOT NULL CHECK (type IN ('mentions', 'co_occurs', 'competes')),
               weight DOUBLE PRECISION DEFAULT 1.0,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE(from_entity, to_entity, type)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_from ON entity_edges(from_entity)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_to ON entity_edges(to_entity)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_type ON entity_edges(type)`,
            ];

            await ensurePatchVersionTable(client);
            const inc049Hash = computePatchHash(inc049);
            const inc049Applied = await isPatchVersionApplied(client, inc049Hash);

            if (inc049Applied) {
              console.log(`[DB] Incremental patch 049 skipped, already applied`);
            } else {
              let ok049 = 0;
              let fail049 = 0;
              for (const stmt of inc049) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok049++;
                } catch (stmtErr: any) {
                  fail049++;
                  console.warn(`[DB] Inc049 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail049 === 0) {
                await recordPatchVersion(client, inc049Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc049Hash} NOT recorded: ${fail049} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 049 complete: ${ok049} applied, ${fail049} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 049 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 050: GraphRAG telemetry schema repair (resolve bootstrap collisions) ──
          // The bootstrap schema creates entity_nodes / entity_edges for analyze_jobs (with entity_type / job_id).
          // Patch 049 tries to create different tables for telemetry (with type / from_entity / to_entity),
          // but they're skipped because tables already exist. This patch:
          // 1. Adds missing telemetry columns to the existing entity_nodes
          // 2. Renames the old analyze_jobs entity_edges to entity_edges_analyze_jobs so patch 049's
          //    new entity_edges can be created
          // 3. Creates telemetry_events if it doesn't exist
          try {
            const inc050: string[] = [
              // Add missing telemetry columns to existing entity_nodes (bootstrap schema)
              `ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'concept'`,
              `ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS canonical_url TEXT`,
              `ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS presence_score DOUBLE PRECISION DEFAULT 0`,
              `ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS persistence_score DOUBLE PRECISION DEFAULT 1.0`,
              `ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS mentions INTEGER DEFAULT 0`,
              `ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ DEFAULT NOW()`,
              // Create indexes for the new columns (helps GraphRAG queries)
              `CREATE INDEX IF NOT EXISTS idx_entity_nodes_type ON entity_nodes(type)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_nodes_presence_score ON entity_nodes(presence_score DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_nodes_persistence_score ON entity_nodes(persistence_score DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_nodes_last_seen ON entity_nodes(last_seen DESC)`,
              // Rename old entity_edges (bootstrap, keyed to analyze_jobs) to free the name for new telemetry edges
              `ALTER TABLE IF EXISTS entity_edges RENAME TO entity_edges_analyze_jobs`,
              // Create the new entity_edges for GraphRAG telemetry
              `CREATE TABLE IF NOT EXISTS entity_edges (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               from_entity TEXT NOT NULL REFERENCES entity_nodes(id) ON DELETE CASCADE,
               to_entity TEXT NOT NULL REFERENCES entity_nodes(id) ON DELETE CASCADE,
               type TEXT NOT NULL CHECK (type IN ('mentions', 'co_occurs', 'competes')),
               weight DOUBLE PRECISION DEFAULT 1.0,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE(from_entity, to_entity, type)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_from ON entity_edges(from_entity)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_to ON entity_edges(to_entity)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_type ON entity_edges(type)`,
              // Create telemetry_events if it doesn't exist (patch 049 CREATE TABLE IF NOT EXISTS would be skipped)
              `CREATE TABLE IF NOT EXISTS telemetry_events (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               type TEXT NOT NULL CHECK (type IN ('presence_probe', 'persistence_probe', 'graph_update', 'remediation')),
               url TEXT NOT NULL,
               telemetry_id TEXT UNIQUE NOT NULL,
               entity_id TEXT,
               data JSONB DEFAULT '{}',
               brag JSONB,
               score DOUBLE PRECISION,
               timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_url ON telemetry_events(url, timestamp DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_type ON telemetry_events(type, timestamp DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_telemetry_id ON telemetry_events(telemetry_id)`,
            ];

            await ensurePatchVersionTable(client);
            const inc050Hash = computePatchHash(inc050);
            const inc050Applied = await isPatchVersionApplied(client, inc050Hash);

            if (inc050Applied) {
              console.log(`[DB] Incremental patch 050 skipped, already applied`);
            } else {
              let ok050 = 0;
              let fail050 = 0;
              for (const stmt of inc050) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok050++;
                } catch (stmtErr: any) {
                  fail050++;
                  console.warn(`[DB] Inc050 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail050 === 0) {
                await recordPatchVersion(client, inc050Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc050Hash} NOT recorded: ${fail050} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 050 complete: ${ok050} applied, ${fail050} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 050 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 051: entity_edges + telemetry_events (no FK, TEXT ids) ──
          // Patch 050 failed to create entity_edges because the FK constraint
          // (from_entity TEXT REFERENCES entity_nodes(id)) is invalid when entity_nodes.id
          // is UUID type. GraphRAGTelemetryService uses TEXT canonical ids (e.g. "my_entity"),
          // not UUIDs. Create entity_edges WITHOUT FK constraints so both systems coexist.
          // Also create telemetry_events with nullable telemetry_id to match _persistEvent INSERT.
          try {
            const inc051: string[] = [
              `CREATE TABLE IF NOT EXISTS entity_edges (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               from_entity TEXT NOT NULL,
               to_entity TEXT NOT NULL,
               type TEXT NOT NULL DEFAULT 'co_occurs',
               weight DOUBLE PRECISION DEFAULT 1.0,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               UNIQUE(from_entity, to_entity, type)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_from ON entity_edges(from_entity)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_to ON entity_edges(to_entity)`,
              `CREATE INDEX IF NOT EXISTS idx_entity_edges_type ON entity_edges(type)`,
              `CREATE TABLE IF NOT EXISTS telemetry_events (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               type TEXT NOT NULL,
               url TEXT NOT NULL,
               telemetry_id UUID,
               entity_id TEXT,
               data JSONB DEFAULT '{}',
               brag JSONB,
               score DOUBLE PRECISION,
               timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_url ON telemetry_events(url, timestamp DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_type ON telemetry_events(type, timestamp DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_telemetry_events_ts ON telemetry_events(timestamp DESC)`,
            ];

            await ensurePatchVersionTable(client);
            const inc051Hash = computePatchHash(inc051);
            const inc051Applied = await isPatchVersionApplied(client, inc051Hash);

            if (inc051Applied) {
              console.log(`[DB] Incremental patch 051 skipped, already applied`);
            } else {
              let ok051 = 0;
              let fail051 = 0;
              for (const stmt of inc051) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok051++;
                } catch (stmtErr: any) {
                  fail051++;
                  console.warn(`[DB] Inc051 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail051 === 0) {
                await recordPatchVersion(client, inc051Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc051Hash} NOT recorded: ${fail051} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 051 complete: ${ok051} applied, ${fail051} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 051 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 052: team features (watch assignments, share links, digest) ──
          // Citation Watch assignments: a tracked query/competitor/url assigned to a
          // teammate with status + due date. Share links: revocable read-only viewer
          // tokens scoped to one workspace+domain. Digest settings: per-workspace
          // weekly team digest preferences + dispatch ledger.
          try {
            const inc052: string[] = [
              `CREATE TABLE IF NOT EXISTS workspace_watch_assignments (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               workspace_id UUID NOT NULL,
               assignee_user_id UUID NOT NULL,
               assigned_by_user_id UUID NOT NULL,
               target_type TEXT NOT NULL CHECK (target_type IN ('query','competitor','url')),
               target_value TEXT NOT NULL,
               note TEXT,
               status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dismissed')),
               due_at TIMESTAMPTZ,
               resolved_at TIMESTAMPTZ,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_watch_assignments_ws ON workspace_watch_assignments(workspace_id, status, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_watch_assignments_assignee ON workspace_watch_assignments(assignee_user_id, status)`,
              `CREATE TABLE IF NOT EXISTS workspace_share_links (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               workspace_id UUID NOT NULL,
               created_by_user_id UUID NOT NULL,
               domain TEXT NOT NULL,
               label TEXT,
               token_hash TEXT NOT NULL UNIQUE,
               expires_at TIMESTAMPTZ,
               revoked_at TIMESTAMPTZ,
               view_count INTEGER NOT NULL DEFAULT 0,
               last_viewed_at TIMESTAMPTZ,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_share_links_ws ON workspace_share_links(workspace_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS workspace_digest_settings (
               workspace_id UUID PRIMARY KEY,
               enabled BOOLEAN NOT NULL DEFAULT FALSE,
               frequency TEXT NOT NULL DEFAULT 'weekly' CHECK (frequency IN ('weekly')),
               last_sent_at TIMESTAMPTZ,
               updated_by_user_id UUID,
               updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
            ];

            await ensurePatchVersionTable(client);
            const inc052Hash = computePatchHash(inc052);
            const inc052Applied = await isPatchVersionApplied(client, inc052Hash);

            if (inc052Applied) {
              console.log(`[DB] Incremental patch 052 skipped, already applied`);
            } else {
              let ok052 = 0;
              let fail052 = 0;
              for (const stmt of inc052) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok052++;
                } catch (stmtErr: any) {
                  fail052++;
                  console.warn(`[DB] Inc052 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail052 === 0) {
                await recordPatchVersion(client, inc052Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc052Hash} NOT recorded: ${fail052} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 052 complete: ${ok052} applied, ${fail052} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 052 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 053: citation persistence (longitudinal observations + embeddings) ──
          // One row per query × model × scan so persistence rate, citation half-life,
          // per-model volatility, and model agreement are computable over time.
          // Response excerpts are embedded (pgvector) so semantic persistence survives
          // rewording. The embeddings table is separate so the observation stream
          // works even if pgvector is unavailable on this instance.
          try {
            const inc053: string[] = [
              `CREATE TABLE IF NOT EXISTS citation_observations (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id UUID NOT NULL,
               domain TEXT NOT NULL,
               measurement_id TEXT NOT NULL,
               query TEXT NOT NULL,
               model_name TEXT NOT NULL,
               citation_detected BOOLEAN NOT NULL,
               excerpt TEXT,
               observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_citation_obs_user_domain ON citation_observations(user_id, domain, observed_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_citation_obs_measurement ON citation_observations(measurement_id)`,
              `CREATE TABLE IF NOT EXISTS citation_response_embeddings (
               observation_id UUID PRIMARY KEY REFERENCES citation_observations(id) ON DELETE CASCADE,
               embedding VECTOR(1536),
               embedding_model TEXT NOT NULL,
               embedding_provider TEXT NOT NULL,
               dimensions INTEGER NOT NULL,
               created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
             )`,
              `CREATE INDEX IF NOT EXISTS idx_citation_resp_emb ON citation_response_embeddings
               USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)`,
            ];

            await ensurePatchVersionTable(client);
            const inc053Hash = computePatchHash(inc053);
            const inc053Applied = await isPatchVersionApplied(client, inc053Hash);

            if (inc053Applied) {
              console.log(`[DB] Incremental patch 053 skipped, already applied`);
            } else {
              let ok053 = 0;
              let fail053 = 0;
              for (const stmt of inc053) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok053++;
                } catch (stmtErr: any) {
                  fail053++;
                  console.warn(`[DB] Inc053 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail053 === 0) {
                await recordPatchVersion(client, inc053Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc053Hash} NOT recorded: ${fail053} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 053 complete: ${ok053} applied, ${fail053} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 053 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 053a: citation observation metadata columns ──
          // Adds provider_name + prompt_version so model/provider drift is auditable
          // across historical runs even after model upgrades.
          try {
            const inc053a: string[] = [
              `ALTER TABLE citation_observations ADD COLUMN IF NOT EXISTS provider_name TEXT NOT NULL DEFAULT 'unknown'`,
              `ALTER TABLE citation_observations ADD COLUMN IF NOT EXISTS prompt_version TEXT NOT NULL DEFAULT 'unknown'`,
              `CREATE INDEX IF NOT EXISTS idx_citation_obs_model_provider ON citation_observations(model_name, provider_name, observed_at DESC)`,
            ];

            await ensurePatchVersionTable(client);
            const inc053aHash = computePatchHash(inc053a);
            const inc053aApplied = await isPatchVersionApplied(client, inc053aHash);

            if (inc053aApplied) {
              console.log(`[DB] Incremental patch 053a skipped, already applied`);
            } else {
              let ok053a = 0;
              let fail053a = 0;
              for (const stmt of inc053a) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok053a++;
                } catch (stmtErr: any) {
                  fail053a++;
                  console.warn(`[DB] Inc053a stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail053a === 0) {
                await recordPatchVersion(client, inc053aHash);
              } else {
                console.error(
                  `[DB] Patch ${inc053aHash} NOT recorded: ${fail053a} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 053a complete: ${ok053a} applied, ${fail053a} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 053a skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 054: fix_pattern_registry table + citation_ledger columns ──
          // fix_pattern_registry was added to the initial DDL but never backfilled via a patch,
          // so it never existed on already-initialized databases.
          // citation_ledger.audit_run_id and citation_ledger.llm_provider were added to the
          // CREATE TABLE but the table already existed without those columns — ALTER TABLE backfills them.
          try {
            const inc054: string[] = [
              `CREATE TABLE IF NOT EXISTS fix_pattern_registry (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
               issue_signature VARCHAR(256) NOT NULL,
               route_key VARCHAR(120),
               viewport_bucket VARCHAR(32),
               platform VARCHAR(32),
               tier VARCHAR(32),
               attempts INTEGER DEFAULT 0,
               successes INTEGER DEFAULT 0,
               regressions INTEGER DEFAULT 0,
               total_score_delta NUMERIC(10,2) DEFAULT 0,
               total_citation_delta INTEGER DEFAULT 0,
               median_score_delta NUMERIC(6,2),
               median_citation_delta INTEGER,
               success_rate NUMERIC(5,4),
               regression_rate NUMERIC(5,4),
               best_patch_hash VARCHAR(64),
               best_patch_type VARCHAR(60),
               best_confidence NUMERIC(5,4) DEFAULT 0,
               last_seen_at TIMESTAMPTZ,
               created_at TIMESTAMPTZ DEFAULT NOW(),
               updated_at TIMESTAMPTZ DEFAULT NOW(),
               UNIQUE(issue_signature, route_key, viewport_bucket, platform, tier)
             )`,
              `CREATE INDEX IF NOT EXISTS idx_fpr_sig ON fix_pattern_registry(issue_signature)`,
              `CREATE INDEX IF NOT EXISTS idx_fpr_success ON fix_pattern_registry(success_rate DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_fpr_updated ON fix_pattern_registry(updated_at DESC)`,
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS audit_run_id UUID`,
              `ALTER TABLE citation_ledger ADD COLUMN IF NOT EXISTS llm_provider VARCHAR(50)`,
            ];

            await ensurePatchVersionTable(client);
            const inc054Hash = computePatchHash(inc054);
            const inc054Applied = await isPatchVersionApplied(client, inc054Hash);

            if (inc054Applied) {
              console.log(`[DB] Incremental patch 054 skipped, already applied`);
            } else {
              let ok054 = 0;
              let fail054 = 0;
              for (const stmt of inc054) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok054++;
                } catch (stmtErr: any) {
                  fail054++;
                  console.warn(`[DB] Inc054 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 140)}`);
                }
              }
              if (fail054 === 0) {
                await recordPatchVersion(client, inc054Hash);
              } else {
                console.error(
                  `[DB] Patch ${inc054Hash} NOT recorded: ${fail054} statement(s) failed - will retry on next boot`,
                );
              }
              console.log(`[DB] Incremental patch 054 complete: ${ok054} applied, ${fail054} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 054 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 055: Phase 3 longitudinal decay + score trending ──
          // score_trends: per-entity daily score snapshots for trend graphing.
          // decay_forecasts: exponential-decay predictions per entity.
          // audit_score_snapshots extensions: freshness_scores, decay_vector, prior_decay_rate.
          // These tables are referenced by scoreTrendingService, decayForecaster, and
          // scoreDecayService. All statements are idempotent (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).
          try {
            const inc055: string[] = [
              // score_trends: longitudinal score snapshots for trend analysis
              `CREATE TABLE IF NOT EXISTS score_trends (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              date DATE NOT NULL,
              score_0_100 INT NOT NULL DEFAULT 0,
              category_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
              trend_basis TEXT NOT NULL DEFAULT 'audit' CHECK (trend_basis IN ('audit','interpolated','forecasted')),
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (entity_id, date, trend_basis)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_score_trends_entity_date ON score_trends(entity_id, date DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_score_trends_date ON score_trends(date DESC)`,
              // decay_forecasts: exponential-decay predictions per entity
              `CREATE TABLE IF NOT EXISTS decay_forecasts (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
              forecast_date DATE NOT NULL,
              predicted_score FLOAT NOT NULL,
              confidence FLOAT NOT NULL DEFAULT 0,
              decay_factors JSONB NOT NULL DEFAULT '{}'::jsonb,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (entity_id, forecast_date)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_decay_forecasts_entity_date ON decay_forecasts(entity_id, forecast_date DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_decay_forecasts_date ON decay_forecasts(forecast_date DESC)`,
              // Extend audit_score_snapshots with freshness and decay tracking
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS freshness_scores JSONB`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS decay_vector TEXT`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS prior_decay_rate FLOAT`,
            ];
            await ensurePatchVersionTable(client);
            const inc055Hash = computePatchHash(inc055);
            const inc055Applied = await isPatchVersionApplied(client, inc055Hash);
            if (inc055Applied) {
              console.log(`[DB] Incremental patch 055 skipped, already applied`);
            } else {
              let ok055 = 0;
              let fail055 = 0;
              for (const stmt of inc055) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok055++;
                } catch (stmtErr: any) {
                  fail055++;
                  console.warn(`[DB] Inc055 stmt failed (non-fatal): ${stmtErr?.message?.substring(0, 100)}`);
                }
              }
              await recordPatchVersion(client, inc055Hash);
              console.log(`[DB] Incremental patch 055 complete: ${ok055} applied, ${fail055} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 055 skipped due to error: ${err?.message || 'unknown error'}`);
          }
          // ── Incremental patch 056: fix entity_mentions FK to reference graph_entities ──
          // entity_mentions.entity_id was created with REFERENCES entities(id) but
          // resolveOrCreateEntity inserts into graph_entities, causing FK violations
          // on every audit (swallowed as GRAPH_PERSIST_DEGRADED). Re-point the FK.
          try {
            const inc056Stmts = [
              `ALTER TABLE entity_mentions DROP CONSTRAINT IF EXISTS entity_mentions_entity_id_fkey`,
              `ALTER TABLE entity_mentions ADD CONSTRAINT entity_mentions_entity_id_fkey
               FOREIGN KEY (entity_id) REFERENCES graph_entities(id) ON DELETE CASCADE`,
            ];
            const inc056Hash = 'inc056:entity_mentions_fk_graph_entities';
            const inc056Already = await isPatchVersionApplied(client, inc056Hash);
            if (inc056Already) {
              console.log(`[DB] Incremental patch 056 skipped, already applied`);
            } else {
              let ok056 = 0, fail056 = 0;
              for (const stmt of inc056Stmts) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok056++;
                } catch {
                  fail056++;
                }
              }
              await recordPatchVersion(client, inc056Hash);
              console.log(`[DB] Incremental patch 056 complete: ${ok056} applied, ${fail056} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 056 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 056b: site_profile column on workspaces ──
          // Stores per-workspace query generation config (brand, site_type, query families).
          try {
            const inc056b = [
              `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS site_profile JSONB`,
            ];
            const inc056bHash = 'inc056b:workspaces_site_profile';
            const inc056bAlready = await isPatchVersionApplied(client, inc056bHash);
            if (inc056bAlready) {
              console.log(`[DB] Incremental patch 056b skipped, already applied`);
            } else {
              await client.query(inc056b[0]);
              await recordPatchVersion(client, inc056bHash);
              console.log(`[DB] Incremental patch 056b complete`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 056b skipped: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 057: structural_score + authority_score columns ──
          // Decouples page-structural health from ecosystem/authority signals so the
          // gap diagnostic has separate denominators for each score type.
          try {
            const inc057 = [
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS structural_score NUMERIC(5,2)`,
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS authority_score NUMERIC(5,2)`,
            ];
            const inc057Hash = 'inc057:structural_authority_score_columns';
            const inc057Already = await isPatchVersionApplied(client, inc057Hash);
            if (inc057Already) {
              console.log(`[DB] Incremental patch 057 skipped, already applied`);
            } else {
              let ok057 = 0, fail057 = 0;
              for (const stmt of inc057) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok057++;
                } catch {
                  fail057++;
                }
              }
              await recordPatchVersion(client, inc057Hash);
              console.log(`[DB] Incremental patch 057 complete: ${ok057} applied, ${fail057} skipped`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 057 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── schema_patches bootstrap (required by patch 058+) ───────────────────
          await client.query(`
          CREATE TABLE IF NOT EXISTS schema_patches (
            patch_id   TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `).catch(() => undefined);

          // ── Incremental patch 058: grant owner account signal tier ──────────────
          try {
            const { rows: p058 } = await client.query(
              `SELECT 1 FROM schema_patches WHERE patch_id = '058' LIMIT 1`,
            );
            if (!p058.length) {
              const ownerEmail = process.env.OWNER_EMAIL || 'dobleduche@gmail.com';
              await client.query(
                `UPDATE users
               SET tier = 'signal',
                   trial_ends_at = NOW() + INTERVAL '10 years',
                   updated_at = NOW()
               WHERE LOWER(email) = LOWER($1)
                 AND tier IN ('observer', 'starter')`,
                [ownerEmail],
              );
              await client.query(
                `INSERT INTO schema_patches (patch_id, applied_at) VALUES ('058', NOW())
               ON CONFLICT (patch_id) DO NOTHING`,
              );
              console.log(`[DB] Incremental patch 058 complete: owner account elevated to signal tier`);
            } else {
              console.log(`[DB] Incremental patch 058 skipped, already applied`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 058 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 059: json_ld_entities — structured-data ledger ──
          // Stores every JSON-LD entity extracted during an audit so we can track
          // entity presence, type coverage, and content drift across runs.
          // Schema notes vs. user DDL:
          //   • GIN index is partial (WHERE name IS NOT NULL) — Postgres rejects
          //     to_tsvector() on NULL and the column is optional.
          //   • extraction_method carries a CHECK constraint to prevent free-text drift.
          //   • confidence_score uses NUMERIC(4,3) so the full 0.000–1.000 range fits
          //     without overflow (NUMERIC(3,2) would cap at 9.99, not 1.00).
          try {
            const inc059: string[] = [
              `CREATE TABLE IF NOT EXISTS json_ld_entities (
              id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
              audit_id          UUID        REFERENCES audits(id) ON DELETE CASCADE,
              source_url        TEXT        NOT NULL,
              source_host       TEXT        NOT NULL,
              entity_id         TEXT,
              entity_type       TEXT        NOT NULL,
              entity_types      TEXT[]      NOT NULL DEFAULT '{}',
              name              TEXT,
              properties        JSONB       NOT NULL DEFAULT '{}',
              is_in_graph       BOOLEAN     NOT NULL DEFAULT FALSE,
              graph_id          TEXT,
              extraction_method TEXT        NOT NULL DEFAULT 'playwright+manual'
                                CHECK (extraction_method IN ('extruct','playwright','manual','playwright+manual')),
              confidence_score  NUMERIC(4,3) NOT NULL DEFAULT 1.000
                                CHECK (confidence_score BETWEEN 0 AND 1),
              has_valid_context BOOLEAN     NOT NULL DEFAULT TRUE,
              evidence_hash     TEXT,
              content_hash      TEXT,
              extracted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_json_ld_entities_audit_id
               ON json_ld_entities(audit_id)`,
              `CREATE INDEX IF NOT EXISTS idx_json_ld_entities_source_host
               ON json_ld_entities(source_host)`,
              `CREATE INDEX IF NOT EXISTS idx_json_ld_entities_entity_type
               ON json_ld_entities(entity_type)`,
              `CREATE INDEX IF NOT EXISTS idx_json_ld_entities_entity_id
               ON json_ld_entities(entity_id)
               WHERE entity_id IS NOT NULL`,
              // Partial GIN — to_tsvector() rejects NULL; the WHERE guard keeps
              // the index tight and prevents insertion failures on unnamed entities.
              `CREATE INDEX IF NOT EXISTS idx_json_ld_entities_name_fts
               ON json_ld_entities
               USING gin(to_tsvector('english', name))
               WHERE name IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_json_ld_entities_evidence_hash
               ON json_ld_entities(evidence_hash)
               WHERE evidence_hash IS NOT NULL`,
            ];
            const inc059Hash = 'inc059:json_ld_entities';
            const inc059Already = await isPatchVersionApplied(client, inc059Hash);
            if (inc059Already) {
              console.log(`[DB] Incremental patch 059 skipped, already applied`);
            } else {
              let ok059 = 0, fail059 = 0;
              for (const stmt of inc059) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok059++;
                } catch (stmtErr: any) {
                  fail059++;
                  console.warn(
                    `[DB] Patch 059 stmt failed (non-fatal): ${stmt.replace(/\s+/g, ' ').substring(0, 100)}... | ${stmtErr?.message?.substring(0, 80)}`,
                  );
                }
              }
              if (fail059 === 0) {
                await recordPatchVersion(client, inc059Hash);
                console.log(`[DB] Incremental patch 059 complete: ${ok059} statements applied`);
              } else {
                console.error(
                  `[DB] Patch 059 NOT recorded: ${fail059} statement(s) failed — will retry on next boot`,
                );
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 059 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 060: external entity linking schema ────────────────
          // Extends json_ld_entities with knowledge-graph anchors (Wikidata / Wikipedia)
          // and adds entity_external_links table for cross-reference tracking.
          try {
            const inc060: string[] = [
              `ALTER TABLE json_ld_entities ADD COLUMN IF NOT EXISTS wikidata_id VARCHAR(40)`,
              `ALTER TABLE json_ld_entities ADD COLUMN IF NOT EXISTS wikipedia_url TEXT`,
              `ALTER TABLE json_ld_entities ADD COLUMN IF NOT EXISTS external_ids JSONB`,
              `ALTER TABLE json_ld_entities ADD COLUMN IF NOT EXISTS external_description TEXT`,
              `CREATE TABLE IF NOT EXISTS entity_external_links (
              id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
              entity_name     TEXT         NOT NULL,
              entity_type     TEXT         NOT NULL DEFAULT 'Organization',
              source          TEXT         NOT NULL
                              CHECK (source IN (
                                'wikidata','wikipedia','google_kg','schema_org',
                                'github','npm','pypi','opencorporates','ror'
                              )),
              external_id     TEXT         NOT NULL,
              external_url    TEXT,
              label           TEXT,
              description     TEXT,
              confidence      NUMERIC(4,3) NOT NULL DEFAULT 1.000
                              CHECK (confidence BETWEEN 0 AND 1),
              raw_response    JSONB        NOT NULL DEFAULT '{}',
              resolved_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
              UNIQUE (entity_name, source, external_id)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_eel_entity_name ON entity_external_links(entity_name)`,
              `CREATE INDEX IF NOT EXISTS idx_eel_source ON entity_external_links(source)`,
              `CREATE INDEX IF NOT EXISTS idx_eel_external_id ON entity_external_links(external_id)`,
            ];
            const inc060Hash = 'inc060:entity_external_links';
            const inc060Already = await isPatchVersionApplied(client, inc060Hash);
            if (inc060Already) {
              console.log(`[DB] Incremental patch 060 skipped, already applied`);
            } else {
              let ok060 = 0, fail060 = 0;
              for (const stmt of inc060) {
                try {
                  await queryInSavepoint(client, stmt);
                  ok060++;
                } catch (e: any) {
                  console.warn(`[DB] Patch 060 stmt failed: ${e?.message}`);
                  fail060++;
                }
              }
              if (fail060 === 0) {
                await recordPatchVersion(client, inc060Hash);
                console.log(`[DB] Incremental patch 060 complete: ${ok060} statements applied`);
              } else {
                console.error(
                  `[DB] Patch 060 NOT recorded: ${fail060} statement(s) failed — will retry on next boot`,
                );
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 060 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 061: agent_refresh_tokens table ──────────────────────────────
          try {
            const inc061: string[] = [
              `CREATE TABLE IF NOT EXISTS agent_refresh_tokens (
              id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
              token_hash      TEXT        UNIQUE NOT NULL,
              agent_id        TEXT        NOT NULL,
              scopes          TEXT[]      NOT NULL DEFAULT '{}',
              issued_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              expires_at      TIMESTAMPTZ NOT NULL,
              revoked_at      TIMESTAMPTZ,
              used_at         TIMESTAMPTZ
            )`,
              `CREATE INDEX IF NOT EXISTS idx_art_agent   ON agent_refresh_tokens(agent_id)`,
              `CREATE INDEX IF NOT EXISTS idx_art_expires ON agent_refresh_tokens(expires_at)`,
            ];
            const inc061Hash = 'inc061:agent_refresh_tokens';
            const inc061Already = await isPatchVersionApplied(client, inc061Hash);
            if (inc061Already) {
              console.log(`[DB] Incremental patch 061 skipped, already applied`);
            } else {
              let ok061 = 0, fail061 = 0;
              for (const stmt of inc061) {
                try { await queryInSavepoint(client, stmt); ok061++; }
                catch (e: any) { console.warn(`[DB] Patch 061 stmt failed: ${e?.message}`); fail061++; }
              }
              if (fail061 === 0) {
                await recordPatchVersion(client, inc061Hash);
                console.log(`[DB] Incremental patch 061 complete: ${ok061} statements applied`);
              } else {
                console.error(`[DB] Patch 061 NOT recorded: ${fail061} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 061 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 062: QTE audit_queries + audit_signals tables ────────────
          try {
            const inc062: string[] = [
              `CREATE TABLE IF NOT EXISTS audit_queries (
              id                  TEXT        PRIMARY KEY,
              audit_id            TEXT        NOT NULL,
              query_text          TEXT        NOT NULL,
              human_score         NUMERIC,
              brand_score         NUMERIC,
              intent_score        NUMERIC,
              surface_score       NUMERIC,
              duplicate_score     NUMERIC,
              query_quality_score NUMERIC,
              coverage_bucket     TEXT,
              weak_reasons        TEXT[]      NOT NULL DEFAULT '{}',
              verdict             TEXT,
              created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_aq_audit_id ON audit_queries(audit_id)`,
              `CREATE TABLE IF NOT EXISTS audit_signals (
              id                      TEXT        PRIMARY KEY,
              query_id                TEXT        NOT NULL,
              audit_id                TEXT        NOT NULL,
              mentioned_entity        TEXT,
              identity_score          NUMERIC,
              context_score           NUMERIC,
              authority_score         NUMERIC,
              citation_score          NUMERIC,
              signal_integrity_score  NUMERIC,
              classification          TEXT,
              evidence_state          TEXT,
              created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
              `CREATE INDEX IF NOT EXISTS idx_as_query_id  ON audit_signals(query_id)`,
              `CREATE INDEX IF NOT EXISTS idx_as_audit_id  ON audit_signals(audit_id)`,
            ];
            const inc062Hash = 'inc062:audit_queries_audit_signals';
            const inc062Already = await isPatchVersionApplied(client, inc062Hash);
            if (inc062Already) {
              console.log(`[DB] Incremental patch 062 skipped, already applied`);
            } else {
              let ok062 = 0, fail062 = 0;
              for (const stmt of inc062) {
                try { await queryInSavepoint(client, stmt); ok062++; }
                catch (e: any) { console.warn(`[DB] Patch 062 stmt failed: ${e?.message}`); fail062++; }
              }
              if (fail062 === 0) {
                await recordPatchVersion(client, inc062Hash);
                console.log(`[DB] Incremental patch 062 complete: ${ok062} statements applied`);
              } else {
                console.error(`[DB] Patch 062 NOT recorded: ${fail062} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 062 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 063: server-persisted onboarding progress ──────
          // Persists the onboarding tour step (analyze → results → scorefix → done)
          // on the users row so progress survives across devices/logins and tier
          // upgrades. Client reads it via /api/auth/me and writes via PUT profile.
          try {
            const inc063: string[] = [
              `ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_step VARCHAR(20) DEFAULT 'analyze'`,
            ];
            const inc063Hash = 'inc063:users_onboarding_step';
            const inc063Already = await isPatchVersionApplied(client, inc063Hash);
            if (inc063Already) {
              console.log(`[DB] Incremental patch 063 skipped, already applied`);
            } else {
              let ok063 = 0, fail063 = 0;
              for (const stmt of inc063) {
                try { await queryInSavepoint(client, stmt); ok063++; }
                catch (e: any) { console.warn(`[DB] Patch 063 stmt failed: ${e?.message}`); fail063++; }
              }
              if (fail063 === 0) {
                await recordPatchVersion(client, inc063Hash);
                console.log(`[DB] Incremental patch 063 complete: ${ok063} statements applied`);
              } else {
                console.error(`[DB] Patch 063 NOT recorded: ${fail063} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 063 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 064: event outbox (events + event_outbox) ─────
          // Durable event bus: `events` holds the canonical event row and
          // `event_outbox` tracks Redis delivery. Both are written in the same
          // transaction by app/api-node/src/eventHub.ts; the outbox publisher
          // worker (server/src/workers/eventOutboxPublisher.ts) replays any row
          // whose Redis XADD did not complete before a crash. This makes event
          // delivery at-least-once instead of "Postgres, then best-effort Redis".
          try {
            const inc064: string[] = [
              `CREATE TABLE IF NOT EXISTS events (
               id uuid PRIMARY KEY,
               job_id uuid NULL,
               type text NOT NULL,
               payload jsonb NOT NULL DEFAULT '{}'::jsonb,
               ts timestamptz NOT NULL DEFAULT now()
             )`,
              `CREATE INDEX IF NOT EXISTS events_job_id_ts_idx ON events (job_id, ts DESC)`,
              `CREATE INDEX IF NOT EXISTS events_type_ts_idx ON events (type, ts DESC)`,
              `CREATE TABLE IF NOT EXISTS event_outbox (
               event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
               published_at timestamptz NULL,
               attempts integer NOT NULL DEFAULT 0,
               last_error text NULL,
               created_at timestamptz NOT NULL DEFAULT now()
             )`,
              `CREATE INDEX IF NOT EXISTS event_outbox_pending_idx
               ON event_outbox (created_at ASC)
               WHERE published_at IS NULL`,
            ];
            const inc064Hash = 'inc064:event_outbox';
            const inc064Already = await isPatchVersionApplied(client, inc064Hash);
            if (inc064Already) {
              console.log(`[DB] Incremental patch 064 skipped, already applied`);
            } else {
              let ok064 = 0, fail064 = 0;
              for (const stmt of inc064) {
                try { await queryInSavepoint(client, stmt); ok064++; }
                catch (e: any) { console.warn(`[DB] Patch 064 stmt failed: ${e?.message}`); fail064++; }
              }
              if (fail064 === 0) {
                await recordPatchVersion(client, inc064Hash);
                console.log(`[DB] Incremental patch 064 complete: ${ok064} statements applied`);
              } else {
                console.error(`[DB] Patch 064 NOT recorded: ${fail064} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 064 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          try {
            // inc065: ensure notifications.type exists. verifyCriticalSchema()
            // requires it, and brandIntegrityService inserts into it. The
            // reconciler also converges this column every boot, but a dedicated
            // hash-gated patch keeps the migration trail explicit.
            const inc065: string[] = [
              `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type VARCHAR(80)`,
            ];
            const inc065Hash = 'inc065:notifications_type';
            const inc065Already = await isPatchVersionApplied(client, inc065Hash);
            if (inc065Already) {
              console.log(`[DB] Incremental patch 065 skipped, already applied`);
            } else {
              let ok065 = 0, fail065 = 0;
              for (const stmt of inc065) {
                try { await queryInSavepoint(client, stmt); ok065++; }
                catch (e: any) { console.warn(`[DB] Patch 065 stmt failed: ${e?.message}`); fail065++; }
              }
              if (fail065 === 0) {
                await recordPatchVersion(client, inc065Hash);
                console.log(`[DB] Incremental patch 065 complete: ${ok065} statements applied`);
              } else {
                console.error(`[DB] Patch 065 NOT recorded: ${fail065} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 065 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 066: entity_gap_models evidence-bound schema ──
          // Adds 'unavailable' status and metadata column for evidence tracking.
          // The 'unavailable' status is required when no evidence exists to determine
          // citation state — prevents fabricated gap assessments.
          try {
            const inc066: string[] = [
              // Drop old CHECK constraint that only allowed represented/underrepresented/uncited
              `DO $$ BEGIN
              ALTER TABLE entity_gap_models DROP CONSTRAINT IF EXISTS entity_gap_models_status_check;
            EXCEPTION WHEN undefined_object THEN NULL;
            END $$`,
              // Add new CHECK constraint that includes 'unavailable'
              `DO $$ BEGIN
              ALTER TABLE entity_gap_models ADD CONSTRAINT entity_gap_models_status_check
                CHECK (status IN ('represented', 'underrepresented', 'uncited', 'unavailable'));
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$`,
              // Add metadata column for evidence IDs and unavailability reasons
              `ALTER TABLE entity_gap_models ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb`,
            ];
            const inc066Hash = 'inc066:entity_gap_models_evidence_bound';
            const inc066Already = await isPatchVersionApplied(client, inc066Hash);
            if (inc066Already) {
              console.log(`[DB] Incremental patch 066 skipped, already applied`);
            } else {
              let ok066 = 0, fail066 = 0;
              for (const stmt of inc066) {
                try { await queryInSavepoint(client, stmt); ok066++; }
                catch (e: any) { console.warn(`[DB] Patch 066 stmt failed: ${e?.message}`); fail066++; }
              }
              if (fail066 === 0) {
                await recordPatchVersion(client, inc066Hash);
                console.log(`[DB] Incremental patch 066 complete: ${ok066} statements applied`);
              } else {
                console.error(`[DB] Patch 066 NOT recorded: ${fail066} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 066 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 067: canonical_entities table ──
          // Stores one authoritative identity record per audited entity.
          // Enforces uniqueness on (normalized_name, primary_domain).
          try {
            const inc067: string[] = [
              `CREATE TABLE IF NOT EXISTS canonical_entities (
              entity_id TEXT PRIMARY KEY,
              workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
              display_name TEXT NOT NULL,
              normalized_name TEXT NOT NULL,
              primary_domain TEXT NOT NULL,
              entity_type TEXT NOT NULL DEFAULT 'organization',
              aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
              same_as JSONB NOT NULL DEFAULT '[]'::jsonb,
              product_names JSONB NOT NULL DEFAULT '[]'::jsonb,
              source_evidence_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
              confidence DOUBLE PRECISION NOT NULL DEFAULT 0.5,
              definition_hash TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              UNIQUE (normalized_name, primary_domain)
            )`,
              `CREATE INDEX IF NOT EXISTS idx_canonical_entities_domain ON canonical_entities(primary_domain)`,
              `CREATE INDEX IF NOT EXISTS idx_canonical_entities_workspace ON canonical_entities(workspace_id) WHERE workspace_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_canonical_entities_normalized ON canonical_entities(normalized_name, primary_domain)`,
            ];
            const inc067Hash = 'inc067:canonical_entities';
            const inc067Already = await isPatchVersionApplied(client, inc067Hash);
            if (inc067Already) {
              console.log(`[DB] Incremental patch 067 skipped, already applied`);
            } else {
              let ok067 = 0, fail067 = 0;
              for (const stmt of inc067) {
                try { await queryInSavepoint(client, stmt); ok067++; }
                catch (e: any) { console.warn(`[DB] Patch 067 stmt failed: ${e?.message}`); fail067++; }
              }
              if (fail067 === 0) {
                await recordPatchVersion(client, inc067Hash);
                console.log(`[DB] Incremental patch 067 complete: ${ok067} statements applied`);
              } else {
                console.error(`[DB] Patch 067 NOT recorded: ${fail067} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 067 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 068: canonical_intent column on citation_results ──
          // Adds nullable canonical_intent to stored query/evidence records.
          // New runs write canonical intent; historic rows mapped in reversible migration.
          try {
            const inc068: string[] = [
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS canonical_intent TEXT`,
              `ALTER TABLE citation_tests ADD COLUMN IF NOT EXISTS canonical_intent TEXT`,
            ];
            const inc068Hash = 'inc068:canonical_intent_columns';
            const inc068Already = await isPatchVersionApplied(client, inc068Hash);
            if (inc068Already) {
              console.log(`[DB] Incremental patch 068 skipped, already applied`);
            } else {
              let ok068 = 0, fail068 = 0;
              for (const stmt of inc068) {
                try { await queryInSavepoint(client, stmt); ok068++; }
                catch (e: any) { console.warn(`[DB] Patch 068 stmt failed: ${e?.message}`); fail068++; }
              }
              if (fail068 === 0) {
                await recordPatchVersion(client, inc068Hash);
                console.log(`[DB] Incremental patch 068 complete: ${ok068} statements applied`);
              } else {
                console.error(`[DB] Patch 068 NOT recorded: ${fail068} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 068 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Incremental patch 069: citation_results entity match metadata ─────
          // Adds columns for canonical entity match provenance, persisted alias
          // evidence, and canonical intent to citation_results. The canonical_intent
          // column was already added by patch 068 — this patch adds the entity match
          // metadata columns that enable end-to-end pipeline propagation.
          try {
            const inc069: string[] = [
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS canonical_entity_id TEXT`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS matched_alias TEXT`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS match_rule VARCHAR(20) DEFAULT 'no_match'`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS match_evidence_ids JSONB DEFAULT '[]'::jsonb`,
              `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS match_confidence NUMERIC(4,3) DEFAULT 0`,
              `CREATE INDEX IF NOT EXISTS idx_citation_results_canonical_entity ON citation_results(canonical_entity_id) WHERE canonical_entity_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_citation_results_match_rule ON citation_results(match_rule)`,
            ];
            const inc069Hash = 'inc069:citation_results_entity_match_metadata';
            const inc069Already = await isPatchVersionApplied(client, inc069Hash);
            if (inc069Already) {
              console.log(`[DB] Incremental patch 069 skipped, already applied`);
            } else {
              let ok069 = 0, fail069 = 0;
              for (const stmt of inc069) {
                try { await queryInSavepoint(client, stmt); ok069++; }
                catch (e: any) { console.warn(`[DB] Patch 069 stmt failed: ${e?.message}`); fail069++; }
              }
              if (fail069 === 0) {
                await recordPatchVersion(client, inc069Hash);
                console.log(`[DB] Incremental patch 069 complete: ${ok069} statements applied`);
              } else {
                console.error(`[DB] Patch 069 NOT recorded: ${fail069} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 069 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 070: audit_score_snapshots.content_hash ──
          // brag persistSnapshot/loadPriorSnapshot read and write this column.
          try {
            const inc070: string[] = [
              `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS content_hash VARCHAR(128)`,
            ];
            const inc070Hash = 'inc070:audit_score_snapshots_content_hash';
            if (await isPatchVersionApplied(client, inc070Hash)) {
              console.log(`[DB] Incremental patch 070 skipped, already applied`);
            } else {
              let fail070 = 0;
              for (const stmt of inc070) {
                try { await queryInSavepoint(client, stmt); }
                catch (e: any) { console.warn(`[DB] Patch 070 stmt failed: ${e?.message}`); fail070++; }
              }
              if (fail070 === 0) {
                await recordPatchVersion(client, inc070Hash);
                console.log(`[DB] Incremental patch 070 complete`);
              } else {
                console.error(`[DB] Patch 070 NOT recorded: ${fail070} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 070 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 071: competitor_change_events + competitor_alert_rules ──
          // Both tables were only in the first-time schema block, so databases
          // initialised before they were added never got them and the Competitors
          // page 500s on /change-events, /change-events/stats and /alert-rules.
          try {
            const inc071: string[] = [
              `CREATE TABLE IF NOT EXISTS competitor_change_events (
                id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
                competitor_id   UUID        NOT NULL REFERENCES competitor_tracking(id) ON DELETE CASCADE,
                user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                workspace_id    UUID        REFERENCES workspaces(id) ON DELETE CASCADE,
                signal_type     TEXT        NOT NULL,
                materiality     TEXT        NOT NULL DEFAULT 'medium',
                summary         TEXT        NOT NULL,
                source_url      TEXT,
                before_snapshot TEXT,
                after_snapshot  TEXT,
                confidence      FLOAT       NOT NULL DEFAULT 0.5,
                reviewer_status TEXT        NOT NULL DEFAULT 'pending',
                reviewed_by     UUID        REFERENCES users(id),
                evidence        JSONB,
                detected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
              )`,
              `CREATE INDEX IF NOT EXISTS idx_cce_competitor ON competitor_change_events(competitor_id, detected_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_cce_user ON competitor_change_events(user_id, detected_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_cce_workspace ON competitor_change_events(workspace_id, detected_at DESC) WHERE workspace_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_cce_status ON competitor_change_events(reviewer_status) WHERE reviewer_status = 'pending'`,
              `CREATE TABLE IF NOT EXISTS competitor_alert_rules (
                id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id               UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                workspace_id          UUID        REFERENCES workspaces(id) ON DELETE CASCADE,
                signal_types          TEXT[]      NOT NULL DEFAULT ARRAY['pricing','feature','company'],
                materiality_threshold TEXT        NOT NULL DEFAULT 'medium',
                email_enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
                slack_enabled         BOOLEAN     NOT NULL DEFAULT FALSE,
                slack_webhook_url     TEXT,
                quiet_hours_start     INT,
                quiet_hours_end       INT,
                created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                UNIQUE(user_id)
              )`,
            ];
            const inc071Hash = 'inc071:competitor_change_events_alert_rules';
            if (await isPatchVersionApplied(client, inc071Hash)) {
              console.log(`[DB] Incremental patch 071 skipped, already applied`);
            } else {
              let fail071 = 0;
              for (const stmt of inc071) {
                try { await queryInSavepoint(client, stmt); }
                catch (e: any) { console.warn(`[DB] Patch 071 stmt failed: ${e?.message}`); fail071++; }
              }
              if (fail071 === 0) {
                await recordPatchVersion(client, inc071Hash);
                console.log(`[DB] Incremental patch 071 complete`);
              } else {
                console.error(`[DB] Patch 071 NOT recorded: ${fail071} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 071 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 072: tables that only existed in the first-time schema block ──
          // Production was initialised before these were added to the bootstrap
          // block, and no incremental patch created them (checked against the
          // prod catalog on 15 Dec 2026). Same DDL as the bootstrap block.
          try {
            const inc072: string[] = [
              `CREATE TABLE IF NOT EXISTS email_deliveries (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
                  to_email VARCHAR(320) NOT NULL,
                  email_type VARCHAR(80) NOT NULL,
                  request_id VARCHAR(255) NOT NULL UNIQUE,
                  stripe_event_id VARCHAR(255),
                  status VARCHAR(20) NOT NULL DEFAULT 'pending',
                  last_error VARCHAR(1500),
                  metadata JSONB,
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_email_deliveries_user_id ON email_deliveries(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_email_deliveries_status ON email_deliveries(status, updated_at DESC)`,
              `CREATE TABLE IF NOT EXISTS fix_learning_ledger (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  tenant_id UUID,
                  user_id UUID NOT NULL,
                  workspace_id UUID,
                  job_id UUID NOT NULL,
                  audit_id_before UUID,
                  audit_id_after UUID,
                  url VARCHAR(2048) NOT NULL,
                  route_key VARCHAR(120),
                  viewport_bucket VARCHAR(32),
                  issue_signature VARCHAR(256) NOT NULL,
                  patch_hash VARCHAR(64),
                  patch_type VARCHAR(60),
                  evidence_ids JSONB DEFAULT '[]'::jsonb,
                  lifecycle_event VARCHAR(32) NOT NULL,
                  score_before NUMERIC(6,2),
                  score_after NUMERIC(6,2),
                  score_delta NUMERIC(6,2),
                  citation_before INTEGER DEFAULT 0,
                  citation_after INTEGER DEFAULT 0,
                  citation_delta INTEGER DEFAULT 0,
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_fll_issue_sig ON fix_learning_ledger(issue_signature, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_fll_user_job ON fix_learning_ledger(user_id, job_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fll_route ON fix_learning_ledger(route_key, viewport_bucket, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_fll_event ON fix_learning_ledger(lifecycle_event, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS fix_job_locks (
                  job_id UUID PRIMARY KEY,
                  user_id UUID NOT NULL,
                  workspace_id UUID,
                  locked_at TIMESTAMPTZ DEFAULT NOW(),
                  lock_expires_at TIMESTAMPTZ NOT NULL,
                  lock_token VARCHAR(128) NOT NULL UNIQUE,
                  execution_instance VARCHAR(256),
                  UNIQUE(job_id, lock_token)
                )`,
              `CREATE INDEX IF NOT EXISTS idx_fjl_user ON fix_job_locks(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_fjl_expires ON fix_job_locks(lock_expires_at)`,
              `CREATE TABLE IF NOT EXISTS quota_events (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID NOT NULL,
                  metric VARCHAR(50) NOT NULL,
                  action VARCHAR(20) NOT NULL,
                  plan VARCHAR(30),
                  used INTEGER NOT NULL,
                  limit_val INTEGER NOT NULL,
                  pct NUMERIC(5,2),
                  endpoint VARCHAR(255),
                  created_at TIMESTAMPTZ DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_quota_events_user_created ON quota_events(user_id, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_quota_events_action ON quota_events(action, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS citation_verification_results (
                  id UUID PRIMARY KEY,
                  claim TEXT NOT NULL,
                  cited_url TEXT NOT NULL,
                  ledger_id UUID,
                  audit_id UUID,
                  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
                  trace_id TEXT,
                  exists_ok BOOLEAN NOT NULL DEFAULT FALSE,
                  http_status SMALLINT,
                  page_content_length INTEGER,
                  relevance_score NUMERIC(6,3),
                  relevance_method VARCHAR(20),
                  best_matching_chunk TEXT,
                  support_level VARCHAR(20),
                  judge_explanation TEXT,
                  key_evidence TEXT,
                  support_confidence NUMERIC(4,3),
                  faithfulness_score NUMERIC(4,3),
                  faithfulness_issues JSONB,
                  problem_type VARCHAR(30) NOT NULL DEFAULT 'none',
                  overall_verdict VARCHAR(20) NOT NULL DEFAULT 'unverified',
                  model_used VARCHAR(100),
                  provider_used VARCHAR(50),
                  levels_run JSONB NOT NULL DEFAULT '[]',
                  error TEXT,
                  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_cite_verify_user_time ON citation_verification_results(user_id, verified_at DESC) WHERE user_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_cite_verify_url ON citation_verification_results(cited_url, verified_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_cite_verify_verdict ON citation_verification_results(overall_verdict, verified_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_cite_verify_ledger ON citation_verification_results(ledger_id) WHERE ledger_id IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_cite_verify_audit ON citation_verification_results(audit_id) WHERE audit_id IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS domain_audit_runs (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID NOT NULL,
                  workspace_id UUID,
                  root_url TEXT NOT NULL,
                  root_host TEXT NOT NULL DEFAULT '',
                  status VARCHAR(16) NOT NULL DEFAULT 'discovering' CHECK (status IN ('discovering','scanning','aggregating','complete','failed')),
                  max_pages INT NOT NULL DEFAULT 5,
                  max_depth INT NOT NULL DEFAULT 2,
                  discovered_count INT NOT NULL DEFAULT 0,
                  scanned_count INT NOT NULL DEFAULT 0,
                  site_score INT,
                  entity_resolution_score INT,
                  summary JSONB,
                  error TEXT,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  completed_at TIMESTAMPTZ
                )`,
              `CREATE INDEX IF NOT EXISTS idx_domain_audit_runs_user ON domain_audit_runs(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_domain_audit_runs_status ON domain_audit_runs(status)`,
              `CREATE INDEX IF NOT EXISTS idx_domain_audit_runs_created ON domain_audit_runs(created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS domain_audit_pages (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  run_id UUID NOT NULL REFERENCES domain_audit_runs(id) ON DELETE CASCADE,
                  url TEXT NOT NULL,
                  depth INT NOT NULL DEFAULT 0,
                  is_homepage BOOLEAN NOT NULL DEFAULT FALSE,
                  weight FLOAT NOT NULL DEFAULT 1,
                  status VARCHAR(12) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','scanned','failed')),
                  score INT,
                  entity_clarity INT,
                  findings JSONB,
                  evidence_summary JSONB,
                  error TEXT,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  UNIQUE (run_id, url)
                )`,
              `CREATE INDEX IF NOT EXISTS idx_domain_audit_pages_run ON domain_audit_pages(run_id)`,
              `CREATE INDEX IF NOT EXISTS idx_domain_audit_pages_status ON domain_audit_pages(status)`,
              `CREATE TABLE IF NOT EXISTS solana_payments (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID,
                  service VARCHAR(64) NOT NULL DEFAULT '',
                  amount_atomic BIGINT NOT NULL,
                  amount_usd NUMERIC(12,4) NOT NULL,
                  memo TEXT NOT NULL,
                  recipient TEXT NOT NULL,
                  usdc_mint TEXT NOT NULL,
                  network VARCHAR(64) NOT NULL DEFAULT 'solana-mainnet',
                  status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','expired','failed')),
                  signature TEXT,
                  credits_granted INT NOT NULL DEFAULT 0,
                  verified_at TIMESTAMPTZ,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes')
                )`,
              `CREATE INDEX IF NOT EXISTS idx_solana_payments_user ON solana_payments(user_id)`,
              `CREATE INDEX IF NOT EXISTS idx_solana_payments_status ON solana_payments(status)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_solana_payments_signature_unique ON solana_payments(signature) WHERE signature IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS visibility_simulations (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  dataset_entry_id UUID NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
                  user_id UUID NOT NULL,
                  scan_id UUID,
                  simulation_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  overall_score FLOAT NOT NULL,
                  citation_probability FLOAT,
                  semantic_uniqueness FLOAT,
                  entity_authority FLOAT,
                  cross_page_coherence FLOAT,
                  structured_readiness FLOAT,
                  query_count INTEGER,
                  top_gaps JSONB,
                  recommendations JSONB,
                  raw_simulation_data JSONB,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_visibility_simulations_entry ON visibility_simulations(dataset_entry_id)`,
              `CREATE INDEX IF NOT EXISTS idx_visibility_simulations_user_score ON visibility_simulations(user_id, overall_score DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_visibility_simulations_ts ON visibility_simulations(simulation_timestamp DESC)`,
              `CREATE TABLE IF NOT EXISTS dataset_visibility_links (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  dataset_entry_id UUID NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
                  simulation_id UUID NOT NULL REFERENCES visibility_simulations(id) ON DELETE CASCADE,
                  user_id UUID NOT NULL,
                  link_type TEXT NOT NULL,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  UNIQUE(dataset_entry_id, simulation_id)
                )`,
              `CREATE TABLE IF NOT EXISTS ecommerce_connections (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  platform VARCHAR(40) NOT NULL,
                  store_url TEXT NOT NULL,
                  auth_payload JSONB NOT NULL DEFAULT '{}',
                  status VARCHAR(20) NOT NULL DEFAULT 'connected',
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_ecom_connections_user ON ecommerce_connections(user_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS ecommerce_products (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  connection_id UUID NOT NULL REFERENCES ecommerce_connections(id) ON DELETE CASCADE,
                  source_product_id TEXT NOT NULL,
                  title TEXT NOT NULL DEFAULT '',
                  description TEXT NOT NULL DEFAULT '',
                  product_url TEXT NOT NULL DEFAULT '',
                  metadata JSONB NOT NULL DEFAULT '{}',
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  UNIQUE (user_id, connection_id, source_product_id)
                )`,
              `CREATE INDEX IF NOT EXISTS idx_ecom_products_user ON ecommerce_products(user_id, updated_at DESC)`,
              `CREATE TABLE IF NOT EXISTS ecommerce_product_optimizations (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  product_id UUID NOT NULL REFERENCES ecommerce_products(id) ON DELETE CASCADE,
                  scan_id UUID NOT NULL,
                  prompt_version TEXT NOT NULL,
                  before_payload JSONB NOT NULL,
                  after_payload JSONB NOT NULL,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_ecom_opts_user_scan ON ecommerce_product_optimizations(user_id, scan_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS ecommerce_publish_events (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  product_id UUID NOT NULL REFERENCES ecommerce_products(id) ON DELETE CASCADE,
                  optimization_id UUID NOT NULL REFERENCES ecommerce_product_optimizations(id) ON DELETE CASCADE,
                  publish_target TEXT NOT NULL DEFAULT 'platform_api',
                  status TEXT NOT NULL DEFAULT 'queued',
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_ecom_publish_user ON ecommerce_publish_events(user_id, created_at DESC)`,
              `CREATE TABLE IF NOT EXISTS agent_registrations (
                  registration_id TEXT PRIMARY KEY,
                  registration_type TEXT NOT NULL CHECK (registration_type IN ('identity_assertion','service_auth','anonymous')),
                  claim_token TEXT UNIQUE,
                  user_code TEXT UNIQUE,
                  agent_id TEXT,
                  agent_email TEXT,
                  user_email TEXT,
                  id_jag_issuer TEXT,
                  id_jag_sub TEXT,
                  verified_at TIMESTAMPTZ,
                  expires_at TIMESTAMPTZ NOT NULL,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_registrations_claim ON agent_registrations(claim_token)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_registrations_code ON agent_registrations(user_code)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_registrations_agent ON agent_registrations(agent_id)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_registrations_email ON agent_registrations(agent_email)`,
              `CREATE TABLE IF NOT EXISTS agent_tokens (
                  token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  token_hash TEXT UNIQUE NOT NULL,
                  agent_id TEXT NOT NULL,
                  scopes TEXT[],
                  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  expires_at TIMESTAMPTZ NOT NULL,
                  revoked_at TIMESTAMPTZ,
                  jti TEXT UNIQUE
                )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_tokens_agent ON agent_tokens(agent_id)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_tokens_expires ON agent_tokens(expires_at)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_tokens_revoked ON agent_tokens(revoked_at)`,
              `CREATE TABLE IF NOT EXISTS agent_identities (
                  agent_id TEXT PRIMARY KEY,
                  email TEXT UNIQUE NOT NULL,
                  verified_at TIMESTAMPTZ NOT NULL,
                  id_jag_iss TEXT,
                  id_jag_sub TEXT,
                  name TEXT,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_identities_email ON agent_identities(email)`,
              `CREATE INDEX IF NOT EXISTS idx_agent_identities_jag ON agent_identities(id_jag_iss, id_jag_sub)`,
              `CREATE TABLE IF NOT EXISTS set_events (
                  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  agent_id TEXT NOT NULL,
                  event_type TEXT NOT NULL,
                  iss TEXT NOT NULL,
                  sub TEXT NOT NULL,
                  aud TEXT,
                  event_timestamp BIGINT NOT NULL,
                  events JSONB NOT NULL,
                  delivered_at TIMESTAMPTZ,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_set_events_agent ON set_events(agent_id)`,
              `CREATE INDEX IF NOT EXISTS idx_set_events_delivered ON set_events(delivered_at)`,
              `CREATE TABLE IF NOT EXISTS agent_budget_limits (
                  wallet TEXT PRIMARY KEY,
                  daily_limit NUMERIC(20,8) NOT NULL DEFAULT 10.00,
                  monthly_limit NUMERIC(20,8) NOT NULL DEFAULT 100.00,
                  calls_per_minute INTEGER NOT NULL DEFAULT 10,
                  blocked BOOLEAN NOT NULL DEFAULT FALSE,
                  block_reason TEXT,
                  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_agent_budget_wallet ON agent_budget_limits(wallet)`,
              // Also bootstrap-only in this file (their other CREATE is in
              // db/migrations/*.sql, which nothing runs). Harmless if present.
              `CREATE TABLE IF NOT EXISTS stripe_events (
                  id TEXT PRIMARY KEY,
                  type TEXT NOT NULL,
                  payload JSONB NOT NULL,
                  received_at TIMESTAMPTZ,
                  processing_status TEXT,
                  processed_at TIMESTAMPTZ,
                  error TEXT,
                  error_reason TEXT,
                  signature_verified BOOLEAN DEFAULT FALSE,
                  customer_id TEXT,
                  subscription_id TEXT,
                  idempotency_key TEXT,
                  created_at TIMESTAMPTZ DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_stripe_events_type_created ON stripe_events(type, created_at DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_stripe_events_processed ON stripe_events(processed_at DESC)`,
              `CREATE TABLE IF NOT EXISTS credit_reservations (
                  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  amount NUMERIC(12,2) NOT NULL,
                  request_id TEXT,
                  source VARCHAR(30) NOT NULL DEFAULT 'gateway',
                  status VARCHAR(20) NOT NULL DEFAULT 'reserved',
                  expires_at TIMESTAMPTZ NOT NULL,
                  committed_at TIMESTAMPTZ,
                  released_at TIMESTAMPTZ,
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_credit_reservations_user_status ON credit_reservations(user_id, status, expires_at)`,
              `CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_reservations_user_request_id ON credit_reservations(user_id, request_id) WHERE request_id IS NOT NULL`,
              `CREATE TABLE IF NOT EXISTS dataset_visibility (
                  id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
                  dataset_entry_id    UUID         NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
                  user_id             UUID         NOT NULL,
                  visibility_score    FLOAT        NOT NULL DEFAULT 0,
                  drift_index         FLOAT        NOT NULL DEFAULT 0,
                  brag_confidence     FLOAT        NOT NULL DEFAULT 0,
                  query_source        TEXT         NOT NULL DEFAULT '',
                  url                 TEXT         NOT NULL DEFAULT '',
                  exposure_count      INT          NOT NULL DEFAULT 0,
                  model_id            TEXT,
                  supervisor_run_id   TEXT,
                  last_seen           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
                  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
                )`,
              `CREATE INDEX IF NOT EXISTS idx_dv_entry      ON dataset_visibility(dataset_entry_id, last_seen DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_dv_user       ON dataset_visibility(user_id, last_seen DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_dv_score      ON dataset_visibility(visibility_score DESC)`,
              `CREATE INDEX IF NOT EXISTS idx_dv_supervisor ON dataset_visibility(supervisor_run_id) WHERE supervisor_run_id IS NOT NULL`,
              `ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS adwin_window_size INTEGER DEFAULT 0`,
              `ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS adwin_mean FLOAT`,
              `ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS last_adwin_drift_at TIMESTAMPTZ`,
              `ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS drift_type TEXT`,
              `ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS semantic_drift_index FLOAT`,
              `CREATE INDEX IF NOT EXISTS idx_dataset_visibility_adwin_drift ON dataset_visibility(user_id, last_adwin_drift_at DESC) WHERE last_adwin_drift_at IS NOT NULL`,
              `CREATE INDEX IF NOT EXISTS idx_dataset_visibility_semantic_drift ON dataset_visibility(user_id, semantic_drift_index DESC) WHERE semantic_drift_index IS NOT NULL`,
              `CREATE OR REPLACE FUNCTION enforce_dataset_visibility_owner_match()
                RETURNS trigger AS $$
                DECLARE
                  entry_owner UUID;
                BEGIN
                  SELECT de.user_id
                    INTO entry_owner
                    FROM dataset_entries de
                   WHERE de.id = NEW.dataset_entry_id;

                  IF entry_owner IS NULL THEN
                    RAISE EXCEPTION 'dataset entry % not found', NEW.dataset_entry_id;
                  END IF;

                  IF NEW.user_id IS DISTINCT FROM entry_owner THEN
                    RAISE EXCEPTION 'dataset visibility owner mismatch for entry %', NEW.dataset_entry_id;
                  END IF;

                  RETURN NEW;
                END;
                $$ LANGUAGE plpgsql`,
              `DROP TRIGGER IF EXISTS trg_enforce_dataset_visibility_owner_match ON dataset_visibility`,
              `CREATE TRIGGER trg_enforce_dataset_visibility_owner_match
                BEFORE INSERT OR UPDATE OF dataset_entry_id, user_id
                ON dataset_visibility
                FOR EACH ROW
                EXECUTE FUNCTION enforce_dataset_visibility_owner_match()`,
            ];
            const inc072Hash = 'inc072:bootstrap_only_tables';
            if (await isPatchVersionApplied(client, inc072Hash)) {
              console.log(`[DB] Incremental patch 072 skipped, already applied`);
            } else {
              let fail072 = 0;
              for (const stmt of inc072) {
                try { await queryInSavepoint(client, stmt); }
                catch (e: any) { console.warn(`[DB] Patch 072 stmt failed: ${e?.message}`); fail072++; }
              }
              if (fail072 === 0) {
                await recordPatchVersion(client, inc072Hash);
                console.log(`[DB] Incremental patch 072 complete: ${inc072.length} statements applied`);
              } else {
                console.error(`[DB] Patch 072 NOT recorded: ${fail072} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 072 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 073: users.lifetime_audit_count ──
          // The per-tier cleanup trims old audit rows and usage_daily keeps only
          // 90 days, so neither can say how many audits a user has completed in
          // total. This counter goes up once per audit that reaches a score
          // (insert with a score, or a pending row that later gets one) and is
          // never trimmed. The backfill seeds it from the best lower bound we
          // still have. A counter failure must never block an audit write.
          try {
            const inc073: string[] = [
              `ALTER TABLE users ADD COLUMN IF NOT EXISTS lifetime_audit_count INTEGER NOT NULL DEFAULT 0`,
              `CREATE OR REPLACE FUNCTION aivis_count_completed_audit() RETURNS trigger
                 LANGUAGE plpgsql AS $$
               BEGIN
                 IF NEW.user_id IS NOT NULL
                    AND NEW.visibility_score IS NOT NULL
                    AND (TG_OP = 'INSERT' OR OLD.visibility_score IS NULL) THEN
                   BEGIN
                     UPDATE users
                        SET lifetime_audit_count = lifetime_audit_count + 1
                      WHERE id = NEW.user_id;
                   EXCEPTION WHEN others THEN
                     RAISE WARNING 'lifetime_audit_count update skipped: %', SQLERRM;
                   END;
                 END IF;
                 RETURN NULL;
               END
               $$`,
              `DROP TRIGGER IF EXISTS trg_audits_lifetime_count ON audits`,
              `CREATE TRIGGER trg_audits_lifetime_count
                 AFTER INSERT OR UPDATE OF visibility_score ON audits
                 FOR EACH ROW EXECUTE FUNCTION aivis_count_completed_audit()`,
              `UPDATE users u
                  SET lifetime_audit_count = s.n
                 FROM (
                   SELECT user_id, MAX(n)::int AS n FROM (
                     SELECT user_id, COUNT(*)::int AS n
                       FROM audits
                      WHERE user_id IS NOT NULL AND visibility_score IS NOT NULL
                      GROUP BY user_id
                     UNION ALL
                     SELECT user_id, COALESCE(SUM(requests), 0)::int AS n
                       FROM usage_daily
                      GROUP BY user_id
                   ) x
                   GROUP BY user_id
                 ) s
                WHERE s.user_id = u.id
                  AND s.n > u.lifetime_audit_count`,
            ];
            const inc073Hash = 'inc073:users_lifetime_audit_count';
            if (await isPatchVersionApplied(client, inc073Hash)) {
              console.log(`[DB] Incremental patch 073 skipped, already applied`);
            } else {
              let fail073 = 0;
              for (const stmt of inc073) {
                try { await queryInSavepoint(client, stmt); }
                catch (e: any) { console.warn(`[DB] Patch 073 stmt failed: ${e?.message}`); fail073++; }
              }
              if (fail073 === 0) {
                await recordPatchVersion(client, inc073Hash);
                console.log(`[DB] Incremental patch 073 complete: ${inc073.length} statements applied`);
              } else {
                console.error(`[DB] Patch 073 NOT recorded: ${fail073} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 073 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 074: better lifetime_audit_count seed ──
          // Patch 073 seeded the counter from stored rows and usage_daily only.
          // This raises it (never lowers it) to the best lower bound from every
          // record that survives audit trimming. Audits counted by the 073
          // trigger since deploy are in stored rows and usage_daily too.
          try {
            const inc074: string[] = [
              // Backfill from records that survive audit trimming. Each source
              // can only undercount, so the seed is the largest of:
              //   stored: scored audit rows still in audits;
              //   metered: usage_daily (last 90 days)
              //          + older billing periods from workspace_usage (ended
              //            before the usage_daily window, on workspaces the
              //            user owns, overlapping periods dropped)
              //          + credit-funded audits from credit_ledger (these
              //            skip usage_daily, so they never double count);
              //   milestone: the 25 / 100 audit milestones already awarded.
              `WITH stored AS (
                 SELECT user_id::text AS uid, COUNT(*)::bigint AS n
                   FROM audits
                  WHERE user_id IS NOT NULL AND visibility_score IS NOT NULL
                  GROUP BY user_id
               ),
               daily AS (
                 SELECT user_id::text AS uid, COALESCE(SUM(requests), 0)::bigint AS n
                   FROM usage_daily
                  GROUP BY user_id
               ),
               credit AS (
                 SELECT user_id::text AS uid, COUNT(*)::bigint AS n
                   FROM credit_ledger
                  WHERE type = 'usage'
                    AND delta < 0
                    AND metadata->>'reason' = 'audit_advanced_validation'
                  GROUP BY user_id
               ),
               periods AS (
                 SELECT COALESCE(o.owner_user_id, w.created_by_user_id)::text AS uid,
                        wu.period_start, wu.period_end,
                        MAX(wu.used_count)::bigint AS used
                   FROM workspace_usage wu
                   JOIN workspaces w ON w.id = wu.workspace_id
                   LEFT JOIN organizations o ON o.id = w.organization_id
                  WHERE wu.usage_key = 'audits'
                    AND wu.period_end <= date_trunc('day', NOW()) - INTERVAL '90 days'
                  GROUP BY 1, 2, 3
               ),
               history AS (
                 SELECT p.uid, COALESCE(SUM(GREATEST(p.used, 0)), 0)::bigint AS n
                   FROM periods p
                  WHERE p.uid IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM periods q
                       WHERE q.uid = p.uid
                         AND (q.period_start, q.period_end) <> (p.period_start, p.period_end)
                         AND q.period_start < p.period_end
                         AND p.period_start < q.period_end
                    )
                  GROUP BY p.uid
               ),
               milestone AS (
                 SELECT user_id::text AS uid,
                        MAX(CASE milestone_key
                              WHEN 'century_club_100' THEN 100
                              WHEN 'power_scanner_25' THEN 25
                              WHEN 'first_audit' THEN 1
                              ELSE 0 END)::bigint AS n
                   FROM user_milestones
                  GROUP BY user_id
               ),
               seed AS (
                 SELECT x.id,
                        LEAST(GREATEST(
                          COALESCE(s.n, 0),
                          COALESCE(d.n, 0) + COALESCE(h.n, 0) + COALESCE(c.n, 0),
                          COALESCE(m.n, 0)
                        ), 2147483647)::int AS n
                   FROM users x
                   LEFT JOIN stored s ON s.uid = x.id::text
                   LEFT JOIN daily d ON d.uid = x.id::text
                   LEFT JOIN credit c ON c.uid = x.id::text
                   LEFT JOIN history h ON h.uid = x.id::text
                   LEFT JOIN milestone m ON m.uid = x.id::text
               )
               UPDATE users u
                  SET lifetime_audit_count = seed.n
                 FROM seed
                WHERE seed.id = u.id
                  AND seed.n > u.lifetime_audit_count`,
            ];
            const inc074Hash = 'inc074:users_lifetime_audit_count_reseed';
            if (await isPatchVersionApplied(client, inc074Hash)) {
              console.log(`[DB] Incremental patch 074 skipped, already applied`);
            } else {
              let fail074 = 0;
              for (const stmt of inc074) {
                try { await queryInSavepoint(client, stmt); }
                catch (e: any) { console.warn(`[DB] Patch 074 stmt failed: ${e?.message}`); fail074++; }
              }
              if (fail074 === 0) {
                await recordPatchVersion(client, inc074Hash);
                console.log(`[DB] Incremental patch 074 complete: ${inc074.length} statements applied`);
              } else {
                console.error(`[DB] Patch 074 NOT recorded: ${fail074} statement(s) failed — will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 074 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 076: users.business_type (Settings > Profile) ──
          // Business Type was sent on profile save but had no column, so it
          // lived only in the browser. Additive, nullable column.
          try {
            const inc076Hash = 'inc076:users_business_type';
            if (await isPatchVersionApplied(client, inc076Hash)) {
              console.log(`[DB] Incremental patch 076 skipped, already applied`);
            } else {
              await queryInSavepoint(client, `ALTER TABLE users ADD COLUMN IF NOT EXISTS business_type VARCHAR(120)`);
              await recordPatchVersion(client, inc076Hash);
              console.log(`[DB] Incremental patch 076 complete`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 076 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 077: Score Fix model picker choice per job ──
          // Alignment+ users can pick the code-gen model; the choice id is
          // stored on the job so the queued worker runs the same model.
          try {
            const inc077Hash = 'inc077:auto_score_fix_jobs_codegen_model_choice';
            if (await isPatchVersionApplied(client, inc077Hash)) {
              console.log(`[DB] Incremental patch 077 skipped, already applied`);
            } else {
              await queryInSavepoint(
                client,
                `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS codegen_model_choice VARCHAR(48)`,
              );
              await recordPatchVersion(client, inc077Hash);
              console.log(`[DB] Incremental patch 077 complete`);
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 077 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 075: per-site isolation for audits (audits.site_id) ──
          // Ties every audit to the workspace site it was run against, via a
          // trigger, so per-site views stop using the user's last audited URL.
          try {
            if (await isPatchVersionApplied(client, AUDIT_SITE_SCOPE_PATCH_ID)) {
              console.log(`[DB] Incremental patch 075 skipped, already applied`);
            } else {
              let fail075 = 0;
              for (const stmt of AUDIT_SITE_SCOPE_STATEMENTS) {
                try { await queryInSavepoint(client, stmt); }
                catch (e: any) { console.warn(`[DB] Patch 075 stmt failed: ${e?.message}`); fail075++; }
              }
              if (fail075 === 0) {
                await recordPatchVersion(client, AUDIT_SITE_SCOPE_PATCH_ID);
                console.log(`[DB] Incremental patch 075 complete: ${AUDIT_SITE_SCOPE_STATEMENTS.length} statements applied`);
              } else {
                console.error(`[DB] Patch 075 NOT recorded: ${fail075} statement(s) failed, will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 075 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          // ── Patch 077: per-site attribution for fix_pattern_registry (site_key) ──
          try {
            if (await isPatchVersionApplied(client, PATTERN_SITE_SCOPE_PATCH_ID)) {
              console.log(`[DB] Incremental patch 077 skipped, already applied`);
            } else {
              let fail077 = 0;
              for (const stmt of PATTERN_SITE_SCOPE_STATEMENTS) {
                try { await queryInSavepoint(client, stmt); }
                catch (e: any) { console.warn(`[DB] Patch 077 stmt failed: ${e?.message}`); fail077++; }
              }
              if (fail077 === 0) {
                await recordPatchVersion(client, PATTERN_SITE_SCOPE_PATCH_ID);
                console.log(`[DB] Incremental patch 077 complete: ${PATTERN_SITE_SCOPE_STATEMENTS.length} statements applied`);
              } else {
                console.error(`[DB] Patch 077 NOT recorded: ${fail077} statement(s) failed, will retry on next boot`);
              }
            }
          } catch (err: any) {
            console.warn(`[DB] Incremental patch 077 skipped due to error: ${err?.message || 'unknown error'}`);
          }

          try {
            await ensureProbeLabTables(client);
          } catch (error) {
            console.error("[DB] Probe Lab table bootstrap failed", {
              error: error instanceof Error ? error.message : String(error),
            });

            throw error;
          }

          // ── Self-healing reconciler: converge critical tables to canonical
          // columns every boot (un-gated; ~no-op when schema is already correct).
          try {
            await reconcileCriticalTableColumns(client);
          } catch (err: any) {
            console.error(`[DB] Critical-table reconciler failed: ${err?.message || 'unknown error'}`);
          }

          // Apache AGE is OPTIONAL openCypher sugar. The relational graph_* tables
          // above are the source of truth and fully functional without it. Attempt
          // best-effort enablement each boot; never block startup if AGE is absent
          // (it is not in the standard Railway Postgres build).
          try {
            // Pre-check availability so we don't trigger a server-side ERROR log on
            // images that don't ship AGE (e.g. the standard Railway Postgres build).
            const ageAvail = await client.query(
              `SELECT 1 FROM pg_available_extensions WHERE name = 'age' LIMIT 1`,
            );
            if ((ageAvail.rowCount ?? 0) === 0) {
              throw new Error('extension "age" is not available on this Postgres image');
            }
            await client.query(`CREATE EXTENSION IF NOT EXISTS age`);
            await client.query(`LOAD 'age'`);
            await client.query(`SET search_path = ag_catalog, "$user", public`);
            await client.query(
              `SELECT create_graph('aivis_knowledge_graph') WHERE NOT EXISTS (
               SELECT 1 FROM ag_catalog.ag_graph WHERE name = 'aivis_knowledge_graph'
             )`,
            );
            console.log('[DB] Apache AGE enabled (openCypher graph available)');
          } catch (ageErr: any) {
            console.info(
              `[DB] Apache AGE unavailable, using relational graph_* tables (openCypher disabled): ${String(ageErr?.message || ageErr).slice(0, 120)}`,
            );
          }

          if (bootstrapDeferredStatements.length > 0) {
            // Second half of a fresh bootstrap: the patches above have added
            // the columns these deferred bootstrap statements depend on.
            bootstrapDeferredStatements = await applyStatementsUntilStable(
              client,
              bootstrapDeferredStatements,
              'Bootstrap (after patches)',
            );
          }

          markDatabaseAvailable();
          console.log("[DB] Database already initialized, schema verified");
          // Commit the transaction before returning. This path still acquired
          // the transaction-scoped advisory lock and may have applied patches,
          // so returning without COMMIT would roll those changes back in the
          // inner finally block and force the work to repeat on the next boot.
          await client.query('COMMIT');
          txCommitted = true;
          migrationsRan = true;
          // The transaction-scoped advisory lock is released automatically by
          // COMMIT or ROLLBACK. Do not call pg_advisory_unlock(): that function
          // applies only to session-scoped pg_advisory_lock().
          return;
        }

        console.log(
          `[DB] Running database migrations (non-transactional) - attempt ${attempt}/${maxRetries}...`,
        );
        // Savepoints: a failed CREATE EXTENSION must not abort the migration
        // transaction (it used to, so a Postgres without pgvector could never
        // be bootstrapped even though pgvector is meant to be optional).
        try {
          await queryInSavepoint(client, `CREATE EXTENSION IF NOT EXISTS pgcrypto`);
        } catch (_extErr) {
          console.warn("[DB] pgcrypto extension unavailable; digest-based schema backfills may be skipped");
        }
        // Ensure pgvector extension is available before any vector column DDL
        try {
          await queryInSavepoint(client, `CREATE EXTENSION IF NOT EXISTS vector`);
        } catch (_extErr) {
          // pgvector not installed in this Postgres instance, vector columns will be skipped
          console.warn("[DB] pgvector extension unavailable; vector indexes will not be created");
        }
        // Batch all DDL into a single round-trip to minimize connection overhead
        // (~200 queries → 1 query = ~99% reduction in compute time)
        const _ddl: string[] = [];
        const _q = (sql: string) => {
          _ddl.push(sql.trim().replace(/;\s*$/, ""));
        };
        _q(`
      CREATE TABLE IF NOT EXISTS analysis_cache (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        raw_url TEXT NOT NULL,
        url TEXT NOT NULL,
        url_hash TEXT NOT NULL UNIQUE,
        result JSONB NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'fresh',
        analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
        last_accessed_at TIMESTAMPTZ,
        invalidated_at TIMESTAMPTZ,
        hit_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        CONSTRAINT analysis_cache_status_check CHECK (status IN ('fresh', 'stale', 'expired', 'invalidated', 'revalidated'))
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_analysis_cache_url ON analysis_cache(url)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_analysis_cache_url_visibility ON analysis_cache(url) WHERE result->>'visibility_score' IS NOT NULL`,
        );
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_cache_url_hash ON analysis_cache(url_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_cache_status_expires ON analysis_cache(status, expires_at)`);
        _q(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        tier VARCHAR(20) DEFAULT 'observer',
        is_verified BOOLEAN DEFAULT FALSE,
        mfa_secret VARCHAR(32),
        login_attempts INTEGER DEFAULT 0,
        locked_until TIMESTAMPTZ,
        last_login TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`);
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower_unique ON users ((LOWER(email)))`);
        _q(`CREATE INDEX IF NOT EXISTS idx_users_tier ON users(tier)`);
        _q(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        session_token_hash VARCHAR(128) UNIQUE NOT NULL,
        session_token_last4 VARCHAR(4),
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        user_agent TEXT,
        ip_address INET,
        last_active_at TIMESTAMPTZ DEFAULT NOW(),
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash ON user_sessions(session_token_hash)`,
        );
        _q(`CREATE INDEX IF NOT EXISTS idx_user_sessions_active ON user_sessions(user_id, revoked_at, expires_at DESC)`);

        // ─── Organizations / Workspaces (must be created early - many tables reference workspaces) ───
        _q(`
      CREATE TABLE IF NOT EXISTS organizations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        is_personal BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_organizations_owner ON organizations(owner_user_id)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_personal_owner ON organizations(owner_user_id) WHERE is_personal = TRUE`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        is_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (organization_id, slug)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_workspaces_org ON workspaces(organization_id)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_default_org ON workspaces(organization_id) WHERE is_default = TRUE`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS workspace_members (
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL DEFAULT 'member',
        joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (workspace_id, user_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS workspace_invites (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        email TEXT NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'member',
        token TEXT UNIQUE NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        invited_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        accepted_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_workspace_invites_token ON workspace_invites(token)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_workspace_invites_workspace ON workspace_invites(workspace_id)`,
        );
        // Ensure invited_by column exists for tables created before it was added to the schema
        _q(
          `ALTER TABLE workspace_invites ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES users(id) ON DELETE CASCADE`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS usage_daily (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        requests INT NOT NULL DEFAULT 0,
        scan_units NUMERIC(12,2) NOT NULL DEFAULT 1,
        compute_units INTEGER NOT NULL DEFAULT 0,
        entities_extracted INTEGER NOT NULL DEFAULT 0,
        citations_generated INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, date)
      )
    `);
        _q(`
      CREATE TABLE IF NOT EXISTS scan_pack_credits (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        credits_remaining NUMERIC(12,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`
      CREATE TABLE IF NOT EXISTS agent_api_keys (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
        key_hash VARCHAR(128) NOT NULL,
        key_prefix VARCHAR(24),
        name VARCHAR(120) NOT NULL DEFAULT 'Agent key',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        expires_at TIMESTAMPTZ,
        last_used_at TIMESTAMPTZ,
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_api_keys_key_hash ON agent_api_keys(key_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_api_keys_user_active ON agent_api_keys(user_id, is_active)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_api_keys_workspace ON agent_api_keys(workspace_id)`);
        _q(`
      CREATE TABLE IF NOT EXISTS agent_usage (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        credits_remaining INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (user_id, date),
        CONSTRAINT chk_agent_usage_credits_non_negative CHECK (credits_remaining >= 0)
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_usage_date ON agent_usage(date)`);
        _q(`
      CREATE TABLE IF NOT EXISTS agent_request_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        trace_id VARCHAR(120) NOT NULL,
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
        source VARCHAR(30) NOT NULL,
        tool_name VARCHAR(160),
        canonical_tool VARCHAR(160),
        auth_type VARCHAR(40),
        api_key_id UUID,
        tier VARCHAR(40) NOT NULL,
        client_ip TEXT,
        user_agent TEXT,
        request_hash CHAR(64),
        idempotency_key TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        elapsed_ms INTEGER,
        quota_consumed NUMERIC(12,2) NOT NULL DEFAULT 0,
        error_code VARCHAR(120),
        error_message TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_request_log_user_created ON agent_request_log(user_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_request_log_source_created ON agent_request_log(source, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_request_log_tool_created ON agent_request_log(canonical_tool, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_request_log_status_created ON agent_request_log(status, created_at DESC)`);
        _q(`
      CREATE TABLE IF NOT EXISTS stripe_events (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        payload JSONB NOT NULL,
        received_at TIMESTAMPTZ,
        processing_status TEXT,
        processed_at TIMESTAMPTZ,
        error TEXT,
        error_reason TEXT,
        signature_verified BOOLEAN DEFAULT FALSE,
        customer_id TEXT,
        subscription_id TEXT,
        idempotency_key TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_stripe_events_type_created ON stripe_events(type, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_stripe_events_processed ON stripe_events(processed_at DESC)`,
        );
        // Reconcile stripe_events to be a superset of stripe_webhook_events schema (migration 024)
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS processing_status TEXT`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS livemode BOOLEAN DEFAULT FALSE`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS processing_ms INTEGER`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS error_reason TEXT`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS signature_verified BOOLEAN DEFAULT FALSE`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS customer_id TEXT`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS subscription_id TEXT`);
        _q(`ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS idempotency_key TEXT`);
        _q(`CREATE INDEX IF NOT EXISTS idx_stripe_events_livemode ON stripe_events(livemode)`);
        _q(`
      CREATE TABLE IF NOT EXISTS credit_ledger (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type VARCHAR(40) NOT NULL,
        delta NUMERIC(12,2) NOT NULL,
        source VARCHAR(30) NOT NULL,
        request_id TEXT,
        stripe_event_id TEXT,
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created ON credit_ledger(user_id, created_at DESC)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_ledger_user_request_id ON credit_ledger(user_id, request_id) WHERE request_id IS NOT NULL`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_ledger_stripe_event_id ON credit_ledger(stripe_event_id) WHERE stripe_event_id IS NOT NULL`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS credit_reservations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount NUMERIC(12,2) NOT NULL,
        request_id TEXT,
        source VARCHAR(30) NOT NULL DEFAULT 'gateway',
        status VARCHAR(20) NOT NULL DEFAULT 'reserved',
        expires_at TIMESTAMPTZ NOT NULL,
        committed_at TIMESTAMPTZ,
        released_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_credit_reservations_user_status ON credit_reservations(user_id, status, expires_at)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_reservations_user_request_id ON credit_reservations(user_id, request_id) WHERE request_id IS NOT NULL`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS mcp_credit_deduction_failures (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tool_name VARCHAR(120) NOT NULL,
        credit_cost NUMERIC(12,2) NOT NULL,
        trace_id VARCHAR(120) NOT NULL,
        request_id VARCHAR(255) NOT NULL,
        dedupe_key CHAR(64) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processed_at TIMESTAMPTZ,
        last_error TEXT,
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        CONSTRAINT chk_mcp_credit_deduction_status CHECK (status IN ('pending', 'completed', 'failed')),
        CONSTRAINT chk_mcp_credit_deduction_attempts_non_negative CHECK (attempts >= 0)
      )
    `);
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_credit_deduction_dedupe ON mcp_credit_deduction_failures(dedupe_key)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_mcp_credit_deduction_status_next ON mcp_credit_deduction_failures(status, next_attempt_at)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_mcp_credit_deduction_user_created ON mcp_credit_deduction_failures(user_id, created_at DESC)`);
        _q(`
      CREATE TABLE IF NOT EXISTS scan_pack_transactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        pack_key VARCHAR(64) NOT NULL,
        credits_added NUMERIC(12,2) NOT NULL,
        amount_cents INT,
        currency VARCHAR(10) DEFAULT 'usd',
        stripe_session_id VARCHAR(255) UNIQUE,
        stripe_payment_intent_id VARCHAR(255),
        status VARCHAR(30) DEFAULT 'completed',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_scan_pack_tx_user_id ON scan_pack_transactions(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_scan_pack_tx_pack_key ON scan_pack_transactions(pack_key)`,
        );
        _q(
          `ALTER TABLE scan_pack_transactions ADD COLUMN IF NOT EXISTS bonus_percent INT NOT NULL DEFAULT 0`,
        );
        _q(
          `ALTER TABLE scan_pack_transactions ADD COLUMN IF NOT EXISTS bonus_source VARCHAR(80)`,
        );
        _q(
          `ALTER TABLE scan_pack_credits ALTER COLUMN credits_remaining TYPE NUMERIC(12,2) USING credits_remaining::numeric(12,2)`,
        );
        _q(
          `ALTER TABLE scan_pack_transactions ALTER COLUMN credits_added TYPE NUMERIC(12,2) USING credits_added::numeric(12,2)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS credit_usage_ledger (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        delta_credits NUMERIC(12,2) NOT NULL,
        balance_after NUMERIC(12,2) NOT NULL,
        reason VARCHAR(80) NOT NULL,
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_credit_usage_ledger_user ON credit_usage_ledger(user_id, created_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS tier_credit_bonus_grants (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tier_key VARCHAR(20) NOT NULL,
        billing_period VARCHAR(20) NOT NULL,
        base_credits INT NOT NULL,
        bonus_percent INT NOT NULL,
        bonus_credits INT NOT NULL,
        total_credits_added INT NOT NULL,
        milestone_qualified BOOLEAN NOT NULL DEFAULT FALSE,
        milestone_window_minutes INT,
        reason VARCHAR(60) NOT NULL DEFAULT 'initial_tier_bonus',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, tier_key, billing_period, reason)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tier_bonus_user_id ON tier_credit_bonus_grants(user_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS referral_codes (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        code VARCHAR(24) UNIQUE NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_codes_code ON referral_codes(code)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS referral_attributions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        referrer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        referred_user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        referral_code VARCHAR(24) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        credits_awarded_referrer INT NOT NULL DEFAULT 0,
        credits_awarded_referred INT NOT NULL DEFAULT 0,
        rejected_reason TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        awarded_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(referrer_user_id, referred_user_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_attr_referrer ON referral_attributions(referrer_user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_attr_referred ON referral_attributions(referred_user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_attr_status ON referral_attributions(status)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS referral_credit_ledger (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        counterparty_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        attribution_id UUID REFERENCES referral_attributions(id) ON DELETE SET NULL,
        delta_credits INT NOT NULL,
        reason VARCHAR(80) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_ledger_user ON referral_credit_ledger(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_ledger_attr ON referral_credit_ledger(attribution_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS user_milestones (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        milestone_key VARCHAR(40) NOT NULL,
        credits_awarded NUMERIC(8,2) NOT NULL DEFAULT 0,
        unlocked_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, milestone_key)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_user_milestones_user ON user_milestones(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS tool_usage_monthly (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tool_action VARCHAR(40) NOT NULL,
        month_key VARCHAR(7) NOT NULL,
        usage_count INT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, tool_action, month_key)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tool_usage_monthly_user_month ON tool_usage_monthly(user_id, month_key)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS newsletter_dispatches (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        edition_key VARCHAR(32) NOT NULL,
        channel VARCHAR(20) NOT NULL DEFAULT 'email',
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, edition_key)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_newsletter_dispatches_edition ON newsletter_dispatches(edition_key)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_newsletter_dispatches_user ON newsletter_dispatches(user_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS mention_digest_dispatches (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        digest_week_key VARCHAR(16) NOT NULL,
        mention_volume INTEGER NOT NULL DEFAULT 0,
        source_count INTEGER NOT NULL DEFAULT 0,
        metadata JSONB,
        sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, digest_week_key)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_mention_digest_dispatches_user_sent ON mention_digest_dispatches(user_id, sent_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_mention_digest_dispatches_week ON mention_digest_dispatches(digest_week_key)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS admin_runtime_settings (
        key VARCHAR(100) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_admin_runtime_settings_updated ON admin_runtime_settings(updated_at DESC)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS newsletter_editions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        edition_key VARCHAR(64) UNIQUE NOT NULL,
        title VARCHAR(180),
        summary TEXT,
        status VARCHAR(20) NOT NULL DEFAULT 'draft',
        metadata JSONB,
        created_by VARCHAR(80) NOT NULL DEFAULT 'admin',
        sent_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_newsletter_editions_status_created ON newsletter_editions(status, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_newsletter_editions_key ON newsletter_editions(edition_key)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS user_notification_preferences (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
        share_link_expiration_days INTEGER NOT NULL DEFAULT 30,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS share_link_expiration_days INTEGER`,
        );
        _q(
          `UPDATE user_notification_preferences SET share_link_expiration_days = 30 WHERE share_link_expiration_days IS NULL`,
        );
        _q(
          `ALTER TABLE user_notification_preferences ALTER COLUMN share_link_expiration_days SET DEFAULT 30`,
        );
        _q(
          `ALTER TABLE user_notification_preferences ALTER COLUMN share_link_expiration_days SET NOT NULL`,
        );
        _q(
          `ALTER TABLE user_notification_preferences DROP CONSTRAINT IF EXISTS user_notification_preferences_share_link_expiration_days_check`,
        );
        _q(`
      ALTER TABLE user_notification_preferences
      ADD CONSTRAINT user_notification_preferences_share_link_expiration_days_check
      CHECK (share_link_expiration_days IN (0, 7, 14, 30, 90))
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_user_notification_email ON user_notification_preferences(email_notifications)`,
        );
        // Granular notification preferences - per-category and channel toggles (2026-03-29)
        _q(
          `ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE`,
        );
        _q(
          `ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS sound_enabled BOOLEAN NOT NULL DEFAULT TRUE`,
        );
        _q(
          `ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS browser_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
        );
        _q(
          `ALTER TABLE user_notification_preferences ADD COLUMN IF NOT EXISTS muted_categories TEXT[] NOT NULL DEFAULT '{}'`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        scope VARCHAR(20) NOT NULL DEFAULT 'user',
        event_type VARCHAR(80) NOT NULL,
        type VARCHAR(80),
        title VARCHAR(140) NOT NULL,
        message VARCHAR(500) NOT NULL,
        metadata JSONB,
        reference_id TEXT,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type VARCHAR(80)`);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_notifications_scope_created ON notifications(scope, created_at DESC)`,
        );
        _q(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS reference_id TEXT`);
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_reference ON notifications(user_id, event_type, reference_id) WHERE reference_id IS NOT NULL`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(is_read, created_at DESC)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS email_deliveries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        to_email VARCHAR(320) NOT NULL,
        email_type VARCHAR(80) NOT NULL,
        request_id VARCHAR(255) NOT NULL UNIQUE,
        stripe_event_id VARCHAR(255),
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        last_error VARCHAR(1500),
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_email_deliveries_user_id ON email_deliveries(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_email_deliveries_status ON email_deliveries(status, updated_at DESC)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS notification_reads (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
        read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, notification_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON notification_reads(user_id, read_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_notification_reads_notification ON notification_reads(notification_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS scheduled_platform_notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        event_type VARCHAR(80) NOT NULL DEFAULT 'platform_event',
        title VARCHAR(140) NOT NULL,
        message VARCHAR(500) NOT NULL,
        metadata JSONB,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        scheduled_for TIMESTAMPTZ NOT NULL,
        published_at TIMESTAMPTZ,
        created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        last_error VARCHAR(400),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_scheduled_platform_notifications_status_time ON scheduled_platform_notifications(status, scheduled_for ASC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_scheduled_platform_notifications_created_by ON scheduled_platform_notifications(created_by_user_id, created_at DESC)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS payments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        stripe_customer_id VARCHAR(255),
        stripe_subscription_id VARCHAR(255),
        plan VARCHAR(50),
        status VARCHAR(50),
        current_period_start TIMESTAMPTZ,
        current_period_end TIMESTAMPTZ,
        last_synced_at TIMESTAMPTZ,
        stripe_last_event_id VARCHAR(255),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_last_event_id ON payments(stripe_last_event_id) WHERE stripe_last_event_id IS NOT NULL`);
        // CRITICAL FIX: Add missing columns required by entitlementGuard.ts
        // - tier: used by recoverTierFromPayments() to recover user tier from payment history
        // - completed_at: used for ORDER BY in tier recovery query
        // These columns were missing from the original schema, causing 500 errors on login
        // for Observer tier users. See PRODUCTION_ERRORS_ANALYSIS.md for details.
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS tier VARCHAR(40)`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ`);
        _q(`CREATE INDEX IF NOT EXISTS idx_payments_user_status_completed ON payments(user_id, status, completed_at DESC) WHERE status = 'completed'`);
        _q(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        stripe_subscription_id VARCHAR(255) UNIQUE NOT NULL,
        status VARCHAR(40) NOT NULL,
        price_id VARCHAR(255),
        current_period_end TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status)`,
        );

        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`);
        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT`);
        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS stripe_price_id TEXT`);
        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_key TEXT`);
        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_interval TEXT`);
        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS current_period_start TIMESTAMPTZ`);
        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN DEFAULT FALSE`);
        _q(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_end TIMESTAMPTZ`);
        _q(`CREATE INDEX IF NOT EXISTS idx_subscriptions_workspace_status ON subscriptions(workspace_id, status, updated_at DESC)`);

        _q(`
      CREATE TABLE IF NOT EXISTS usage (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        audits_used INT NOT NULL DEFAULT 0,
        period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        period_end TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '1 month'),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`
      CREATE TABLE IF NOT EXISTS audits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        normalized_url TEXT,
        run_group_id UUID NOT NULL DEFAULT gen_random_uuid(),
        prior_run_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        snapshot_kind VARCHAR(20) NOT NULL DEFAULT 'snapshot',
        visibility_score INTEGER,
        google_ai_optimization_checklist JSONB,
        result JSONB,
        status VARCHAR(20) DEFAULT 'completed',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ,
        CONSTRAINT audits_snapshot_kind_check CHECK (snapshot_kind IN ('snapshot', 'delta'))
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_user_id ON audits(user_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_user_created_desc ON audits(user_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_user_entity_id ON audits(user_id, entity_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_workspace_created_desc ON audits(workspace_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_url ON audits(url) WHERE url IS NOT NULL`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_normalized_url_created ON audits(normalized_url, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_run_group_created ON audits(run_group_id, created_at DESC)`);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audits_created_at ON audits(created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audits_status ON audits(status) WHERE status = 'queued'`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS competitor_tracking (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        competitor_url TEXT NOT NULL,
        nickname VARCHAR(255) NOT NULL,
        latest_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        latest_score INTEGER,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, competitor_url)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_competitor_tracking_user_id ON competitor_tracking(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS citation_tests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        queries JSONB NOT NULL,
        status VARCHAR(20) DEFAULT 'pending',
        query_source VARCHAR(32) NOT NULL DEFAULT 'user_authored',
        query_generation_meta JSONB,
        results JSONB,
        summary JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_tests_user_id ON citation_tests(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_tests_workspace_id ON citation_tests(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_tests_status ON citation_tests(status)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS citation_results (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        citation_test_id UUID NOT NULL REFERENCES citation_tests(id) ON DELETE CASCADE,
        query TEXT NOT NULL,
        platform VARCHAR(20) NOT NULL,
        mentioned BOOLEAN DEFAULT FALSE,
        position INTEGER DEFAULT 0,
        excerpt TEXT,
        screenshot_url TEXT,
        competitors_mentioned JSONB,
        attribution JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_results_test_id ON citation_results(citation_test_id)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_citation_results_test_query_platform_unique
         ON citation_results(citation_test_id, query, platform)`,
        );

        // ── Visibility event lineage (Sonar + forensic benchmark sources) ──────
        _q(`
      CREATE TABLE IF NOT EXISTS visibility_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        scan_id TEXT,
        entity TEXT NOT NULL,
        prompt TEXT NOT NULL,
        model_used TEXT NOT NULL,
        cited_sources TEXT[] NOT NULL DEFAULT '{}',
        missing_sources TEXT[] NOT NULL DEFAULT '{}',
        position_rank INTEGER,
        entity_present BOOLEAN NOT NULL DEFAULT FALSE,
        raw_answer TEXT,
        probed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_visibility_events_entity_probed ON visibility_events(LOWER(entity), probed_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_visibility_events_prompt_probed ON visibility_events(prompt, probed_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_visibility_events_scan ON visibility_events(scan_id, probed_at DESC) WHERE scan_id IS NOT NULL`,
        );

        // Legacy compatibility surface used by some analytics readers.
        _q(`
      DO $$
      BEGIN
        IF to_regclass('public.visibility_event_ledger') IS NULL THEN
          EXECUTE 'CREATE VIEW visibility_event_ledger AS
            SELECT
              id,
              scan_id,
              entity,
              prompt,
              model_used,
              cited_sources,
              missing_sources,
              position_rank,
              entity_present,
              raw_answer,
              probed_at
            FROM visibility_events';
        END IF;
      END
      $$;
    `);

        _q(`
      CREATE TABLE IF NOT EXISTS citation_prompt_ledger (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        citation_test_id UUID NOT NULL REFERENCES citation_tests(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        query TEXT NOT NULL,
        prompt_text TEXT NOT NULL,
        prompt_hash VARCHAR(64) NOT NULL,
        validation_status VARCHAR(20) NOT NULL DEFAULT 'validated',
        platform VARCHAR(20) NOT NULL,
        model_used TEXT,
        model_role VARCHAR(20),
        mentioned BOOLEAN NOT NULL DEFAULT FALSE,
        position INTEGER NOT NULL DEFAULT 0,
        evidence_excerpt TEXT,
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(citation_test_id, prompt_hash, platform)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_prompt_ledger_user_created ON citation_prompt_ledger(user_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_prompt_ledger_url_created ON citation_prompt_ledger(url, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_prompt_ledger_test ON citation_prompt_ledger(citation_test_id)`,
        );

        // ─── Additive column migrations (safe to re-run) ─────────────────────────
        // users: columns added after initial schema
        const userCols: [string, string][] = [
          ["name", "VARCHAR(255)"],
          ["role", "VARCHAR(20) DEFAULT 'user'"],
          ["verification_token", "VARCHAR(128)"],
          ["verification_token_expires", "TIMESTAMPTZ"],
          ["stripe_subscription_id", "VARCHAR(255)"],
          ["stripe_customer_id", "VARCHAR(255)"],
          ["login_attempts", "INTEGER DEFAULT 0"],
          ["locked_until", "TIMESTAMPTZ"],
          ["last_login", "TIMESTAMPTZ"],
          ["mfa_secret", "VARCHAR(32)"],
          ["company", "VARCHAR(255)"],
          ["website", "TEXT"],
          ["bio", "TEXT"],
          ["avatar_url", "TEXT"],
          ["timezone", "VARCHAR(80)"],
          ["language", "VARCHAR(32)"],
          ["org_description", "TEXT"],
          ["org_logo_url", "TEXT"],
          ["org_favicon_url", "TEXT"],
          ["org_phone", "VARCHAR(64)"],
          ["org_address", "TEXT"],
          ["org_verified", "BOOLEAN DEFAULT FALSE"],
          ["org_verification_confidence", "INTEGER"],
          ["org_verification_reasons", "JSONB"],
          ["trial_ends_at", "TIMESTAMPTZ"],
          ["trial_used", "BOOLEAN DEFAULT FALSE"],
          ["trial_tier", "TEXT"],
          ["trial_started_at", "TIMESTAMPTZ"],
          ["trial_converted", "BOOLEAN DEFAULT FALSE"],
          ["last_reset_date", "TIMESTAMPTZ"],
          ["is_test", "BOOLEAN DEFAULT FALSE"],
        ];
        for (const [col, def] of userCols) {
          _q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS ${col} ${def}`);
        }

        // payments: expand to hold full Stripe lifecycle data
        const paymentCols: [string, string][] = [
          ["tier", "VARCHAR(50) DEFAULT 'observer'"],
          ["method", "VARCHAR(20) DEFAULT 'stripe'"],
          ["stripe_session_id", "VARCHAR(255)"],
          ["stripe_price_id", "VARCHAR(255)"],
          ["amount_cents", "INTEGER"],
          ["currency", "VARCHAR(10) DEFAULT 'usd'"],
          ["completed_at", "TIMESTAMPTZ"],
          ["failed_at", "TIMESTAMPTZ"],
          ["canceled_at", "TIMESTAMPTZ"],
          ["subscription_status", "VARCHAR(30)"],
          ["cancel_at_period_end", "BOOLEAN DEFAULT FALSE"],
          ["last_payment_at", "TIMESTAMPTZ"],
          ["last_invoice_id", "VARCHAR(255)"],
          ["last_failed_payment_at", "TIMESTAMPTZ"],
          ["failed_invoice_id", "VARCHAR(255)"],
          ["last_synced_at", "TIMESTAMPTZ"],
          ["stripe_last_event_id", "VARCHAR(255)"],
          ["metadata", "JSONB"],
        ];
        for (const [col, def] of paymentCols) {
          _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS ${col} ${def}`);
        }
        _q(
          `CREATE INDEX IF NOT EXISTS idx_payments_stripe_session ON payments(stripe_session_id) WHERE stripe_session_id IS NOT NULL`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_payments_stripe_sub ON payments(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS payment_state_mutations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        payment_id UUID REFERENCES payments(id) ON DELETE CASCADE,
        mutation_type VARCHAR(80) NOT NULL,
        source VARCHAR(40) NOT NULL,
        stripe_session_id VARCHAR(255),
        stripe_subscription_id VARCHAR(255),
        previous_status VARCHAR(50),
        new_status VARCHAR(50),
        previous_tier VARCHAR(50),
        new_tier VARCHAR(50),
        metadata JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_payment_state_mutations_user_created ON payment_state_mutations(user_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_payment_state_mutations_payment_created ON payment_state_mutations(payment_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_payment_state_mutations_type_created ON payment_state_mutations(mutation_type, created_at DESC)`);

        // analysis_cache: columns added after initial schema
        const cacheCols: [string, string][] = [
          ["raw_url", "TEXT"],
          ["url_hash", "TEXT"],
          ["analyzed_at", "TIMESTAMPTZ"],
          ["expires_at", "TIMESTAMPTZ"],
          ["status", "VARCHAR(20) DEFAULT 'fresh'"],
          ["last_accessed_at", "TIMESTAMPTZ"],
          ["invalidated_at", "TIMESTAMPTZ"],
          ["hit_count", "INTEGER DEFAULT 0"],
          ["updated_at", "TIMESTAMPTZ DEFAULT NOW()"],
        ];
        for (const [col, def] of cacheCols) {
          _q(`ALTER TABLE analysis_cache ADD COLUMN IF NOT EXISTS ${col} ${def}`);
        }
        _q(`UPDATE analysis_cache SET raw_url = COALESCE(raw_url, url) WHERE raw_url IS NULL`);
        _q(`UPDATE analysis_cache SET url_hash = encode(digest(COALESCE(url, raw_url), 'sha256'), 'hex') WHERE url_hash IS NULL AND COALESCE(url, raw_url) IS NOT NULL`);
        _q(`
      UPDATE analysis_cache
      SET analyzed_at = COALESCE(analyzed_at, created_at, NOW())
      WHERE analyzed_at IS NULL
    `);
        _q(`UPDATE analysis_cache SET expires_at = COALESCE(expires_at, analyzed_at + INTERVAL '7 days', NOW() + INTERVAL '7 days') WHERE expires_at IS NULL`);
        _q(`UPDATE analysis_cache SET status = CASE WHEN invalidated_at IS NOT NULL THEN 'invalidated' WHEN expires_at <= NOW() THEN 'expired' WHEN analyzed_at <= NOW() - INTERVAL '1 day' THEN 'stale' ELSE COALESCE(status, 'fresh') END`);
        _q(`ALTER TABLE analysis_cache DROP COLUMN IF EXISTS analyzed_at_timestamp`);
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_analysis_cache_url_hash_unique ON analysis_cache(url_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_cache_status_expires ON analysis_cache(status, expires_at)`);

        const sessionCols: [string, string][] = [
          ["session_token_hash", "VARCHAR(128)"],
          ["session_token_last4", "VARCHAR(4)"],
          ["revoked_at", "TIMESTAMPTZ"],
          ["last_active_at", "TIMESTAMPTZ DEFAULT NOW()"],
        ];
        for (const [col, def] of sessionCols) {
          _q(`ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS ${col} ${def}`);
        }
        _q(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_sessions' AND column_name = 'session_token') THEN EXECUTE $q$UPDATE user_sessions SET session_token_hash = encode(digest(session_token, 'sha256'), 'hex') WHERE session_token_hash IS NULL AND session_token IS NOT NULL$q$; END IF; END $$`);
        _q(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_sessions' AND column_name = 'session_token') THEN EXECUTE $q$UPDATE user_sessions SET session_token_last4 = RIGHT(session_token, 4) WHERE session_token_last4 IS NULL AND session_token IS NOT NULL$q$; END IF; END $$`);
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_user_sessions_token_hash ON user_sessions(session_token_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_user_sessions_active ON user_sessions(user_id, revoked_at, expires_at DESC)`);

        const usageCols: [string, string][] = [
          ["scan_units", "NUMERIC(12,2) NOT NULL DEFAULT 1"],
          ["compute_units", "INTEGER NOT NULL DEFAULT 0"],
          ["entities_extracted", "INTEGER NOT NULL DEFAULT 0"],
          ["citations_generated", "INTEGER NOT NULL DEFAULT 0"],
        ];
        for (const [col, def] of usageCols) {
          _q(`ALTER TABLE usage_daily ADD COLUMN IF NOT EXISTS ${col} ${def}`);
        }

        const auditCols: [string, string][] = [
          ["normalized_url", "TEXT"],
          ["run_group_id", "UUID DEFAULT gen_random_uuid()"],
          ["prior_run_id", "UUID REFERENCES audits(id) ON DELETE SET NULL"],
          ["snapshot_kind", "VARCHAR(20) DEFAULT 'snapshot'"],
          ["google_ai_optimization_checklist", "JSONB"],
        ];
        for (const [col, def] of auditCols) {
          _q(`ALTER TABLE audits ADD COLUMN IF NOT EXISTS ${col} ${def}`);
        }
        _q(`UPDATE audits SET normalized_url = COALESCE(normalized_url, url) WHERE normalized_url IS NULL`);
        _q(`UPDATE audits SET run_group_id = COALESCE(run_group_id, gen_random_uuid()) WHERE run_group_id IS NULL`);
        _q(`UPDATE audits SET snapshot_kind = COALESCE(snapshot_kind, CASE WHEN prior_run_id IS NULL THEN 'snapshot' ELSE 'delta' END) WHERE snapshot_kind IS NULL`);
        _q(`UPDATE audits
          SET google_ai_optimization_checklist = result->'google_ai_optimization_checklist'
          WHERE google_ai_optimization_checklist IS NULL
        AND result ? 'google_ai_optimization_checklist'`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_normalized_url_created ON audits(normalized_url, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_run_group_created ON audits(run_group_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_gin ON audits USING GIN (google_ai_optimization_checklist)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_status ON audits ((google_ai_optimization_checklist->>'checklist_status'))`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_score ON audits (((google_ai_optimization_checklist->>'checklist_score')::numeric))`);

        // ─── License tables ───────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS licenses (
        id VARCHAR(255) PRIMARY KEY,
        license_key VARCHAR(255) UNIQUE NOT NULL,
        email VARCHAR(255) NOT NULL,
        product_id VARCHAR(255) NOT NULL,
        product_name VARCHAR(500) NOT NULL,
        order_number INTEGER NOT NULL,
        sale_id VARCHAR(255) NOT NULL,
        purchase_date TIMESTAMP NOT NULL,
        is_active BOOLEAN DEFAULT true,
        activation_count INTEGER DEFAULT 0,
        max_activations INTEGER DEFAULT 3,
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
        _q(`
      CREATE TABLE IF NOT EXISTS license_activations (
        id VARCHAR(255) PRIMARY KEY,
        license_id VARCHAR(255) REFERENCES licenses(id),
        machine_id VARCHAR(500) NOT NULL,
        activated_at TIMESTAMP NOT NULL,
        deactivated_at TIMESTAMP,
        is_active BOOLEAN DEFAULT true,
        metadata JSONB DEFAULT '{}',
        UNIQUE(license_id, machine_id)
      )
    `);
        _q(`
      CREATE TABLE IF NOT EXISTS license_verifications (
        id VARCHAR(255) PRIMARY KEY,
        license_id VARCHAR(255) REFERENCES licenses(id),
        verified_at TIMESTAMP NOT NULL,
        metadata JSONB DEFAULT '{}'
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses(email)`);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_licenses_key ON licenses(license_key)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_activations_license ON license_activations(license_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_activations_machine ON license_activations(machine_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_verifications_license ON license_verifications(license_id)`,
        );

        // ─── Assistant usage tracking ─────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS assistant_usage (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        messages INT NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, date)
      )
    `);

        // ─── SEO crawl persistence ───────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS seo_crawls (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        root_url TEXT NOT NULL,
        max_pages INTEGER NOT NULL,
        pages_crawled INTEGER NOT NULL DEFAULT 0,
        pages_with_errors INTEGER NOT NULL DEFAULT 0,
        average_word_count INTEGER NOT NULL DEFAULT 0,
        summary JSONB NOT NULL DEFAULT '{}',
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_seo_crawls_user ON seo_crawls(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_seo_crawls_created ON seo_crawls(created_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS seo_crawl_pages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        crawl_id UUID NOT NULL REFERENCES seo_crawls(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        depth INTEGER NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'ok',
        diagnostics JSONB NOT NULL DEFAULT '{}',
        issues JSONB NOT NULL DEFAULT '[]',
        links_discovered INTEGER NOT NULL DEFAULT 0,
        canonical_url TEXT,
        word_count INTEGER,
        title TEXT,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(crawl_id, url)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_seo_crawl_pages_crawl ON seo_crawl_pages(crawl_id)`,
        );

        // ─── Scheduled Rescans ────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS scheduled_rescans (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        frequency VARCHAR(20) NOT NULL DEFAULT 'weekly',
        next_run_at TIMESTAMPTZ NOT NULL,
        last_run_at TIMESTAMPTZ,
        last_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        enabled BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, url)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_scheduled_rescans_user ON scheduled_rescans(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_scheduled_rescans_next ON scheduled_rescans(next_run_at) WHERE enabled = TRUE`,
        );

        // ─── Audit Score Snapshots ─────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS audit_score_snapshots (
        audit_id UUID PRIMARY KEY REFERENCES audits(id) ON DELETE CASCADE,
        prior_run_id UUID REFERENCES audit_score_snapshots(audit_id) ON DELETE SET NULL,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        normalized_url TEXT NOT NULL,
        visibility_score NUMERIC(6,2) NOT NULL,
        execution_class VARCHAR(40),
        information_gain VARCHAR(20),
        contradiction_status VARCHAR(20),
        blocker_count INTEGER NOT NULL DEFAULT 0,
        geo_signal_profile JSONB,
        contradiction_report JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_score_snapshots_user_url ON audit_score_snapshots(user_id, normalized_url, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_score_snapshots_workspace_url ON audit_score_snapshots(workspace_id, normalized_url, created_at DESC)`,
        );

        // ── Reconcile audit_score_snapshots schema: add SSFR pipeline columns ──
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS family_scores JSONB`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS final_score NUMERIC(6,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS score_cap INTEGER`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS score_version VARCHAR(20)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS framework_detected VARCHAR(60)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS crawlability_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS indexability_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS renderability_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS metadata_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS schema_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS entity_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS content_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS citation_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS trust_score NUMERIC(5,2)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS consensus_score NUMERIC(8,6)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS divergence_index NUMERIC(8,6)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS agreement_label VARCHAR(20)`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS per_model_scores JSONB`,
        );
        _q(
          `ALTER TABLE audit_score_snapshots ADD COLUMN IF NOT EXISTS scored_at TIMESTAMPTZ`,
        );

        // NOTE: audit_rule_results reconciliation ALTERs moved to after CREATE TABLE (line ~1315)

        // ─── Deploy Hook Endpoints ─────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS deploy_hook_endpoints (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        provider VARCHAR(24) NOT NULL DEFAULT 'generic',
        name VARCHAR(120) NOT NULL,
        secret_hash VARCHAR(128) NOT NULL,
        secret_hint VARCHAR(16) NOT NULL,
        default_url TEXT,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_deploy_hook_endpoints_workspace ON deploy_hook_endpoints(workspace_id, created_at DESC)`,
        );

        // ─── Deploy Verification Jobs ───────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS deploy_verification_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'pending',
        source VARCHAR(64) NOT NULL DEFAULT 'manual_deploy_verification',
        provider VARCHAR(32),
        environment VARCHAR(32),
        deployment_id VARCHAR(120),
        commit_sha VARCHAR(120),
        baseline_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        baseline_score NUMERIC(6,2),
        verification_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        score_after NUMERIC(6,2),
        score_delta NUMERIC(6,2),
        scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        failed_at TIMESTAMPTZ,
        last_error TEXT,
        trigger_metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_deploy_verification_jobs_user ON deploy_verification_jobs(user_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_deploy_verification_jobs_workspace ON deploy_verification_jobs(workspace_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_deploy_verification_jobs_due ON deploy_verification_jobs(scheduled_for ASC) WHERE status IN ('pending', 'failed', 'running')`,
        );

        // ─── API Keys ─────────────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS api_keys (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key_hash VARCHAR(128) NOT NULL UNIQUE,
        key_prefix VARCHAR(12) NOT NULL,
        name VARCHAR(100) NOT NULL DEFAULT 'Default',
        scopes TEXT[] NOT NULL DEFAULT '{"read:audits","read:analytics"}',
        last_used_at TIMESTAMPTZ,
        expires_at TIMESTAMPTZ,
        enabled BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id)`);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash) WHERE enabled = TRUE`,
        );

        // ─── External API Metering ───────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS api_usage_daily (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        api_key_id UUID NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        requests INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, workspace_id, api_key_id, date)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_api_usage_workspace_date ON api_usage_daily(workspace_id, date)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_api_usage_key_date ON api_usage_daily(api_key_id, date)`,
        );

        // ─── MCP API Metering ───────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS mcp_usage_daily (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        auth_type VARCHAR(20) NOT NULL,
        api_key_id UUID NOT NULL,
        date DATE NOT NULL,
        requests INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, workspace_id, auth_type, api_key_id, date)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_mcp_usage_workspace_date ON mcp_usage_daily(workspace_id, date)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_mcp_usage_auth_type_date ON mcp_usage_daily(auth_type, date)`,
        );

        // ─── Query analytics ledger ─────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS query_analytics (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        query_slug VARCHAR(255) NOT NULL,
        event VARCHAR(50) NOT NULL,
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        url TEXT,
        audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_query_analytics_created ON query_analytics(created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_query_analytics_user_created ON query_analytics(user_id, created_at DESC)`,
        );

        // ─── External API Page Validation Records ───────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS api_page_validations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        api_key_id UUID REFERENCES api_keys(id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        result JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_api_page_validations_workspace_created ON api_page_validations(workspace_id, created_at DESC)`,
        );

        // ─── MCP Export Tokens ──────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS mcp_export_tokens (
        token UUID PRIMARY KEY,
        audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        format VARCHAR(10) NOT NULL DEFAULT 'json',
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_mcp_export_tokens_expires ON mcp_export_tokens(expires_at)`,
        );

        // ─── Authority Check Cache ──────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS authority_check_cache (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        cache_key VARCHAR(512) NOT NULL,
        result JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_authority_cache_key ON authority_check_cache(user_id, cache_key)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_authority_cache_created ON authority_check_cache(created_at)`,
        );

        // ─── Consent / Compliance Persistence ───────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS user_consents (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        consent_type VARCHAR(40) NOT NULL,
        status VARCHAR(20) NOT NULL,
        policy_version VARCHAR(40),
        source VARCHAR(20) NOT NULL DEFAULT 'web',
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, workspace_id, consent_type)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_user_consents_workspace ON user_consents(workspace_id)`,
        );

        // ─── Webhooks ─────────────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS webhooks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider VARCHAR(20) NOT NULL DEFAULT 'generic',
        display_name VARCHAR(120),
        url TEXT NOT NULL,
        events TEXT[] NOT NULL DEFAULT '{"audit.completed"}',
        secret VARCHAR(64) NOT NULL,
        enabled BOOLEAN DEFAULT TRUE,
        last_triggered_at TIMESTAMPTZ,
        failure_count INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_webhooks_user ON webhooks(user_id)`);

        // ─── User Branding (White-Label) ──────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS user_branding (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        company_name VARCHAR(255),
        logo_url TEXT,
        logo_base64 TEXT,
        primary_color VARCHAR(7) DEFAULT '#0ea5e9',
        accent_color VARCHAR(7) DEFAULT '#6366f1',
        footer_text TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

        // Workspace foreign keys for tenant-scoped resources
        _q(
          `ALTER TABLE audits ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );
        _q(
          `ALTER TABLE audits ADD COLUMN IF NOT EXISTS tier_at_analysis VARCHAR(40)`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS monitoring_enabled BOOLEAN NOT NULL DEFAULT TRUE`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS monitor_frequency VARCHAR(20) NOT NULL DEFAULT 'daily'`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS next_monitor_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS last_change_detected_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS last_change_fingerprint TEXT`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS last_change_snapshot JSONB`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS last_change_evidence JSONB`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS last_score_change_reason JSONB`,
        );
        _q(
          `ALTER TABLE citation_tests ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );
        _q(
          `ALTER TABLE citation_tests ADD COLUMN IF NOT EXISTS query_source VARCHAR(32) NOT NULL DEFAULT 'user_authored'`,
        );
        _q(
          `ALTER TABLE citation_tests ADD COLUMN IF NOT EXISTS query_generation_meta JSONB`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_tests_workspace_id ON citation_tests(workspace_id)`,
        );
        _q(
          `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS source_type VARCHAR(20)`,
        );
        _q(
          `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS citation_urls JSONB`,
        );
        _q(
          `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS attribution JSONB`,
        );
        _q(
          `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS model_used TEXT`,
        );
        _q(
          `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS model_role VARCHAR(20)`,
        );
        _q(
          `ALTER TABLE scheduled_rescans ADD COLUMN IF NOT EXISTS workspace_id UUID`,
        );
        _q(
          `ALTER TABLE scheduled_rescans ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE scheduled_rescans ADD COLUMN IF NOT EXISTS last_change_fingerprint TEXT`,
        );
        _q(
          `ALTER TABLE scheduled_rescans ADD COLUMN IF NOT EXISTS last_change_snapshot JSONB`,
        );
        _q(
          `ALTER TABLE scheduled_rescans ADD COLUMN IF NOT EXISTS last_change_evidence JSONB`,
        );
        _q(
          `ALTER TABLE scheduled_rescans ADD COLUMN IF NOT EXISTS last_score_change_reason JSONB`,
        );
        _q(
          `ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );
        _q(
          `ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );
        _q(
          `ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS provider VARCHAR(20) NOT NULL DEFAULT 'generic'`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_webhooks_provider ON webhooks(provider)`,
        );
        _q(
          `ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS display_name VARCHAR(120)`,
        );
        _q(
          `ALTER TABLE user_branding ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );
        _q(
          `ALTER TABLE user_branding ADD COLUMN IF NOT EXISTS tagline VARCHAR(255)`,
        );
        _q(
          `ALTER TABLE user_branding ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255)`,
        );
        _q(`ALTER TABLE user_branding ADD COLUMN IF NOT EXISTS website_url TEXT`);
        _q(
          `ALTER TABLE user_branding ADD COLUMN IF NOT EXISTS show_cover_page BOOLEAN DEFAULT FALSE`,
        );

        // ─── Automatic Report Delivery Targets ───────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS report_delivery_targets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        provider VARCHAR(20) NOT NULL DEFAULT 'email',
        display_name VARCHAR(120),
        target TEXT NOT NULL,
        branded BOOLEAN NOT NULL DEFAULT TRUE,
        include_pdf BOOLEAN NOT NULL DEFAULT TRUE,
        include_share_link BOOLEAN NOT NULL DEFAULT TRUE,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        last_triggered_at TIMESTAMPTZ,
        failure_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_report_delivery_targets_user ON report_delivery_targets(user_id)`,
        );
        _q(
          `ALTER TABLE report_delivery_targets ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS public_report_links (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID NOT NULL UNIQUE REFERENCES audits(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
        slug VARCHAR(140) NOT NULL UNIQUE,
        public_token TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_accessed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_public_report_links_slug ON public_report_links(slug)`,
        );

        // Share links are now permanent, drop the NOT NULL constraint on expires_at
        _q(
          `ALTER TABLE public_report_links ALTER COLUMN expires_at DROP NOT NULL`,
        );

        // ─── IndexNow Submissions ─────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS indexnow_submissions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        urls JSONB NOT NULL DEFAULT '[]',
        submitted_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_indexnow_submissions_user ON indexnow_submissions(user_id)`,
        );

        // ─── Agent Tasks (GuideBot task queue) ─────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        task_type VARCHAR(60) NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}',
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
        result JSONB,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_agent_tasks_user_status ON agent_tasks(user_id, status)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_agent_tasks_pending ON agent_tasks(status, created_at) WHERE status = 'pending'`,
        );

        // ─── SSFR Audit Evidence ────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS audit_evidence (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
        family VARCHAR(20) NOT NULL CHECK (family IN ('source', 'signal', 'fact', 'relationship')),
        evidence_key TEXT NOT NULL,
        value JSONB NOT NULL DEFAULT '{}',
        source TEXT NOT NULL DEFAULT 'scraper',
        status VARCHAR(20) NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'missing', 'invalid', 'partial')),
        confidence NUMERIC(5,2) DEFAULT 1.0,
        notes JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_evidence_audit ON audit_evidence(audit_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_evidence_family ON audit_evidence(audit_id, family)`,
        );

        // ── Reconcile audit_evidence: add columns used by SSFR pipeline ──
        // The legacy deterministic-pipeline definition (line ~1825) lacks these columns.
        // If the table was created from that definition first, these must be added.
        _q(`ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS audit_id UUID`);
        _q(
          `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS family VARCHAR(20)`,
        );
        _q(
          `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS evidence_key TEXT`,
        );
        _q(
          `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS value JSONB DEFAULT '{}'`,
        );
        _q(
          `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'scraper'`,
        );
        _q(
          `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'present'`,
        );
        _q(
          `ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS confidence NUMERIC(5,2) DEFAULT 1.0`,
        );
        _q(`ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS notes JSONB`);
        _q(`ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS evidence_id VARCHAR(20)`);
        _q(`ALTER TABLE audit_evidence ADD COLUMN IF NOT EXISTS entity_id TEXT`);
        _q(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_evidence' AND column_name = 'key') THEN EXECUTE $q$ALTER TABLE audit_evidence ALTER COLUMN key DROP NOT NULL$q$; END IF; END $$`);

        // ─── SSFR Rule Results ──────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS audit_rule_results (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
        family VARCHAR(20) NOT NULL CHECK (family IN ('source', 'signal', 'fact', 'relationship')),
        rule_id TEXT NOT NULL,
        title TEXT NOT NULL,
        passed BOOLEAN NOT NULL DEFAULT FALSE,
        severity VARCHAR(12) NOT NULL DEFAULT 'medium' CHECK (severity IN ('critical', 'high', 'medium', 'low')),
        is_hard_blocker BOOLEAN NOT NULL DEFAULT FALSE,
        score_cap INTEGER,
        evidence_ids JSONB NOT NULL DEFAULT '[]',
        details JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_rule_results_audit ON audit_rule_results(audit_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_rule_results_blocker ON audit_rule_results(audit_id) WHERE is_hard_blocker = TRUE`,
        );

        // ── Reconcile audit_rule_results: add columns used by ruleEngine inserts ──
        // These columns exist in the legacy second definition but not in the primary one above.
        // ADD COLUMN IF NOT EXISTS is safe for both fresh and existing tables.
        // audit_id may be missing if the table was originally created with the legacy schema (audit_run_id).
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS audit_id UUID`,
        );
        _q(`ALTER TABLE audit_rule_results ALTER COLUMN audit_id DROP NOT NULL`);
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS description TEXT`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS score_impact NUMERIC(5,2) DEFAULT 0`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS hard_blocker BOOLEAN DEFAULT FALSE`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS evidence_ids_json JSONB DEFAULT '[]'::jsonb`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS remediation_key VARCHAR(80)`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS family VARCHAR(20)`,
        );
        _q(`ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS title TEXT`);
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS passed BOOLEAN DEFAULT FALSE`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS severity VARCHAR(12) DEFAULT 'medium'`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS is_hard_blocker BOOLEAN DEFAULT FALSE`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS score_cap INTEGER`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS evidence_ids JSONB DEFAULT '[]'`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS details JSONB`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS audit_run_id UUID`,
        );
        _q(
          `ALTER TABLE audit_rule_results ADD COLUMN IF NOT EXISTS details JSONB`,
        );

        // ── Fix evidence_ids column type: legacy schema created it as UUID[] but
        //    the rule engine stores string keys (e.g. 'organization_schema'), not UUIDs.
        //    Convert to JSONB so JSON.stringify(r.evidence_ids) inserts cleanly.
        _q(`
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = 'audit_rule_results'
              AND column_name = 'evidence_ids'
              AND data_type = 'ARRAY'
          ) THEN
            ALTER TABLE audit_rule_results
              ALTER COLUMN evidence_ids DROP DEFAULT,
              ALTER COLUMN evidence_ids TYPE JSONB USING COALESCE(to_jsonb(evidence_ids), '[]'::jsonb),
              ALTER COLUMN evidence_ids SET DEFAULT '[]'::jsonb;
          END IF;
        END $$
      `);

        // ─── SSFR Fixpacks ─────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS audit_fixpacks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
        type VARCHAR(30) NOT NULL DEFAULT 'insight' CHECK (type IN ('insight', 'entity_patch', 'schema_fix', 'content_block', 'meta_fix')),
        title TEXT NOT NULL,
        summary TEXT,
        priority VARCHAR(12) NOT NULL DEFAULT 'medium' CHECK (priority IN ('critical', 'high', 'medium', 'low')),
        assets JSONB NOT NULL DEFAULT '[]',
        auto_generatable BOOLEAN NOT NULL DEFAULT FALSE,
        verification_status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'failed', 'skipped')),
        based_on_rule_ids JSONB NOT NULL DEFAULT '[]',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_fixpacks_audit ON audit_fixpacks(audit_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_fixpacks_priority ON audit_fixpacks(audit_id, priority)`,
        );
        _q(
          `ALTER TABLE audit_fixpacks ADD COLUMN IF NOT EXISTS audit_run_id UUID`,
        );

        // ── Legacy SSFR width reconciliation ──
        // Some deployed databases still have varchar(20)-sized columns from older
        // bootstrap DDL. Current SSFR payloads can exceed that (for example,
        // rule_id like "signal_heading_hierarchy"), causing background writes to fail.
        _q(`
        DO $$
        DECLARE
          v_data_type text;
          v_char_max integer;
        BEGIN
          -- audit_rule_results.rule_id must accept full deterministic rule ids.
          SELECT data_type, character_maximum_length
          INTO v_data_type, v_char_max
          FROM information_schema.columns
          WHERE table_name = 'audit_rule_results'
            AND column_name = 'rule_id';

          IF v_data_type = 'character varying' AND COALESCE(v_char_max, 0) < 80 THEN
            ALTER TABLE audit_rule_results ALTER COLUMN rule_id TYPE TEXT;
          END IF;

          -- audit_evidence.source is now free-form source labels.
          SELECT data_type, character_maximum_length
          INTO v_data_type, v_char_max
          FROM information_schema.columns
          WHERE table_name = 'audit_evidence'
            AND column_name = 'source';

          IF v_data_type = 'character varying' AND COALESCE(v_char_max, 0) < 64 THEN
            ALTER TABLE audit_evidence ALTER COLUMN source TYPE TEXT;
          END IF;

          -- audit_fixpacks.type should be at least 30 chars to match current values.
          SELECT data_type, character_maximum_length
          INTO v_data_type, v_char_max
          FROM information_schema.columns
          WHERE table_name = 'audit_fixpacks'
            AND column_name = 'type';

          IF v_data_type = 'character varying' AND COALESCE(v_char_max, 0) < 30 THEN
            ALTER TABLE audit_fixpacks ALTER COLUMN type TYPE VARCHAR(30);
          END IF;
        END $$;
      `);

        // Seed personal organization/workspace for existing users (idempotent)
        _q(`
      INSERT INTO organizations (name, slug, owner_user_id, is_personal)
      SELECT
        COALESCE(NULLIF(u.name, ''), split_part(u.email, '@', 1) || '''s Organization') AS name,
        'personal-' || substr(replace(u.id::text, '-', ''), 1, 24) AS slug,
        u.id,
        TRUE
      FROM users u
      WHERE NOT EXISTS (
        SELECT 1 FROM organizations o WHERE o.owner_user_id = u.id AND o.is_personal = TRUE
      )
    `);

        _q(`
      INSERT INTO workspaces (organization_id, name, slug, created_by_user_id, is_default)
      SELECT o.id, 'Personal Workspace', 'default', o.owner_user_id, TRUE
      FROM organizations o
      WHERE o.is_personal = TRUE
        AND NOT EXISTS (
          SELECT 1 FROM workspaces w WHERE w.organization_id = o.id AND w.is_default = TRUE
        )
    `);

        _q(`
      INSERT INTO workspace_members (workspace_id, user_id, role)
      SELECT w.id, o.owner_user_id, 'owner'
      FROM organizations o
      JOIN workspaces w ON w.organization_id = o.id AND w.is_default = TRUE
      WHERE o.is_personal = TRUE
      ON CONFLICT (workspace_id, user_id) DO NOTHING
    `);

        // Backfill workspace_id on existing rows via user's default workspace
        _q(`
      UPDATE audits a
      SET workspace_id = wm.workspace_id
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id AND w.is_default = TRUE
      WHERE a.workspace_id IS NULL AND a.user_id = wm.user_id
    `);
        _q(`
      UPDATE competitor_tracking ct
      SET workspace_id = wm.workspace_id
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id AND w.is_default = TRUE
      WHERE ct.workspace_id IS NULL AND ct.user_id = wm.user_id
    `);
        _q(`
      UPDATE competitor_tracking
      SET next_monitor_at = NOW() + INTERVAL '24 hours'
      WHERE next_monitor_at IS NULL
    `);
        _q(
          `ALTER TABLE competitor_tracking ALTER COLUMN next_monitor_at SET DEFAULT (NOW() + INTERVAL '24 hours')`,
        );
        _q(`
      UPDATE citation_tests t
      SET workspace_id = wm.workspace_id
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id AND w.is_default = TRUE
      WHERE t.workspace_id IS NULL AND t.user_id = wm.user_id
    `);
        _q(`
      UPDATE scheduled_rescans sr
      SET workspace_id = wm.workspace_id
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id AND w.is_default = TRUE
      WHERE sr.workspace_id IS NULL AND sr.user_id = wm.user_id
    `);
        _q(`
      UPDATE api_keys ak
      SET workspace_id = wm.workspace_id
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id AND w.is_default = TRUE
      WHERE ak.workspace_id IS NULL AND ak.user_id = wm.user_id
    `);
        _q(`
      UPDATE webhooks wh
      SET workspace_id = wm.workspace_id
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id AND w.is_default = TRUE
      WHERE wh.workspace_id IS NULL AND wh.user_id = wm.user_id
    `);
        _q(`
      UPDATE user_branding ub
      SET workspace_id = wm.workspace_id
      FROM workspace_members wm
      JOIN workspaces w ON w.id = wm.workspace_id AND w.is_default = TRUE
      WHERE ub.workspace_id IS NULL AND ub.user_id = wm.user_id
    `);
        _q(`
      UPDATE public_report_links prl
      SET workspace_id = a.workspace_id
      FROM audits a
      WHERE prl.workspace_id IS NULL AND prl.audit_id = a.id
    `);

        _q(
          `CREATE INDEX IF NOT EXISTS idx_audits_workspace ON audits(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_competitor_tracking_workspace ON competitor_tracking(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_competitor_tracking_next_monitor ON competitor_tracking(next_monitor_at) WHERE monitoring_enabled = TRUE`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_tests_workspace ON citation_tests(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_scheduled_rescans_workspace ON scheduled_rescans(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_api_keys_workspace ON api_keys(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_webhooks_workspace ON webhooks(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_report_delivery_targets_workspace ON report_delivery_targets(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_public_report_links_workspace ON public_report_links(workspace_id)`,
        );

        // ─── Niche Competitive Ranking Table ─────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS citation_niche_rankings (
        id VARCHAR(64) PRIMARY KEY,
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        target_url TEXT NOT NULL,
        brand_name TEXT NOT NULL,
        niche TEXT NOT NULL,
        niche_keywords TEXT[] DEFAULT '{}',
        target_rank INTEGER,
        in_top_50 BOOLEAN NOT NULL DEFAULT FALSE,
        in_top_100 BOOLEAN NOT NULL DEFAULT FALSE,
        top_50 JSONB NOT NULL DEFAULT '[]',
        top_100 JSONB NOT NULL DEFAULT '[]',
        ranking_model_id TEXT NOT NULL,
        ranking_model_short TEXT NOT NULL,
        ranking_model_role TEXT NOT NULL DEFAULT 'primary',
        citation_models_used JSONB NOT NULL DEFAULT '[]',
        scheduled_job_id UUID,
        ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_niche_rankings_user ON citation_niche_rankings(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_niche_rankings_url ON citation_niche_rankings(target_url)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_niche_rankings_ran_at ON citation_niche_rankings(ran_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_niche_rankings_in_top50 ON citation_niche_rankings(in_top_50) WHERE in_top_50 = TRUE`,
        );

        // ─── GDPR fix: change citation_niche_rankings from SET NULL → CASCADE ──
        _q(`DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'citation_niche_rankings_user_id_fkey'
          AND table_name = 'citation_niche_rankings'
      ) THEN
        ALTER TABLE citation_niche_rankings DROP CONSTRAINT citation_niche_rankings_user_id_fkey;
        ALTER TABLE citation_niche_rankings
          ADD CONSTRAINT citation_niche_rankings_user_id_fkey
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
      END IF;
    END $$`);

        // ─── Scheduled Citation Ranking Jobs ─────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS citation_scheduled_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_url TEXT NOT NULL,
        niche TEXT,
        niche_keywords TEXT[] DEFAULT '{}',
        interval_hours INTEGER NOT NULL DEFAULT 24,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_run_at TIMESTAMPTZ,
        next_run_at TIMESTAMPTZ,
        last_ranking_id VARCHAR(64),
        run_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_sched_user ON citation_scheduled_jobs(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_sched_active ON citation_scheduled_jobs(is_active) WHERE is_active = TRUE`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_sched_next_run ON citation_scheduled_jobs(next_run_at ASC) WHERE is_active = TRUE`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_user_branding_workspace ON user_branding(workspace_id)`,
        );

        _q(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'scheduled_rescans_user_id_url_key' AND conrelid = 'scheduled_rescans'::regclass
        ) THEN
          ALTER TABLE scheduled_rescans DROP CONSTRAINT scheduled_rescans_user_id_url_key;
        END IF;
      END $$;
    `);
        _q(`DROP INDEX IF EXISTS idx_scheduled_rescans_user_workspace_url`);
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_scheduled_rescans_user_ws_url ON scheduled_rescans(user_id, COALESCE(workspace_id, '00000000-0000-0000-0000-000000000000'::uuid), url)`,
        );

        _q(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'users_tier_allowed' AND conrelid = 'users'::regclass
        ) THEN
          ALTER TABLE users DROP CONSTRAINT users_tier_allowed;
        END IF;

        UPDATE users SET tier = 'observer' WHERE tier IN ('free', 'Free');
        UPDATE users SET tier = 'alignment' WHERE tier IN ('core', 'Core', 'Jump Start');
        UPDATE users SET tier = 'signal' WHERE tier IN ('premium', 'Premium', 'pro', 'Pro', 'enterprise', 'Enterprise', 'Agency');
        UPDATE users SET tier = 'scorefix' WHERE tier IN ('scorefix', 'scorefix', 'Score Fix', 'blockbuster', 'Blockbuster');

        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'users_tier_canonical' AND conrelid = 'users'::regclass
        ) THEN
          ALTER TABLE users DROP CONSTRAINT users_tier_canonical;
        END IF;

        ALTER TABLE users ADD CONSTRAINT users_tier_canonical
          CHECK (tier IN ('observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'));
      END $$;
    `);

        _q(`
      CREATE TABLE IF NOT EXISTS query_packs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        queries JSONB NOT NULL,
        tags TEXT[] DEFAULT '{}',
        client_name VARCHAR(255),
        execution_count INTEGER DEFAULT 0,
        last_executed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_query_packs_user ON query_packs(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_query_packs_workspace ON query_packs(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_query_packs_created ON query_packs(created_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS query_pack_executions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        query_pack_id UUID NOT NULL REFERENCES query_packs(id) ON DELETE CASCADE,
        citation_test_id UUID NOT NULL REFERENCES citation_tests(id) ON DELETE CASCADE,
        mention_rate_snapshot DECIMAL(5, 2),
        top_3_count INTEGER,
        executed_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_pack_executions_pack ON query_pack_executions(query_pack_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_pack_executions_test ON query_pack_executions(citation_test_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS citation_evidences (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        citation_result_id UUID NOT NULL REFERENCES citation_results(id) ON DELETE CASCADE,
        query_pack_id UUID REFERENCES query_packs(id) ON DELETE SET NULL,
        evidence_key VARCHAR(255) NOT NULL,
        confidence_score DECIMAL(3, 2) DEFAULT 0.85,
        curated BOOLEAN DEFAULT FALSE,
        curation_note TEXT,
        rev_cite_suggestions JSONB,
        starred BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(citation_result_id, evidence_key)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_evidences_result ON citation_evidences(citation_result_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_evidences_pack ON citation_evidences(query_pack_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_evidences_curated ON citation_evidences(curated) WHERE curated = TRUE`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_evidences_starred ON citation_evidences(starred) WHERE starred = TRUE`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_citation_evidences_confidence ON citation_evidences(confidence_score DESC)`,
        );

        // ─── Auto Score Fix Jobs ──────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS auto_score_fix_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        target_url TEXT NOT NULL,
        vcs_provider VARCHAR(20) NOT NULL DEFAULT 'github',
        repo_owner TEXT NOT NULL,
        repo_name TEXT NOT NULL,
        repo_branch TEXT NOT NULL DEFAULT 'main',
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        credits_spent NUMERIC(12,2) NOT NULL DEFAULT 10,
        pr_number INTEGER,
        pr_url TEXT,
        pr_title TEXT,
        pr_body TEXT,
        fix_plan JSONB,
        evidence_snapshot JSONB,
        codegen_model_choice VARCHAR(48),
        error_message TEXT,
        implementation_duration_minutes INTEGER,
        checks_status VARCHAR(32) NOT NULL DEFAULT 'unknown',
        github_pr_merged_at TIMESTAMPTZ,
        rescan_status VARCHAR(24) NOT NULL DEFAULT 'not_scheduled',
        rescan_scheduled_for TIMESTAMPTZ,
        rescan_started_at TIMESTAMPTZ,
        rescan_completed_at TIMESTAMPTZ,
        rescan_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        score_before NUMERIC(6,2),
        score_after NUMERIC(6,2),
        score_delta NUMERIC(6,2),
        screenshot_mode VARCHAR(8) NOT NULL DEFAULT 'auto',
        screenshot_capture_status VARCHAR(24) NOT NULL DEFAULT 'not_requested',
        screenshot_capture_error TEXT,
        before_screenshot_url TEXT,
        before_screenshot_captured_at TIMESTAMPTZ,
        after_screenshot_url TEXT,
        after_screenshot_captured_at TIMESTAMPTZ,
        expires_at TIMESTAMPTZ NOT NULL,
        approved_at TIMESTAMPTZ,
        rejected_at TIMESTAMPTZ,
        refund_processed_at TIMESTAMPTZ,
        refund_credits NUMERIC(12,2),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_asf_jobs_user ON auto_score_fix_jobs(user_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_asf_jobs_status ON auto_score_fix_jobs(status)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_asf_jobs_expires ON auto_score_fix_jobs(expires_at) WHERE status IN ('pending_approval', 'pending')`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_asf_jobs_workspace ON auto_score_fix_jobs(workspace_id)`,
        );

        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS implementation_duration_minutes INTEGER`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS checks_status VARCHAR(32) NOT NULL DEFAULT 'unknown'`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS github_pr_merged_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS rescan_status VARCHAR(24) NOT NULL DEFAULT 'not_scheduled'`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_asf_jobs_rescan_status ON auto_score_fix_jobs(rescan_status)`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS rescan_scheduled_for TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS rescan_started_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS rescan_completed_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS rescan_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS score_before NUMERIC(6,2)`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS score_after NUMERIC(6,2)`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS score_delta NUMERIC(6,2)`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS deterministic_patches_count INTEGER DEFAULT 0`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(256) UNIQUE`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS auto_rolled_back BOOLEAN DEFAULT FALSE`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS screenshot_mode VARCHAR(8) NOT NULL DEFAULT 'auto'`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS screenshot_capture_status VARCHAR(24) NOT NULL DEFAULT 'not_requested'`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS screenshot_capture_error TEXT`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS before_screenshot_url TEXT`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS before_screenshot_captured_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS after_screenshot_url TEXT`,
        );
        _q(
          `ALTER TABLE auto_score_fix_jobs ADD COLUMN IF NOT EXISTS after_screenshot_captured_at TIMESTAMPTZ`,
        );

        // ─── VCS Tokens (encrypted at rest) ──────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS vcs_tokens (
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider VARCHAR(20) NOT NULL,
        encrypted_token TEXT NOT NULL,
        token_hint VARCHAR(12) NOT NULL,
        scopes TEXT[],
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY(user_id, provider)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_vcs_tokens_user ON vcs_tokens(user_id)`,
        );

        // ─── Visibility Snapshots (self-hosted tracker) ───────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS visibility_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        prompt TEXT NOT NULL,
        engine VARCHAR(64) NOT NULL,
        brand_found BOOLEAN NOT NULL DEFAULT FALSE,
        position INT,
        cited_urls TEXT[],
        competitors TEXT[],
        sentiment VARCHAR(32),
        raw_text TEXT,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_vs_engine_time ON visibility_snapshots(engine, captured_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_vs_brand_time ON visibility_snapshots(brand_found, captured_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_vs_captured ON visibility_snapshots(captured_at DESC)`,
        );

        // ─── Fixpack completion tracking ─────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS fixpack_status (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
        fixpack_id VARCHAR(128) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        owner VARCHAR(255),
        started_at TIMESTAMPTZ,
        validated_at TIMESTAMPTZ,
        re_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, audit_id, fixpack_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpack_status_user ON fixpack_status(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpack_status_audit ON fixpack_status(audit_id)`,
        );
        _q(
          `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ`,
        );
        _q(
          `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS blocker_reason TEXT`,
        );
        _q(
          `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS lifecycle_state VARCHAR(32) NOT NULL DEFAULT 'opened'`,
        );
        _q(
          `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS verification_status VARCHAR(24) NOT NULL DEFAULT 'not_requested'`,
        );
        _q(
          `ALTER TABLE fixpack_status ADD COLUMN IF NOT EXISTS verification_notes TEXT`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpack_status_lifecycle_state ON fixpack_status(lifecycle_state)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpack_status_status ON fixpack_status(status)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpack_status_verification_status ON fixpack_status(verification_status)`,
        );

        // ─── Deterministic audit pipeline tables ──────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS audit_evidence (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_run_id UUID NOT NULL,
        url TEXT,
        category VARCHAR(60) NOT NULL,
        key VARCHAR(80) NOT NULL,
        label VARCHAR(200) NOT NULL,
        value_json JSONB,
        source VARCHAR(120),
        selector VARCHAR(255),
        attribute VARCHAR(120),
        status VARCHAR(20) NOT NULL DEFAULT 'present',
        confidence NUMERIC(3,2) DEFAULT 1.0,
        notes_json JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_evidence' AND column_name = 'audit_run_id') THEN EXECUTE $q$CREATE INDEX IF NOT EXISTS idx_audit_evidence_run ON audit_evidence(audit_run_id)$q$; END IF; END $$`,
        );
        _q(
          `DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_evidence' AND column_name = 'url') THEN EXECUTE $q$CREATE INDEX IF NOT EXISTS idx_audit_evidence_url ON audit_evidence(url)$q$; END IF; END $$`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_evidence_created ON audit_evidence(created_at DESC)`,
        );

        // NOTE: audit_rule_results is already created at line ~1315 with the
        // correct schema (audit_id FK, is_hard_blocker, evidence_ids, etc.).
        // Legacy duplicate definition removed to prevent schema confusion.
        // The ALTER TABLE reconciliation at line ~1030 adds any missing columns.
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_rule_results_audit_id ON audit_rule_results(audit_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_rule_results_created ON audit_rule_results(created_at DESC)`,
        );

        // NOTE: audit_score_snapshots is already created at line ~739 with the
        // correct schema (audit_id PK, prior_run_id, normalized_url, etc.).
        // Legacy duplicate definition removed to prevent schema confusion.
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_score_snap_user ON audit_score_snapshots(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_score_snap_url ON audit_score_snapshots(url)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audit_score_snap_created ON audit_score_snapshots(created_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS fixpacks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_run_id UUID NOT NULL,
        user_id UUID NOT NULL,
        title VARCHAR(200) NOT NULL,
        summary TEXT,
        priority INTEGER DEFAULT 0,
        type VARCHAR(60) NOT NULL,
        framework_targets JSONB DEFAULT '[]'::jsonb,
        auto_generatable BOOLEAN DEFAULT TRUE,
        estimated_lift_min NUMERIC(5,2) DEFAULT 0,
        estimated_lift_max NUMERIC(5,2) DEFAULT 0,
        evidence_ids_json JSONB DEFAULT '[]'::jsonb,
        rule_ids_json JSONB DEFAULT '[]'::jsonb,
        verification_checks JSONB DEFAULT '[]'::jsonb,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpacks_run ON fixpacks(audit_run_id)`,
        );
        _q(`CREATE INDEX IF NOT EXISTS idx_fixpacks_user ON fixpacks(user_id)`);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpacks_created ON fixpacks(created_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS fixpack_assets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        fixpack_id UUID NOT NULL REFERENCES fixpacks(id) ON DELETE CASCADE,
        asset_type VARCHAR(60) NOT NULL,
        label VARCHAR(200),
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fixpack_assets_fp ON fixpack_assets(fixpack_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS verification_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        prior_audit_run_id UUID,
        new_audit_run_id UUID,
        fixpack_ids JSONB DEFAULT '[]'::jsonb,
        checks_json JSONB DEFAULT '[]'::jsonb,
        verified_lift NUMERIC(5,2),
        blockers_cleared INTEGER DEFAULT 0,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_verification_runs_user ON verification_runs(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_verification_runs_created ON verification_runs(created_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS brag_trail (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_run_id UUID NOT NULL,
        recommendation_id VARCHAR(80),
        build_source VARCHAR(60) NOT NULL DEFAULT 'rule_engine_v1',
        reference_ids JSONB DEFAULT '[]'::jsonb,
        audit_linkage VARCHAR(80),
        ground_output JSONB,
        confidence NUMERIC(3,2) DEFAULT 1.0,
        advisory_only BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brag_trail_run ON brag_trail(audit_run_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brag_trail_created ON brag_trail(created_at DESC)`,
        );

        // ── ScoreFix Learning Ledger, append-only truth for fix patterns ──
        _q(`
      CREATE TABLE IF NOT EXISTS fix_learning_ledger (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID,
        user_id UUID NOT NULL,
        workspace_id UUID,
        job_id UUID NOT NULL,
        audit_id_before UUID,
        audit_id_after UUID,
        url VARCHAR(2048) NOT NULL,
        route_key VARCHAR(120),
        viewport_bucket VARCHAR(32),
        issue_signature VARCHAR(256) NOT NULL,
        patch_hash VARCHAR(64),
        patch_type VARCHAR(60),
        evidence_ids JSONB DEFAULT '[]'::jsonb,
        lifecycle_event VARCHAR(32) NOT NULL,
        score_before NUMERIC(6,2),
        score_after NUMERIC(6,2),
        score_delta NUMERIC(6,2),
        citation_before INTEGER DEFAULT 0,
        citation_after INTEGER DEFAULT 0,
        citation_delta INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fll_issue_sig ON fix_learning_ledger(issue_signature, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fll_user_job ON fix_learning_ledger(user_id, job_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fll_route ON fix_learning_ledger(route_key, viewport_bucket, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fll_event ON fix_learning_ledger(lifecycle_event, created_at DESC)`,
        );

        // ── ScoreFix Pattern Registry, derived aggregates for pre-gen lookup ──
        _q(`
      CREATE TABLE IF NOT EXISTS fix_pattern_registry (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        issue_signature VARCHAR(256) NOT NULL,
        route_key VARCHAR(120),
        viewport_bucket VARCHAR(32),
        platform VARCHAR(32),
        tier VARCHAR(32),
        attempts INTEGER DEFAULT 0,
        successes INTEGER DEFAULT 0,
        regressions INTEGER DEFAULT 0,
        total_score_delta NUMERIC(10,2) DEFAULT 0,
        total_citation_delta INTEGER DEFAULT 0,
        median_score_delta NUMERIC(6,2),
        median_citation_delta INTEGER,
        success_rate NUMERIC(5,4),
        regression_rate NUMERIC(5,4),
        best_patch_hash VARCHAR(64),
        best_patch_type VARCHAR(60),
        best_confidence NUMERIC(5,4) DEFAULT 0,
        last_seen_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(issue_signature, route_key, viewport_bucket, platform, tier)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fpr_sig ON fix_pattern_registry(issue_signature)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fpr_success ON fix_pattern_registry(success_rate DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fpr_updated ON fix_pattern_registry(updated_at DESC)`,
        );

        // ── ScoreFix Job Lock, idempotency guard for concurrent multi-tenant execution ──
        _q(`
      CREATE TABLE IF NOT EXISTS fix_job_locks (
        job_id UUID PRIMARY KEY,
        user_id UUID NOT NULL,
        workspace_id UUID,
        locked_at TIMESTAMPTZ DEFAULT NOW(),
        lock_expires_at TIMESTAMPTZ NOT NULL,
        lock_token VARCHAR(128) NOT NULL UNIQUE,
        execution_instance VARCHAR(256),
        UNIQUE(job_id, lock_token)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fjl_user ON fix_job_locks(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fjl_expires ON fix_job_locks(lock_expires_at)`,
        );

        // ── Cite Ledger, cryptographic hash chain for BRAG validation trail ──
        _q(`
      CREATE TABLE IF NOT EXISTS cite_ledger (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_run_id UUID NOT NULL,
        sequence INTEGER NOT NULL,
        brag_id VARCHAR(80) NOT NULL,
        content_hash VARCHAR(128) NOT NULL,
        previous_hash VARCHAR(128) NOT NULL,
        chain_hash VARCHAR(128) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_ledger_run ON cite_ledger(audit_run_id)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_cite_ledger_run_seq ON cite_ledger(audit_run_id, sequence)`,
        );
        _q(`ALTER TABLE cite_ledger ADD COLUMN IF NOT EXISTS entity_id TEXT`);
        _q(`ALTER TABLE cite_ledger ADD COLUMN IF NOT EXISTS evidence_id VARCHAR(20)`);

        _q(`
      CREATE TABLE IF NOT EXISTS trial_email_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        email_type VARCHAR(40) NOT NULL,
        sent_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id, email_type)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_trial_email_log_user ON trial_email_log(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS rate_limit_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID,
        ip VARCHAR(100),
        endpoint VARCHAR(255),
        tier VARCHAR(30),
        blocked BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_rate_limit_events_created ON rate_limit_events(created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_rate_limit_events_user ON rate_limit_events(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS quota_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        metric VARCHAR(50) NOT NULL,
        action VARCHAR(20) NOT NULL,
        plan VARCHAR(30),
        used INTEGER NOT NULL,
        limit_val INTEGER NOT NULL,
        pct NUMERIC(5,2),
        endpoint VARCHAR(255),
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_quota_events_user_created ON quota_events(user_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_quota_events_action ON quota_events(action, created_at DESC)`);

        // ─── Citation Intelligence Tables ─────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS citation_mention_trends (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        test_id UUID REFERENCES citation_tests(id) ON DELETE SET NULL,
        mention_rate NUMERIC(5,2) NOT NULL,
        total_queries INTEGER NOT NULL,
        mentioned_count INTEGER NOT NULL,
        platform_breakdown JSONB NOT NULL DEFAULT '{}',
        sampled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_trends_user_url ON citation_mention_trends(user_id, url, sampled_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_trends_sampled ON citation_mention_trends(sampled_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS citation_competitor_share (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        competitor_name TEXT NOT NULL,
        mention_count INTEGER NOT NULL DEFAULT 0,
        total_queries INTEGER NOT NULL DEFAULT 0,
        platforms_present TEXT[] DEFAULT '{}',
        window_start TIMESTAMPTZ NOT NULL,
        window_end TIMESTAMPTZ NOT NULL,
        computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_share_user_url ON citation_competitor_share(user_id, url, computed_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS citation_drop_alerts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        previous_mention_rate NUMERIC(5,2) NOT NULL,
        current_mention_rate NUMERIC(5,2) NOT NULL,
        drop_magnitude NUMERIC(5,2) NOT NULL,
        alert_type VARCHAR(30) NOT NULL DEFAULT 'mention_drop',
        dismissed BOOLEAN NOT NULL DEFAULT FALSE,
        dismissed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_alerts_user ON citation_drop_alerts(user_id, dismissed, created_at DESC)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS citation_cooccurrences (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        brand_name TEXT NOT NULL,
        query_used TEXT NOT NULL,
        source_url TEXT NOT NULL,
        source_title TEXT,
        mention_context TEXT,
        has_link BOOLEAN NOT NULL DEFAULT FALSE,
        found_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_cooccur_user_url ON citation_cooccurrences(user_id, url, found_at DESC)`,
        );

        _q(
          `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS mention_quality_score SMALLINT`,
        );
        // Verification status columns — stamped by citationVerificationWorker after pipeline completes
        _q(`ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ`);
        _q(`ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS verification_status VARCHAR(20)`);
        _q(`ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS verification_score NUMERIC(4,3)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_citation_results_verified ON citation_results(verified_at) WHERE verified_at IS NOT NULL`);

        // ─── Citation Verification Pipeline ────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS citation_verification_results (
        id UUID PRIMARY KEY,
        claim TEXT NOT NULL,
        cited_url TEXT NOT NULL,
        ledger_id UUID,
        audit_id UUID,
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        trace_id TEXT,
        exists_ok BOOLEAN NOT NULL DEFAULT FALSE,
        http_status SMALLINT,
        page_content_length INTEGER,
        relevance_score NUMERIC(6,3),
        relevance_method VARCHAR(20),
        best_matching_chunk TEXT,
        support_level VARCHAR(20),
        judge_explanation TEXT,
        key_evidence TEXT,
        support_confidence NUMERIC(4,3),
        faithfulness_score NUMERIC(4,3),
        faithfulness_issues JSONB,
        problem_type VARCHAR(30) NOT NULL DEFAULT 'none',
        overall_verdict VARCHAR(20) NOT NULL DEFAULT 'unverified',
        model_used VARCHAR(100),
        provider_used VARCHAR(50),
        levels_run JSONB NOT NULL DEFAULT '[]',
        error TEXT,
        verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_verify_user_time ON citation_verification_results(user_id, verified_at DESC) WHERE user_id IS NOT NULL`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_verify_url ON citation_verification_results(cited_url, verified_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_verify_verdict ON citation_verification_results(overall_verdict, verified_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_verify_ledger ON citation_verification_results(ledger_id) WHERE ledger_id IS NOT NULL`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_cite_verify_audit ON citation_verification_results(audit_id) WHERE audit_id IS NOT NULL`,
        );

        // ─── SOC1 Compliance Tables ─────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS security_audit_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
        actor_email VARCHAR(255),
        action VARCHAR(100) NOT NULL,
        category VARCHAR(50) NOT NULL,
        target_type VARCHAR(50),
        target_id TEXT,
        details JSONB DEFAULT '{}',
        ip VARCHAR(100),
        user_agent TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_sec_audit_log_created ON security_audit_log(created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_sec_audit_log_actor ON security_audit_log(actor_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_sec_audit_log_action ON security_audit_log(action, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_sec_audit_log_category ON security_audit_log(category, created_at DESC)`,
        );

        // ─── Brand Mention Tracker ───────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS brand_mentions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        brand TEXT NOT NULL,
        domain TEXT NOT NULL DEFAULT '',
        source VARCHAR(50) NOT NULL,
        url TEXT NOT NULL,
        title TEXT,
        snippet TEXT,
        sentiment VARCHAR(10) DEFAULT 'neutral',
        detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, source, url)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brand_mentions_user_brand ON brand_mentions(user_id, LOWER(brand), detected_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brand_mentions_source ON brand_mentions(user_id, source)`,
        );

        // ─── Mention sentiment + KPI ─────────────────────────────────────────────
        _q(
          `ALTER TABLE brand_mentions ADD COLUMN IF NOT EXISTS sentiment VARCHAR(10) DEFAULT 'neutral'`,
        );
        _q(
          `ALTER TABLE brand_mentions ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brand_mentions_workspace_brand ON brand_mentions(workspace_id, LOWER(brand), detected_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brand_mentions_workspace_source ON brand_mentions(workspace_id, source)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS mention_kpi_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        brand TEXT NOT NULL,
        snapshot_date DATE NOT NULL DEFAULT CURRENT_DATE,
        volume INTEGER NOT NULL DEFAULT 0,
        positive_count INTEGER NOT NULL DEFAULT 0,
        negative_count INTEGER NOT NULL DEFAULT 0,
        neutral_count INTEGER NOT NULL DEFAULT 0,
        net_sentiment_score FLOAT NOT NULL DEFAULT 0,
        brand_health_score FLOAT NOT NULL DEFAULT 0,
        source_count INTEGER NOT NULL DEFAULT 0,
        top_sources JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, brand, snapshot_date)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_mention_kpi_user_brand ON mention_kpi_snapshots(user_id, LOWER(brand), snapshot_date DESC)`,
        );

        // ─── NER run entities ────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS ner_run_entities (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id UUID NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
        entity_text TEXT NOT NULL,
        entity_type VARCHAR(20) NOT NULL,
        total_count INTEGER NOT NULL DEFAULT 1,
        is_target_brand BOOLEAN NOT NULL DEFAULT FALSE,
        result_count INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(run_id, entity_text)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_ner_run_entities_run ON ner_run_entities(run_id)`,
        );

        // ─── SERP snapshots (structured SERP data per user/domain) ──────────────
        _q(`
      CREATE TABLE IF NOT EXISTS serp_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        domain TEXT NOT NULL,
        query TEXT NOT NULL,
        snapshot_date DATE NOT NULL DEFAULT CURRENT_DATE,
        organic_position INTEGER,
        featured_snippet BOOLEAN NOT NULL DEFAULT FALSE,
        knowledge_panel BOOLEAN NOT NULL DEFAULT FALSE,
        knowledge_panel_description TEXT,
        paa_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
        rich_results BOOLEAN NOT NULL DEFAULT FALSE,
        sitelinks BOOLEAN NOT NULL DEFAULT FALSE,
        scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, domain, snapshot_date)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_serp_snapshots_user_domain ON serp_snapshots(user_id, LOWER(domain), snapshot_date DESC)`,
        );

        _q(
          `ALTER TABLE audits ADD COLUMN IF NOT EXISTS content_hash VARCHAR(64)`,
        );

        // ─── MCP audit queue columns ────────────────────────────────────────────
        _q(
          `ALTER TABLE audits ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'complete'`,
        );
        _q(`ALTER TABLE audits ADD COLUMN IF NOT EXISTS goal TEXT`);
        _q(`ALTER TABLE audits ADD COLUMN IF NOT EXISTS platform_focus JSONB`);
        _q(`ALTER TABLE audits ADD COLUMN IF NOT EXISTS google_ai_optimization_checklist JSONB`);
        _q(
          `ALTER TABLE audits ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`,
        );
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_gin ON audits USING GIN (google_ai_optimization_checklist)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_status ON audits ((google_ai_optimization_checklist->>'checklist_status'))`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_google_ai_checklist_score ON audits (((google_ai_optimization_checklist->>'checklist_score')::numeric))`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_user_created_desc ON audits(user_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_audits_workspace_created_desc ON audits(workspace_id, created_at DESC)`);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_audits_status ON audits(status) WHERE status IN ('queued', 'scanning', 'analyzing')`,
        );

        // ─── Niche Discovery Jobs ───────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS niche_discovery_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL,
        query TEXT NOT NULL,
        location TEXT NOT NULL DEFAULT '',
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        discovered_urls JSONB DEFAULT '[]'::jsonb,
        scheduled_count INTEGER DEFAULT 0,
        audited_count INTEGER DEFAULT 0,
        error TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_niche_discovery_user ON niche_discovery_jobs(user_id)`,
        );

        // ─── OAuth 2.0 Tables ────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS oauth_clients (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        client_id VARCHAR(64) NOT NULL UNIQUE,
        client_secret_hash VARCHAR(128) NOT NULL,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        redirect_uris JSONB NOT NULL DEFAULT '[]',
        scopes JSONB NOT NULL DEFAULT '[]',
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_oauth_clients_user ON oauth_clients(user_id)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_clients_client_id ON oauth_clients(client_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code_hash VARCHAR(128) NOT NULL,
        client_id VARCHAR(64) NOT NULL,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        redirect_uri TEXT NOT NULL,
        scopes JSONB NOT NULL DEFAULT '[]',
        redeemed BOOLEAN NOT NULL DEFAULT FALSE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_oauth_codes_hash ON oauth_authorization_codes(code_hash)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS oauth_tokens (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        token_hash VARCHAR(128) NOT NULL,
        client_id VARCHAR(64) NOT NULL,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scopes JSONB NOT NULL DEFAULT '[]',
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_oauth_tokens_hash ON oauth_tokens(token_hash)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user ON oauth_tokens(user_id)`,
        );

        // ─── Support tickets ──────────────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        ticket_number VARCHAR(16) NOT NULL UNIQUE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        subject VARCHAR(200) NOT NULL,
        category VARCHAR(32) NOT NULL DEFAULT 'general',
        priority VARCHAR(16) NOT NULL DEFAULT 'normal',
        status VARCHAR(32) NOT NULL DEFAULT 'open',
        description TEXT NOT NULL,
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMPTZ
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_support_tickets_number ON support_tickets(ticket_number)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        sender_type VARCHAR(16) NOT NULL DEFAULT 'user',
        sender_id UUID,
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON support_ticket_messages(ticket_id)`,
        );

        // ── Agent task queue ──
        _q(`
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        task_type VARCHAR(40) NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}',
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        result JSONB,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_agent_tasks_user ON agent_tasks(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_agent_tasks_status ON agent_tasks(status) WHERE status = 'pending'`,
        );

        // ── GitHub App installations ──
        _q(`
      CREATE TABLE IF NOT EXISTS github_app_installations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
        installation_id INTEGER NOT NULL UNIQUE,
        account_login VARCHAR(255) NOT NULL,
        account_type VARCHAR(20) NOT NULL DEFAULT 'User',
        permissions JSONB NOT NULL DEFAULT '{}',
        repo_selection VARCHAR(20) NOT NULL DEFAULT 'all',
        suspended_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_github_app_inst_user ON github_app_installations(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_github_app_inst_workspace ON github_app_installations(workspace_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_github_app_inst_id ON github_app_installations(installation_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS workspace_activity_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        type VARCHAR(80) NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_workspace_activity_ws ON workspace_activity_log(workspace_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_workspace_activity_user ON workspace_activity_log(user_id, created_at DESC)`,
        );

        // ── Audit score timeline (Level 4 – Visibility Timeline) ─────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS audit_score_timeline (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        workspace_id UUID,
        url TEXT NOT NULL,
        score NUMERIC(5,2) NOT NULL,
        score_delta NUMERIC(6,2),
        event_type VARCHAR(50) NOT NULL DEFAULT 'manual_audit',
        event_label TEXT,
        audit_id UUID,
        fix_id UUID,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_ast_user_url ON audit_score_timeline(user_id, url)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_ast_captured_at ON audit_score_timeline(captured_at DESC)`,
        );

        // ── Alert subscriptions (Level 4 – Alert Service) ────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS alert_subscriptions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        channel VARCHAR(20) NOT NULL,
        channel_config JSONB NOT NULL DEFAULT '{}',
        alert_types TEXT[] NOT NULL DEFAULT '{}',
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, channel)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_alert_sub_user ON alert_subscriptions(user_id)`,
        );

        // ── In-app alert notifications (Level 4 – Alert Service) ─────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS alert_notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        alert_type VARCHAR(50) NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}',
        read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_alert_notif_user ON alert_notifications(user_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_alert_notif_unread ON alert_notifications(user_id) WHERE read_at IS NULL`,
        );

        // ── Fix outcomes / ROI tracking (Level 4 – Fix Learning) ─────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS fix_outcomes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        fix_type VARCHAR(50) NOT NULL,
        fix_subtype VARCHAR(100),
        expected_delta NUMERIC(6,2) NOT NULL,
        actual_delta NUMERIC(6,2) NOT NULL,
        roi_ratio NUMERIC(8,4) NOT NULL DEFAULT 0,
        url TEXT NOT NULL,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fix_outcomes_user ON fix_outcomes(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_fix_outcomes_type ON fix_outcomes(fix_type)`,
        );

        // ── Level 5: VaaS - Industry benchmarks ───────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS industry_benchmarks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        category VARCHAR(100) NOT NULL,
        subcategory VARCHAR(100),
        avg_score NUMERIC(5,2) NOT NULL,
        p25 NUMERIC(5,2) NOT NULL DEFAULT 0,
        p50 NUMERIC(5,2) NOT NULL DEFAULT 0,
        p75 NUMERIC(5,2) NOT NULL DEFAULT 0,
        p90 NUMERIC(5,2) NOT NULL DEFAULT 0,
        sample_count INTEGER NOT NULL DEFAULT 0,
        computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_industry_benchmarks_category ON industry_benchmarks(category)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_industry_benchmarks_computed ON industry_benchmarks(computed_at DESC)`,
        );

        // ── Level 5: VaaS - Embeddable widget tokens ──────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS widget_embed_tokens (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        token VARCHAR(64) NOT NULL UNIQUE,
        label VARCHAR(120),
        url TEXT NOT NULL,
        config JSONB NOT NULL DEFAULT '{}',
        views INTEGER NOT NULL DEFAULT 0,
        last_viewed_at TIMESTAMPTZ,
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_widget_tokens_user ON widget_embed_tokens(user_id)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_widget_tokens_token ON widget_embed_tokens(token)`,
        );

        // ── Level 5: VaaS - Bulk fix jobs ─────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS bulk_fix_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        fix_type VARCHAR(50) NOT NULL DEFAULT 'schema',
        project_ids TEXT[] NOT NULL DEFAULT '{}',
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        progress JSONB NOT NULL DEFAULT '{"total":0,"completed":0,"failed":0,"results":[]}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_bulk_fix_jobs_user ON bulk_fix_jobs(user_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_bulk_fix_jobs_status ON bulk_fix_jobs(status, created_at DESC)`,
        );

        // ── AI Answer Simulation Engine (temporal drift / AVP tracking) ─────────
        _q(`
      CREATE TABLE IF NOT EXISTS simulation_runs (
        id              UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id         UUID             NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id    UUID             REFERENCES workspaces(id) ON DELETE SET NULL,
        url             TEXT             NOT NULL,
        primary_entity  TEXT             NOT NULL,
        scan_id         UUID,
        run_at          TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
        minute_bucket   BIGINT,
        aggregate_avp   DOUBLE PRECISION NOT NULL DEFAULT 0,
        average_overlap DOUBLE PRECISION NOT NULL DEFAULT 0,
        avp_delta       DOUBLE PRECISION,
        models_used     TEXT[]           NOT NULL DEFAULT '{}',
        query_count     INTEGER          NOT NULL DEFAULT 0,
        created_at      TIMESTAMPTZ      NOT NULL DEFAULT NOW()
      )
    `);
        _q(`ALTER TABLE simulation_runs ADD COLUMN IF NOT EXISTS minute_bucket BIGINT`);
        _q(`
        UPDATE simulation_runs
        SET minute_bucket = FLOOR(EXTRACT(EPOCH FROM run_at) / 60)::BIGINT
        WHERE minute_bucket IS NULL
      `);
        _q(`
        WITH ranked AS (
          SELECT
            id,
            ROW_NUMBER() OVER (
              PARTITION BY user_id, LOWER(url), minute_bucket
              ORDER BY run_at DESC, created_at DESC, id DESC
            ) AS rn
          FROM simulation_runs
          WHERE minute_bucket IS NOT NULL
        )
        DELETE FROM simulation_runs s
        USING ranked r
        WHERE s.id = r.id
          AND r.rn > 1
      `);
        _q(`DROP INDEX IF EXISTS simulation_runs_user_url_minute`);
        _q(`DROP INDEX IF EXISTS simulation_runs_user_url_time`);
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS simulation_runs_user_url_minute_bucket ON simulation_runs (user_id, LOWER(url), minute_bucket) WHERE minute_bucket IS NOT NULL`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS simulation_runs_user_url_idx ON simulation_runs (user_id, LOWER(url), run_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS simulation_runs_workspace_idx ON simulation_runs (workspace_id, run_at DESC) WHERE workspace_id IS NOT NULL`,
        );

        // ── V1 Infrastructure Tables (projects, issues, evidence, fixes, PRs) ──
        _q(`
      CREATE TABLE IF NOT EXISTS v1_projects (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        org_id UUID NOT NULL,
        domain TEXT NOT NULL,
        repo_owner TEXT,
        repo_name TEXT,
        repo_installation_id TEXT,
        auto_scan_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_projects_org ON v1_projects(org_id)`,
        );
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_v1_projects_org_domain ON v1_projects(org_id, domain)`,
        );
        _q(
          `ALTER TABLE v1_projects ADD COLUMN IF NOT EXISTS auto_scan_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS v1_audits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id UUID REFERENCES v1_projects(id) ON DELETE CASCADE,
        score INT,
        delta INT DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'queued',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_audits_project ON v1_audits(project_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_audits_status ON v1_audits(status)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS v1_audit_categories (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID NOT NULL REFERENCES v1_audits(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        score INT NOT NULL DEFAULT 0
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_audit_categories_audit ON v1_audit_categories(audit_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS v1_issues (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id UUID NOT NULL REFERENCES v1_audits(id) ON DELETE CASCADE,
        severity VARCHAR(20) NOT NULL DEFAULT 'medium',
        title TEXT NOT NULL,
        impact_score INT DEFAULT 0,
        effort VARCHAR(20) DEFAULT 'medium',
        auto_fixable BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_issues_audit ON v1_issues(audit_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_issues_severity ON v1_issues(severity)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS v1_evidence (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        issue_id UUID NOT NULL REFERENCES v1_issues(id) ON DELETE CASCADE,
        url TEXT,
        message TEXT,
        raw JSONB DEFAULT '{}'
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_evidence_issue ON v1_evidence(issue_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS v1_fixes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        issue_id UUID NOT NULL REFERENCES v1_issues(id) ON DELETE CASCADE,
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        expected_delta INT DEFAULT 0,
        actual_delta INT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_v1_fixes_issue ON v1_fixes(issue_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_v1_fixes_status ON v1_fixes(status)`);

        _q(`
      CREATE TABLE IF NOT EXISTS v1_pull_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id UUID REFERENCES v1_projects(id) ON DELETE CASCADE,
        fix_id UUID REFERENCES v1_fixes(id) ON DELETE SET NULL,
        pr_url TEXT,
        pr_number INT,
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_prs_project ON v1_pull_requests(project_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_v1_prs_status ON v1_pull_requests(status)`,
        );

        // ── Partnership agreements (dual-party signing + tamper-lock) ──────────
        _q(`
      CREATE TABLE IF NOT EXISTS partnership_agreements (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slug VARCHAR(120) UNIQUE NOT NULL,
        title VARCHAR(300) NOT NULL,
        terms_html TEXT NOT NULL,
        terms_hash VARCHAR(128) NOT NULL,
        party_a_name VARCHAR(200) NOT NULL,
        party_a_email VARCHAR(320) NOT NULL,
        party_a_phone VARCHAR(40),
        party_a_org VARCHAR(200),
        party_b_name VARCHAR(200) NOT NULL,
        party_b_email VARCHAR(320) NOT NULL,
        party_b_phone VARCHAR(40),
        party_b_org VARCHAR(200),
        status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partially_signed','fully_signed','expired','revoked')),
        valid_until TIMESTAMPTZ,
        signing_deadline TIMESTAMPTZ NOT NULL,
        party_a_signed_at TIMESTAMPTZ,
        party_a_signature VARCHAR(200),
        party_a_ip INET,
        party_a_ua TEXT,
        party_b_signed_at TIMESTAMPTZ,
        party_b_signature VARCHAR(200),
        party_b_ip INET,
        party_b_ua TEXT,
        locked_at TIMESTAMPTZ,
        locked_hash VARCHAR(128),
        pdf_url TEXT,
        access_token VARCHAR(64),
        otp_code_hash VARCHAR(128),
        otp_party VARCHAR(1),
        otp_expires_at TIMESTAMPTZ,
        otp_attempts INT DEFAULT 0,
        reminders_sent JSONB DEFAULT '[]',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_agreements_slug ON partnership_agreements(slug)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_agreements_status ON partnership_agreements(status)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS agreement_referral_links (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        agreement_slug VARCHAR(120) NOT NULL,
        code VARCHAR(20) UNIQUE NOT NULL,
        created_by VARCHAR(200),
        expires_at TIMESTAMPTZ,
        clicks INT DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_links_code ON agreement_referral_links(code)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_links_slug ON agreement_referral_links(agreement_slug)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS agreement_referral_visits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        link_code VARCHAR(20) NOT NULL,
        visitor_hash VARCHAR(64),
        referrer TEXT,
        visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_referral_visits_code ON agreement_referral_visits(link_code)`,
        );

        /* ── Score-improvement benchmarks (public proof) ───────────── */
        _q(`
      CREATE TABLE IF NOT EXISTS score_improvements (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        url_hash VARCHAR(64) NOT NULL,
        first_audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
        latest_audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
        score_before INTEGER NOT NULL,
        score_after INTEGER NOT NULL,
        delta INTEGER NOT NULL,
        audit_count INTEGER NOT NULL DEFAULT 2,
        domain_category VARCHAR(100),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_score_improvements_user_url ON score_improvements(user_id, url_hash)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_score_improvements_delta ON score_improvements(delta DESC)`,
        );

        // ── Entity fingerprint system (per-user entity disambiguation) ────────
        _q(`
      CREATE TABLE IF NOT EXISTS entity_fingerprints (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        brand_name VARCHAR(200) NOT NULL,
        canonical_domain VARCHAR(255) NOT NULL,
        founder_name VARCHAR(200) NOT NULL DEFAULT '',
        social_handles JSONB NOT NULL DEFAULT '{}',
        wikidata_id VARCHAR(40) NOT NULL DEFAULT '',
        google_kg_id VARCHAR(60) NOT NULL DEFAULT '',
        schema_org_id TEXT NOT NULL DEFAULT '',
        product_category VARCHAR(120) NOT NULL DEFAULT '',
        description_keywords TEXT[] NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_entity_fingerprints_user ON entity_fingerprints(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS entity_blocklists (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        pattern TEXT NOT NULL,
        type VARCHAR(20) NOT NULL DEFAULT 'name',
        reason TEXT NOT NULL DEFAULT '',
        auto_detected BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_entity_blocklists_user ON entity_blocklists(user_id)`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS entity_audit_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        triggered_by VARCHAR(60) NOT NULL DEFAULT 'manual',
        queries_run INTEGER NOT NULL DEFAULT 0,
        citations_found INTEGER NOT NULL DEFAULT 0,
        false_positives_blocked INTEGER NOT NULL DEFAULT 0,
        anchor_score INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_entity_audit_runs_user ON entity_audit_runs(user_id)`,
        );

        // Extend existing tables for entity-safe tracking
        // NOTE: DEFAULT NULL (not FALSE) so revalidation service can find un-processed rows via IS NULL.
        _q(
          `ALTER TABLE citation_results ADD COLUMN IF NOT EXISTS is_false_positive BOOLEAN`,
        );
        // Add brand_name to citation_tests (used by revalidation + false-positive gates)
        _q(
          `ALTER TABLE citation_tests ADD COLUMN IF NOT EXISTS brand_name TEXT`,
        );
        // Post-launch fix: remove erroneous DEFAULT FALSE from is_false_positive so
        // the revalidation service can detect un-processed rows via IS NULL.
        // Also reset rows that were silently defaulted to FALSE (never explicitly evaluated).
        _q(
          `ALTER TABLE citation_results ALTER COLUMN is_false_positive DROP DEFAULT`,
        );
        _q(
          `UPDATE citation_results SET is_false_positive = NULL WHERE is_false_positive = FALSE AND excerpt IS NOT NULL`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS canonical_domain TEXT`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS track_keywords JSONB DEFAULT '[]'`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS screenshot_url TEXT`,
        );
        _q(
          `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS auto_discovered BOOLEAN NOT NULL DEFAULT FALSE`,
        );

        // ── Multi-tenant AI citation/mention tracker ──
        _q(`
      CREATE TABLE IF NOT EXISTS tenants (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL DEFAULT 'Personal',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(`
      CREATE TABLE IF NOT EXISTS tenant_users (
        tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL DEFAULT 'owner',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (tenant_id, user_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tenant_users_user ON tenant_users(user_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS tracking_projects (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        domain TEXT NOT NULL,
        competitor_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_projects_tenant ON tracking_projects(tenant_id, created_at DESC)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS tracking_queries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id UUID NOT NULL REFERENCES tracking_projects(id) ON DELETE CASCADE,
        query TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_queries_project ON tracking_queries(project_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS tracking_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id UUID NOT NULL REFERENCES tracking_projects(id) ON DELETE CASCADE,
        status VARCHAR(20) NOT NULL DEFAULT 'queued',
        total_queries INTEGER NOT NULL DEFAULT 0,
        completed_queries INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_runs_project ON tracking_runs(project_id, created_at DESC)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_runs_status ON tracking_runs(status)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS tracking_results (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id UUID NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
        query_id UUID NOT NULL REFERENCES tracking_queries(id) ON DELETE CASCADE,
        model VARCHAR(80) NOT NULL,
        mentioned BOOLEAN NOT NULL DEFAULT FALSE,
        cited BOOLEAN NOT NULL DEFAULT FALSE,
        position INTEGER,
        raw_response TEXT,
        competitor_mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_results_run ON tracking_results(run_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_results_query ON tracking_results(query_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS tracking_citations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        result_id UUID NOT NULL REFERENCES tracking_results(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        domain TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_citations_result ON tracking_citations(result_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS tracking_query_cache (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        query_hash VARCHAR(64) NOT NULL,
        model VARCHAR(80) NOT NULL,
        raw_response TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (query_hash, model)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_qcache_hash ON tracking_query_cache(query_hash, model)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_tracking_qcache_expires ON tracking_query_cache(expires_at)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS competitors (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        domain TEXT UNIQUE NOT NULL,
        first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_competitors_domain ON competitors(domain)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS project_competitors (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id UUID NOT NULL REFERENCES tracking_projects(id) ON DELETE CASCADE,
        competitor_id UUID NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
        score FLOAT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (project_id, competitor_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_project_competitors_project ON project_competitors(project_id, score DESC)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS competitor_metrics (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id UUID NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
        competitor_id UUID NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
        mentions INTEGER NOT NULL DEFAULT 0,
        citations INTEGER NOT NULL DEFAULT 0,
        avg_position FLOAT,
        UNIQUE (run_id, competitor_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_competitor_metrics_run ON competitor_metrics(run_id)`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_competitor_metrics_competitor ON competitor_metrics(competitor_id)`,
        );
        _q(`
      CREATE TABLE IF NOT EXISTS entity_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id UUID NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
        query_id UUID NOT NULL REFERENCES tracking_queries(id) ON DELETE CASCADE,
        model TEXT NOT NULL,
        entity_detected BOOLEAN NOT NULL DEFAULT FALSE,
        entity_name TEXT,
        category TEXT,
        description TEXT,
        confidence FLOAT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (run_id, query_id, model)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_entity_snapshots_run ON entity_snapshots(run_id)`,
        );

        /* ── Dataset Pipeline (Audit-Verified) ── */
        _q(`
      CREATE TABLE IF NOT EXISTS dataset_entries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        vertical VARCHAR(30) NOT NULL CHECK (vertical IN ('ai_governance','incident_response','agentic_interaction','citation_remediation','ecommerce_visibility')),
        stage VARCHAR(20) NOT NULL DEFAULT 'ingested' CHECK (stage IN ('ingested','annotated','synthesized','audited')),
        origin VARCHAR(12) NOT NULL DEFAULT 'real' CHECK (origin IN ('real','synthetic')),
        source_url TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        labels JSONB NOT NULL DEFAULT '{}'::jsonb,
        ground_truth JSONB,
        audit_hash VARCHAR(64),
        provenance_jsonld JSONB,
        confidence FLOAT NOT NULL DEFAULT 0,
        human_reviewed BOOLEAN NOT NULL DEFAULT FALSE,
        tags TEXT[] NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_entries_user ON dataset_entries(user_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_entries_vertical ON dataset_entries(vertical)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_entries_stage ON dataset_entries(stage)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_entries_origin ON dataset_entries(origin)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_entries_audit_hash ON dataset_entries(audit_hash) WHERE audit_hash IS NOT NULL`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS source_audit_id UUID REFERENCES audits(id) ON DELETE SET NULL`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS source_dedupe_key VARCHAR(128)`);
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_dataset_entries_audit_dedupe_unique ON dataset_entries(user_id, source_audit_id, source_dedupe_key) WHERE source_audit_id IS NOT NULL AND source_dedupe_key IS NOT NULL`);

        _q(`
      CREATE TABLE IF NOT EXISTS dataset_audit_proofs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        entry_id UUID NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
        audit_hash VARCHAR(64) NOT NULL,
        algorithm VARCHAR(10) NOT NULL DEFAULT 'sha256',
        content_snapshot TEXT NOT NULL,
        labels_snapshot TEXT NOT NULL,
        provenance_jsonld JSONB NOT NULL DEFAULT '{}'::jsonb,
        issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (entry_id, audit_hash)
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_audit_proofs_entry ON dataset_audit_proofs(entry_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_audit_proofs_hash ON dataset_audit_proofs(audit_hash)`);

        /* ── Full Domain / Full Website Audit ── */
        _q(`
      CREATE TABLE IF NOT EXISTS domain_audit_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL,
        workspace_id UUID,
        root_url TEXT NOT NULL,
        root_host TEXT NOT NULL DEFAULT '',
        status VARCHAR(16) NOT NULL DEFAULT 'discovering' CHECK (status IN ('discovering','scanning','aggregating','complete','failed')),
        max_pages INT NOT NULL DEFAULT 5,
        max_depth INT NOT NULL DEFAULT 2,
        discovered_count INT NOT NULL DEFAULT 0,
        scanned_count INT NOT NULL DEFAULT 0,
        site_score INT,
        entity_resolution_score INT,
        summary JSONB,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_domain_audit_runs_user ON domain_audit_runs(user_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_domain_audit_runs_status ON domain_audit_runs(status)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_domain_audit_runs_created ON domain_audit_runs(created_at DESC)`);

        _q(`
      CREATE TABLE IF NOT EXISTS domain_audit_pages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id UUID NOT NULL REFERENCES domain_audit_runs(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        depth INT NOT NULL DEFAULT 0,
        is_homepage BOOLEAN NOT NULL DEFAULT FALSE,
        weight FLOAT NOT NULL DEFAULT 1,
        status VARCHAR(12) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','scanned','failed')),
        score INT,
        entity_clarity INT,
        findings JSONB,
        evidence_summary JSONB,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (run_id, url)
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_domain_audit_pages_run ON domain_audit_pages(run_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_domain_audit_pages_status ON domain_audit_pages(status)`);

        /* ── Solana USDC agent payments (x402 settlement) ── */
        _q(`
      CREATE TABLE IF NOT EXISTS solana_payments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID,
        service VARCHAR(64) NOT NULL DEFAULT '',
        amount_atomic BIGINT NOT NULL,
        amount_usd NUMERIC(12,4) NOT NULL,
        memo TEXT NOT NULL,
        recipient TEXT NOT NULL,
        usdc_mint TEXT NOT NULL,
        network VARCHAR(64) NOT NULL DEFAULT 'solana-mainnet',
        status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','expired','failed')),
        signature TEXT,
        credits_granted INT NOT NULL DEFAULT 0,
        verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes')
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_solana_payments_user ON solana_payments(user_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_solana_payments_status ON solana_payments(status)`);
        // Idempotency: a given on-chain signature can settle at most one payment.
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_solana_payments_signature_unique ON solana_payments(signature) WHERE signature IS NOT NULL`);

        // ── Migration 025: Dataset Visibility Distribution + Traceability Layer ──
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS visibility_score       FLOAT`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS drift_index            FLOAT`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS citation_probability   FLOAT`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS last_visibility_update TIMESTAMPTZ`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS retrieval_context      JSONB`);
        _q(`
      CREATE TABLE IF NOT EXISTS dataset_visibility (
        id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        dataset_entry_id    UUID         NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
        user_id             UUID         NOT NULL,
        visibility_score    FLOAT        NOT NULL DEFAULT 0,
        drift_index         FLOAT        NOT NULL DEFAULT 0,
        brag_confidence     FLOAT        NOT NULL DEFAULT 0,
        query_source        TEXT         NOT NULL DEFAULT '',
        url                 TEXT         NOT NULL DEFAULT '',
        exposure_count      INT          NOT NULL DEFAULT 0,
        model_id            TEXT,
        supervisor_run_id   TEXT,
        last_seen           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      )
      `);
        _q(`CREATE INDEX IF NOT EXISTS idx_dv_entry      ON dataset_visibility(dataset_entry_id, last_seen DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dv_user       ON dataset_visibility(user_id, last_seen DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dv_score      ON dataset_visibility(visibility_score DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dv_supervisor ON dataset_visibility(supervisor_run_id) WHERE supervisor_run_id IS NOT NULL`);
        _q(`
      CREATE OR REPLACE FUNCTION enforce_dataset_visibility_owner_match()
      RETURNS trigger AS $$
      DECLARE
        entry_owner UUID;
      BEGIN
        SELECT de.user_id
          INTO entry_owner
          FROM dataset_entries de
         WHERE de.id = NEW.dataset_entry_id;

        IF entry_owner IS NULL THEN
          RAISE EXCEPTION 'dataset entry % not found', NEW.dataset_entry_id;
        END IF;

        IF NEW.user_id IS DISTINCT FROM entry_owner THEN
          RAISE EXCEPTION 'dataset visibility owner mismatch for entry %', NEW.dataset_entry_id;
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
      `);
        _q(`DROP TRIGGER IF EXISTS trg_enforce_dataset_visibility_owner_match ON dataset_visibility`);
        _q(`
      CREATE TRIGGER trg_enforce_dataset_visibility_owner_match
      BEFORE INSERT OR UPDATE OF dataset_entry_id, user_id
      ON dataset_visibility
      FOR EACH ROW
      EXECUTE FUNCTION enforce_dataset_visibility_owner_match()
      `);
        _q(`
      CREATE TABLE IF NOT EXISTS dataset_citations (
        id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        dataset_entry_id    UUID         NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
        user_id             UUID         NOT NULL,
        retrieval_event_id  TEXT         NOT NULL DEFAULT '',
        citation_hash       TEXT         NOT NULL,
        authority_weight    FLOAT        NOT NULL DEFAULT 0,
        source_url          TEXT         NOT NULL DEFAULT '',
        model_id            TEXT,
        vertical            VARCHAR(30),
        created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_dataset_citations_hash UNIQUE (citation_hash)
      )
      `);
        _q(`CREATE INDEX IF NOT EXISTS idx_dc_entry      ON dataset_citations(dataset_entry_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dc_user       ON dataset_citations(user_id, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dc_retrieval  ON dataset_citations(retrieval_event_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dc_authority  ON dataset_citations(authority_weight DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dc_vertical   ON dataset_citations(vertical) WHERE vertical IS NOT NULL`);
        _q(`CREATE INDEX IF NOT EXISTS idx_de_visibility_score ON dataset_entries(visibility_score DESC) WHERE visibility_score IS NOT NULL`);
        _q(`CREATE INDEX IF NOT EXISTS idx_de_drift_index      ON dataset_entries(drift_index DESC) WHERE drift_index IS NOT NULL`);
        _q(`CREATE INDEX IF NOT EXISTS idx_de_last_vis_update  ON dataset_entries(last_visibility_update DESC) WHERE last_visibility_update IS NOT NULL`);

        // ── Migration 026: Pre-Publication Visibility Simulation Layer ──
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS prepub_visibility_score FLOAT DEFAULT 0.0`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS prepub_simulation_id UUID`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS prepub_estimated_lift FLOAT DEFAULT 0.0`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS prepub_recommendations JSONB`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS last_simulation_at TIMESTAMPTZ`);
        _q(`
      CREATE TABLE IF NOT EXISTS visibility_simulations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        dataset_entry_id UUID NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
        user_id UUID NOT NULL,
        scan_id UUID,
        simulation_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        overall_score FLOAT NOT NULL,
        citation_probability FLOAT,
        semantic_uniqueness FLOAT,
        entity_authority FLOAT,
        cross_page_coherence FLOAT,
        structured_readiness FLOAT,

        query_count INTEGER,
        top_gaps JSONB,
        recommendations JSONB,
        raw_simulation_data JSONB,

        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
      `);
        _q(`CREATE INDEX IF NOT EXISTS idx_visibility_simulations_entry ON visibility_simulations(dataset_entry_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_visibility_simulations_user_score ON visibility_simulations(user_id, overall_score DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_visibility_simulations_ts ON visibility_simulations(simulation_timestamp DESC)`);
        _q(`
      CREATE TABLE IF NOT EXISTS dataset_visibility_links (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        dataset_entry_id UUID NOT NULL REFERENCES dataset_entries(id) ON DELETE CASCADE,
        simulation_id UUID NOT NULL REFERENCES visibility_simulations(id) ON DELETE CASCADE,
        user_id UUID NOT NULL,
        link_type TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(dataset_entry_id, simulation_id)
      )
      `);
        _q(`COMMENT ON TABLE visibility_simulations IS 'Pre-publication AI visibility forecasts tied to MPEGS + CPERN'`);

        // ── Migration 027: ADWIN Drift Enhancement ──
        _q(`ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS adwin_window_size INTEGER DEFAULT 0`);
        _q(`ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS adwin_mean FLOAT`);
        _q(`ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS last_adwin_drift_at TIMESTAMPTZ`);
        _q(`ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS drift_type TEXT`);
        _q(`ALTER TABLE dataset_visibility ADD COLUMN IF NOT EXISTS semantic_drift_index FLOAT`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS last_adwin_drift_at TIMESTAMPTZ`);
        _q(`ALTER TABLE dataset_entries ADD COLUMN IF NOT EXISTS semantic_drift_index FLOAT`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_visibility_adwin_drift ON dataset_visibility(user_id, last_adwin_drift_at DESC) WHERE last_adwin_drift_at IS NOT NULL`);
        _q(`CREATE INDEX IF NOT EXISTS idx_dataset_visibility_semantic_drift ON dataset_visibility(user_id, semantic_drift_index DESC) WHERE semantic_drift_index IS NOT NULL`);

        // ── Migration 028: E-commerce integration persistence layer ──
        _q(`
      CREATE TABLE IF NOT EXISTS ecommerce_connections (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        platform VARCHAR(40) NOT NULL,
        store_url TEXT NOT NULL,
        auth_payload JSONB NOT NULL DEFAULT '{}',
        status VARCHAR(20) NOT NULL DEFAULT 'connected',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
      `);
        _q(`CREATE INDEX IF NOT EXISTS idx_ecom_connections_user ON ecommerce_connections(user_id, created_at DESC)`);
        _q(`
      CREATE TABLE IF NOT EXISTS ecommerce_products (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        connection_id UUID NOT NULL REFERENCES ecommerce_connections(id) ON DELETE CASCADE,
        source_product_id TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        product_url TEXT NOT NULL DEFAULT '',
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, connection_id, source_product_id)
      )
      `);
        _q(`CREATE INDEX IF NOT EXISTS idx_ecom_products_user ON ecommerce_products(user_id, updated_at DESC)`);
        _q(`
      CREATE TABLE IF NOT EXISTS ecommerce_product_optimizations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id UUID NOT NULL REFERENCES ecommerce_products(id) ON DELETE CASCADE,
        scan_id UUID NOT NULL,
        prompt_version TEXT NOT NULL,
        before_payload JSONB NOT NULL,
        after_payload JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
      `);
        _q(`CREATE INDEX IF NOT EXISTS idx_ecom_opts_user_scan ON ecommerce_product_optimizations(user_id, scan_id, created_at DESC)`);
        _q(`
      CREATE TABLE IF NOT EXISTS ecommerce_publish_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id UUID NOT NULL REFERENCES ecommerce_products(id) ON DELETE CASCADE,
        optimization_id UUID NOT NULL REFERENCES ecommerce_product_optimizations(id) ON DELETE CASCADE,
        publish_target TEXT NOT NULL DEFAULT 'platform_api',
        status TEXT NOT NULL DEFAULT 'queued',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
      `);
        _q(`CREATE INDEX IF NOT EXISTS idx_ecom_publish_user ON ecommerce_publish_events(user_id, created_at DESC)`);

        // ── Evidence-first architecture: entities, drift_scores, job_queue_log ──
        _q(`
      CREATE TABLE IF NOT EXISTS entities (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        name TEXT NOT NULL,
        domain TEXT,
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_entities_user ON entities(user_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_entities_domain ON entities(domain)`);
        _q(`
      CREATE TABLE IF NOT EXISTS drift_scores (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
        score INTEGER NOT NULL DEFAULT 0,
        evidence_count INTEGER NOT NULL DEFAULT 0,
        score_source VARCHAR(40) NOT NULL DEFAULT 'evidence',
        drift_delta NUMERIC,
        computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_drift_scores_entity ON drift_scores(entity_id, computed_at DESC)`);
        _q(`
      CREATE TABLE IF NOT EXISTS job_queue_log (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        url TEXT NOT NULL,
        entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'queued',
        error_message TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `);
        _q(`CREATE INDEX IF NOT EXISTS idx_job_queue_status ON job_queue_log(status, created_at DESC)`);

        // ── TRUTH CONTRACT: unified citation_ledger is canonical.
        _q(`DROP TABLE IF EXISTS audit_evidence_entries CASCADE`);

        // ── INGESTION PIPELINE LEDGER (migration 012) ───────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS ingestion_jobs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        url TEXT NOT NULL,
        url_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued', 'processing', 'fetched', 'parsed', 'analyzed', 'completed', 'failed')),
        priority INT NOT NULL DEFAULT 0,
        retry_count INT NOT NULL DEFAULT 0,
        max_retries INT NOT NULL DEFAULT 3,
        scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        last_error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT ingestion_jobs_url_hash_unique UNIQUE (url_hash)
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_ingestion_jobs_status ON ingestion_jobs(status)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_ingestion_jobs_url_hash ON ingestion_jobs(url_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_ingestion_jobs_schedule ON ingestion_jobs(status, scheduled_at, priority DESC)`);

        _q(`
      CREATE TABLE IF NOT EXISTS crawl_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        ingestion_job_id UUID REFERENCES ingestion_jobs(id) ON DELETE SET NULL,
        url_hash TEXT NOT NULL,
        final_url TEXT,
        http_status INT,
        headers JSONB,
        html TEXT,
        text_content TEXT,
        fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_crawl_snapshots_url_hash ON crawl_snapshots(url_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_crawl_snapshots_job ON crawl_snapshots(ingestion_job_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_crawl_snapshots_fetched_at ON crawl_snapshots(fetched_at DESC)`);

        _q(`
      CREATE TABLE IF NOT EXISTS extracted_entities (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        crawl_snapshot_id UUID REFERENCES crawl_snapshots(id) ON DELETE CASCADE,
        url_hash TEXT NOT NULL,
        entity_type TEXT,
        entity_value TEXT,
        confidence DOUBLE PRECISION,
        context TEXT,
        extracted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_extracted_entities_url_hash ON extracted_entities(url_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_extracted_entities_snapshot ON extracted_entities(crawl_snapshot_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_extracted_entities_type_value ON extracted_entities(entity_type, entity_value)`);

        _q(`
      CREATE TABLE IF NOT EXISTS analysis_results (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        url_hash TEXT NOT NULL UNIQUE,
        score INT,
        visibility_score INT,
        result JSONB NOT NULL,
        model_version TEXT,
        analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_results_expires ON analysis_results(expires_at)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_results_analyzed ON analysis_results(analyzed_at DESC)`);

        _q(`
      CREATE TABLE IF NOT EXISTS analysis_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        url_hash TEXT NOT NULL,
        run_id UUID NOT NULL,
        score INT,
        visibility_score INT,
        delta JSONB,
        result_snapshot JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_runs_url_hash ON analysis_runs(url_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_runs_run_id ON analysis_runs(run_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_analysis_runs_created_at ON analysis_runs(created_at DESC)`);

        _q(`
      CREATE TABLE IF NOT EXISTS citations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
        extracted_entity_id UUID REFERENCES extracted_entities(id) ON DELETE SET NULL,
        url_hash TEXT NOT NULL,
        source TEXT,
        target_entity TEXT,
        mention_count INT NOT NULL DEFAULT 1,
        confidence DOUBLE PRECISION,
        context JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_citations_url_hash ON citations(url_hash)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_citations_source ON citations(source)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_citations_target_entity ON citations(target_entity)`);

        // ── GRAPH KNOWLEDGE LAYER (migration 010) ────────────────────────────
        // scans: pipeline execution records, separate from user-facing audits
        _q(`
      CREATE TABLE IF NOT EXISTS scans (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        audit_id        UUID        REFERENCES audits(id) ON DELETE SET NULL,
        url             TEXT        NOT NULL,
        status          TEXT        NOT NULL DEFAULT 'pending'
                                    CHECK (status IN ('pending','running','complete','failed')),
        execution_class TEXT,
        model_count     SMALLINT    DEFAULT 0,
        triple_check    BOOLEAN     DEFAULT FALSE,
        created_at      TIMESTAMPTZ DEFAULT now()
      )`);
        _q(`ALTER TABLE scans ADD COLUMN IF NOT EXISTS workspace_id UUID`);
        _q(`CREATE INDEX IF NOT EXISTS idx_scans_audit   ON scans (audit_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_scans_url     ON scans (url)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_scans_created ON scans (created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_scans_workspace ON scans (workspace_id)`);

        // graph_entities: the Graph Knowledge Layer's own entity registry. This is
        // INTENTIONALLY SEPARATE from the Entity OS `entities` table (~line 1674):
        // that one is name+domain+user_id with a vector(1536) embedding, while the
        // graph layer needs canonical_name+type with a vector(768) embedding. The two
        // cannot share one pgvector column, so they live in distinct tables. All graph
        // FKs (claims.subject_id, claim_clusters.subject_id, entity_edges.from/to,
        // entity_relationships.from/to_entity_id) reference graph_entities(id).
        _q(`
      CREATE TABLE IF NOT EXISTS graph_entities (
        id             TEXT        PRIMARY KEY DEFAULT gen_random_uuid()::text,
        canonical_name TEXT        NOT NULL,
        type           TEXT,
        embedding      vector(768),
        created_at     TIMESTAMPTZ DEFAULT now()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_graph_entities_name ON graph_entities (canonical_name)`);

        // claims: atomic SPO truth units extracted per scan
        _q(`
      CREATE TABLE IF NOT EXISTS claims (
        id               UUID              PRIMARY KEY DEFAULT gen_random_uuid(),
        scan_id          UUID              REFERENCES scans(id) ON DELETE CASCADE,
        subject_id       TEXT              REFERENCES graph_entities(id) ON DELETE SET NULL,
        predicate        TEXT              NOT NULL,
        object_value     TEXT,
        object_raw       TEXT,
        object_number    DOUBLE PRECISION,
        value_type       TEXT              CHECK (value_type IN ('string','number','boolean')),
        confidence       REAL              CHECK (confidence       BETWEEN 0 AND 1),
        domain_authority REAL              CHECK (domain_authority BETWEEN 0 AND 1),
        freshness        REAL              CHECK (freshness        BETWEEN 0 AND 1),
        source_url       TEXT,
        embedding        vector(768),
        created_at       TIMESTAMPTZ       DEFAULT now()
      )`);
        _q(`ALTER TABLE claims ADD COLUMN IF NOT EXISTS workspace_id UUID`);
        _q(`CREATE INDEX IF NOT EXISTS idx_claims_subject_pred ON claims (subject_id, predicate)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_claims_workspace ON claims (workspace_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_claims_scan         ON claims (scan_id)`);

        // ── Brand Integrity Monitoring, 24/7 hallucination & misattribution detection ──
        _q(`
      CREATE TABLE IF NOT EXISTS brand_integrity_configs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        monitoring_enabled BOOLEAN DEFAULT true,
        check_interval_minutes INTEGER DEFAULT 60,
        next_check_at TIMESTAMPTZ DEFAULT NOW(),
        last_report JSONB,
        canonical_facts JSONB DEFAULT '[]'::jsonb,
        alert_channels TEXT[] DEFAULT '{email}'::text[],
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(user_id)
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brand_integrity_next_check ON brand_integrity_configs(next_check_at) WHERE monitoring_enabled = true`,
        );

        _q(`
      CREATE TABLE IF NOT EXISTS brand_threats (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type VARCHAR(64) NOT NULL,
        severity VARCHAR(32) NOT NULL,
        evidence TEXT,
        affected_models TEXT[] DEFAULT '{}'::text[],
        remediation_path TEXT,
        estimated_impact INTEGER,
        auto_remediable BOOLEAN DEFAULT false,
        brag_id TEXT,
        resolved_at TIMESTAMPTZ,
        resolution_method TEXT,
        detected_at TIMESTAMPTZ DEFAULT NOW(),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brand_threats_user_unresolved ON brand_threats(user_id, detected_at DESC) WHERE resolved_at IS NULL`,
        );
        _q(
          `CREATE INDEX IF NOT EXISTS idx_brand_threats_severity ON brand_threats(severity, detected_at DESC)`,
        );
        _q(`CREATE INDEX IF NOT EXISTS idx_claims_predicate    ON claims (predicate)`);

        // claim_edges: append-only conflict/support/duplicate graph
        _q(`
      CREATE TABLE IF NOT EXISTS claim_edges (
        id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        claim_a    UUID        NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
        claim_b    UUID        NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
        edge_type  TEXT        NOT NULL CHECK (edge_type IN ('SUPPORTS','CONFLICTS','DUPLICATE')),
        weight     REAL        DEFAULT 1.0,
        created_at TIMESTAMPTZ DEFAULT now(),
        CONSTRAINT claim_edges_no_self_loop CHECK (claim_a <> claim_b),
        CONSTRAINT claim_edges_ordered      CHECK (claim_a < claim_b)
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_claim_edges_a    ON claim_edges (claim_a)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_claim_edges_b    ON claim_edges (claim_b)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_claim_edges_type ON claim_edges (edge_type)`);

        // entity_edges: legacy knowledge-graph relationships between entities.
        // Page compiler migrations also use the entity_edges table name with a
        // different column shape, so only create/query these indexes when the
        // graph-schema columns are actually present.
        _q(`
      DO $entity_edges$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name = 'entity_edges'
        ) THEN
          CREATE TABLE entity_edges (
            id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
            from_entity TEXT        NOT NULL REFERENCES graph_entities(id) ON DELETE CASCADE,
            to_entity   TEXT        NOT NULL REFERENCES graph_entities(id) ON DELETE CASCADE,
            relation    TEXT,
            weight      REAL        DEFAULT 1.0,
            created_at  TIMESTAMPTZ DEFAULT now()
          );
        END IF;
      END
      $entity_edges$`);
        _q(`
      DO $entity_edges_indexes$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'entity_edges'
            AND column_name = 'from_entity'
        ) THEN
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_entity_edges_from ON entity_edges (from_entity)';
        END IF;

        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'entity_edges'
            AND column_name = 'to_entity'
        ) THEN
          EXECUTE 'CREATE INDEX IF NOT EXISTS idx_entity_edges_to ON entity_edges (to_entity)';
        END IF;
      END
      $entity_edges_indexes$`);

        // claim_clusters: one cluster per (subject_id, predicate), materialized
        _q(`
      CREATE TABLE IF NOT EXISTS claim_clusters (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        subject_id  TEXT        REFERENCES graph_entities(id) ON DELETE CASCADE,
        predicate   TEXT        NOT NULL,
        created_at  TIMESTAMPTZ DEFAULT now(),
        UNIQUE (subject_id, predicate)
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_claim_clusters_subj_pred ON claim_clusters (subject_id, predicate)`);

        // cluster_members: claim membership within clusters
        _q(`
      CREATE TABLE IF NOT EXISTS cluster_members (
        cluster_id UUID NOT NULL REFERENCES claim_clusters(id) ON DELETE CASCADE,
        claim_id   UUID NOT NULL REFERENCES claims(id)         ON DELETE CASCADE,
        PRIMARY KEY (cluster_id, claim_id)
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_cluster_members_claim ON cluster_members (claim_id)`);

        // resolutions: probabilistic verdict per cluster, multiple candidates allowed
        _q(`
      CREATE TABLE IF NOT EXISTS resolutions (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        cluster_id  UUID        NOT NULL REFERENCES claim_clusters(id) ON DELETE CASCADE,
        value       TEXT,
        probability REAL        CHECK (probability BETWEEN 0 AND 1),
        support     REAL,
        status      TEXT        CHECK (status IN ('VERIFIED','DEGRADED','CONTRADICTORY')),
        created_at  TIMESTAMPTZ DEFAULT now()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_resolutions_cluster ON resolutions (cluster_id)`);

        // ── A2A OAuth Tables (RFC 9728, auth.md, RFC 7523, RFC 7009) ──────────────────
        // Agent registration state: tracks pending/completed registrations with claim ceremony tokens
        _q(`
      CREATE TABLE IF NOT EXISTS agent_registrations (
        registration_id TEXT        PRIMARY KEY,
        registration_type TEXT      NOT NULL CHECK (registration_type IN ('identity_assertion','service_auth','anonymous')),
        claim_token     TEXT        UNIQUE,
        user_code       TEXT        UNIQUE,
        agent_id        TEXT,
        agent_email     TEXT,
        user_email      TEXT,
        id_jag_issuer   TEXT,
        id_jag_sub      TEXT,
        verified_at     TIMESTAMPTZ,
        expires_at      TIMESTAMPTZ NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_registrations_claim ON agent_registrations(claim_token)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_registrations_code ON agent_registrations(user_code)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_registrations_agent ON agent_registrations(agent_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_registrations_email ON agent_registrations(agent_email)`);

        // Agent access tokens: stores issued tokens with scope and expiration
        _q(`
      CREATE TABLE IF NOT EXISTS agent_tokens (
        token_id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        token_hash      TEXT        UNIQUE NOT NULL,
        agent_id        TEXT        NOT NULL,
        scopes          TEXT[],
        issued_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at      TIMESTAMPTZ NOT NULL,
        revoked_at      TIMESTAMPTZ,
        jti             TEXT        UNIQUE
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_tokens_agent ON agent_tokens(agent_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_tokens_expires ON agent_tokens(expires_at)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_tokens_revoked ON agent_tokens(revoked_at)`);

        // Agent identities: maps agents to verified email addresses
        _q(`
      CREATE TABLE IF NOT EXISTS agent_identities (
        agent_id        TEXT        PRIMARY KEY,
        email           TEXT        UNIQUE NOT NULL,
        verified_at     TIMESTAMPTZ NOT NULL,
        id_jag_iss      TEXT,
        id_jag_sub      TEXT,
        name            TEXT,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_identities_email ON agent_identities(email)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_identities_jag ON agent_identities(id_jag_iss, id_jag_sub)`);

        // Security Event Token (RFC 8935) delivery log: tracks SET events pushed to agents
        _q(`
      CREATE TABLE IF NOT EXISTS set_events (
        event_id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        agent_id        TEXT        NOT NULL,
        event_type      TEXT        NOT NULL,
        iss             TEXT        NOT NULL,
        sub             TEXT        NOT NULL,
        aud             TEXT,
        event_timestamp BIGINT      NOT NULL,
        events          JSONB       NOT NULL,
        delivered_at    TIMESTAMPTZ,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_set_events_agent ON set_events(agent_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_set_events_delivered ON set_events(delivered_at)`);

        // ── Competitor Change Events ─────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS competitor_change_events (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        competitor_id   UUID        NOT NULL REFERENCES competitor_tracking(id) ON DELETE CASCADE,
        user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id    UUID        REFERENCES workspaces(id) ON DELETE CASCADE,
        signal_type     TEXT        NOT NULL,
        materiality     TEXT        NOT NULL DEFAULT 'medium',
        summary         TEXT        NOT NULL,
        source_url      TEXT,
        before_snapshot TEXT,
        after_snapshot  TEXT,
        confidence      FLOAT       NOT NULL DEFAULT 0.5,
        reviewer_status TEXT        NOT NULL DEFAULT 'pending',
        reviewed_by     UUID        REFERENCES users(id),
        evidence        JSONB,
        detected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_cce_competitor ON competitor_change_events(competitor_id, detected_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_cce_user ON competitor_change_events(user_id, detected_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_cce_workspace ON competitor_change_events(workspace_id, detected_at DESC) WHERE workspace_id IS NOT NULL`);
        _q(`CREATE INDEX IF NOT EXISTS idx_cce_status ON competitor_change_events(reviewer_status) WHERE reviewer_status = 'pending'`);

        // ── Competitor Alert Rules ───────────────────────────────────────────────
        _q(`
      CREATE TABLE IF NOT EXISTS competitor_alert_rules (
        id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id               UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id          UUID        REFERENCES workspaces(id) ON DELETE CASCADE,
        signal_types          TEXT[]      NOT NULL DEFAULT ARRAY['pricing','feature','company'],
        materiality_threshold TEXT        NOT NULL DEFAULT 'medium',
        email_enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
        slack_enabled         BOOLEAN     NOT NULL DEFAULT FALSE,
        slack_webhook_url     TEXT,
        quiet_hours_start     INT,
        quiet_hours_end       INT,
        created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id)
      )`);

        // ── Phase 5d: Multi-Tenant RLS Policies ─────────────────────────────────────
        // Row-Level Security for tenant isolation. Each table with tenant_id gets a policy:
        // - User can read/write rows where tenant_id matches current_setting('app.tenant_id')
        // - Admins/service accounts can override via current_setting('app.bypass_rls')
        // - System tables (no tenant_id) have no RLS

        // Helper: Create RLS policy for a tenant-aware table
        _q(`
      DO $$
      DECLARE
        tables_with_tenant TEXT[] := ARRAY[
          'tenants', 'tenant_users', 'tracking_projects', 'llm_visibility_supervisor_runs',
          'audits', 'audit_runs', 'audit_evidence', 'citation_ledger', 'cite_ledger_entity_links',
          'drift_scores', 'author_entities', 'entity_variants', 'entity_collisions',
          'authors', 'publishers', 'agent_registrations', 'agent_tokens', 'agent_identities',
          'set_events', 'score_trends', 'decay_forecasts', 'fixpack_status'
        ];
        tbl TEXT;
      BEGIN
        FOREACH tbl IN ARRAY tables_with_tenant
        LOOP
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'tenant_id'
          ) THEN
            CONTINUE;
          END IF;
          -- Drop existing policies if they exist
          BEGIN
            EXECUTE format('DROP POLICY IF EXISTS %I_tenant_isolation ON %I', tbl || '_rls', tbl);
          EXCEPTION WHEN OTHERS THEN NULL;
          END;

          -- Create tenant isolation policy: users see only their tenant's rows
          EXECUTE format(
            'CREATE POLICY %I ON %I AS PERMISSIVE FOR ALL TO PUBLIC
             USING (
               current_setting(''app.bypass_rls'', true) = ''true''
               OR tenant_id IS NULL
               OR tenant_id::text = current_setting(''app.tenant_id'', true)
             )
             WITH CHECK (
               current_setting(''app.bypass_rls'', true) = ''true''
               OR tenant_id IS NULL
               OR tenant_id::text = current_setting(''app.tenant_id'', true)
             )',
            tbl || '_rls',
            tbl
          );
        END LOOP;
      END
      $$`);

        // ── Migration 029: x402 Paid Job Orchestration Layer ──────────────────
        // Immutable payment ledger, bridge table between payment and audit workers,
        // and per-wallet rate-limit controls.  All writes from paidJobsService.ts.
        _q(`
      CREATE TABLE IF NOT EXISTS payments (
        id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        network          TEXT        NOT NULL,
        asset            TEXT        NOT NULL DEFAULT 'USDC',
        amount           NUMERIC(20,8) NOT NULL,
        payer_wallet     TEXT        NOT NULL,
        payee_wallet     TEXT        NOT NULL DEFAULT '',
        transaction_hash TEXT        UNIQUE,
        tool_name        TEXT        NOT NULL,
        status           TEXT        NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending','verified','failed','refunded')),
        raw_header       TEXT,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_payments_payer ON payments(payer_wallet, created_at DESC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_payments_tx    ON payments(transaction_hash) WHERE transaction_hash IS NOT NULL`);
        _q(`CREATE INDEX IF NOT EXISTS idx_payments_tool  ON payments(tool_name, status, created_at DESC)`);
        // The `payments` table is shared between the Stripe billing schema (created
        // earlier in this batch) and the x402 crypto paid-job ledger. On a fresh DB
        // the Stripe CREATE wins, so the x402 CREATE TABLE IF NOT EXISTS above is a
        // no-op and these crypto columns would never materialize — yet
        // paidJobsService.ts inserts into them. Add them idempotently (nullable so
        // existing Stripe rows are not blocked) to converge the shared table.
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS network TEXT`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS asset TEXT DEFAULT 'USDC'`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS amount NUMERIC(20,8)`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_wallet TEXT`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS payee_wallet TEXT DEFAULT ''`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS transaction_hash TEXT`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS tool_name TEXT`);
        _q(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS raw_header TEXT`);
        // Replay protection: the x402 CREATE TABLE IF NOT EXISTS above is a no-op on
        // fresh DBs (Stripe payments wins), so the UNIQUE(transaction_hash) declared
        // there never materializes. Enforce it here so duplicate x402 payments are
        // rejected at the DB level (paidJobsService relies on this).
        _q(`CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_transaction_hash ON payments(transaction_hash) WHERE transaction_hash IS NOT NULL`);
        _q(`
      CREATE TABLE IF NOT EXISTS paid_jobs (
        id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id     UUID        NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        user_id          UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        payment_id       UUID        NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
        job_type         TEXT        NOT NULL,
        status           TEXT        NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued','queued','processing','running','complete','failed')),
        idempotency_key  TEXT        NOT NULL,
        credits_charged  INTEGER     NOT NULL DEFAULT 0,
        payment_reference TEXT,
        input            JSONB       NOT NULL,
        result           JSONB,
        result_hash      TEXT,
        attempts         INTEGER     NOT NULL DEFAULT 0,
        max_attempts     INTEGER     NOT NULL DEFAULT 3,
        locked_at        TIMESTAMPTZ,
        locked_by        TEXT,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_at       TIMESTAMPTZ,
        completed_at     TIMESTAMPTZ,
        failed_at        TIMESTAMPTZ,
        error            TEXT,
        limits           JSONB       NOT NULL DEFAULT '{}'::jsonb,
        UNIQUE (payment_id),
        UNIQUE (idempotency_key)
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_paid_jobs_status    ON paid_jobs(status, created_at ASC)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_paid_jobs_payment   ON paid_jobs(payment_id)`);
        _q(`CREATE INDEX IF NOT EXISTS idx_paid_jobs_workspace ON paid_jobs(workspace_id)`);
        _q(`
      CREATE TABLE IF NOT EXISTS agent_budget_limits (
        wallet           TEXT        PRIMARY KEY,
        daily_limit      NUMERIC(20,8) NOT NULL DEFAULT 10.00,
        monthly_limit    NUMERIC(20,8) NOT NULL DEFAULT 100.00,
        calls_per_minute INTEGER     NOT NULL DEFAULT 10,
        blocked          BOOLEAN     NOT NULL DEFAULT FALSE,
        block_reason     TEXT,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
        _q(`CREATE INDEX IF NOT EXISTS idx_agent_budget_wallet ON agent_budget_limits(wallet)`);

        // Enforce RLS on all public tables created by bootstrap migrations.
        _q(`
      DO $$
      DECLARE
        rec RECORD;
      BEGIN
        FOR rec IN
          SELECT schemaname, tablename
          FROM pg_tables
          WHERE schemaname = 'public'
            AND tablename NOT IN ('schema_migrations')
        LOOP
          EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', rec.schemaname, rec.tablename);
          EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', rec.schemaname, rec.tablename);
        END LOOP;
      END
      $$`);

        if (_ddl.length > 0) {
          // Fresh-database bootstrap. This used to run as one multi-statement
          // query, so a single ordering problem (an index created before the
          // column it needs, an optional extension type) aborted the whole
          // bootstrap and a clean database could never be built from code.
          // Run each statement in its own savepoint and re-run failures while
          // passes still make progress (dependency order). What remains is
          // retried after the patch path, which runs next (see COMMIT below).
          console.log(`[DB] Bootstrapping ${_ddl.length} DDL statements (per-statement savepoints)...`);
          bootstrapDeferredStatements = await applyStatementsUntilStable(client, _ddl, 'Bootstrap');
        }

        try {
          await ensureProbeLabTables(client);
        } catch (error) {
          console.error("[DB] Probe Lab table bootstrap failed", {
            error: error instanceof Error ? error.message : String(error),
          });

          throw error;
        }

        // Migration complete — COMMIT releases the xact-scoped advisory lock.
        // pg_advisory_xact_lock auto-releases at COMMIT/ROLLBACK, so we do NOT
        // call pg_advisory_unlock here (that is for session-scoped locks and
        // would error against an xact-scoped lock anyway).
        await client.query('COMMIT');
        txCommitted = true;
        if (!freshBootstrapPatchPassDone) {
          // Existing databases only ever receive the patch path, and the
          // bootstrap DDL assumes columns that only patches add. Run the patch
          // path once now (next loop iteration, without consuming a retry),
          // then retry the deferred bootstrap statements there.
          console.log("[DB] Fresh database bootstrap committed; running schema patches next");
          freshBootstrapPatchPassDone = true;
          attempt--;
          continue;
        }
        markDatabaseAvailable();
        migrationsRan = true;
        console.log("[DB] Database migrations complete");

        // Workspace RLS enforcement is OPT-IN and off by default, so a deploy never
        // changes isolation state on its own. Uses its own connection (not the migration
        // client) and is fully fail-safe — see enforceWorkspaceRlsPolicies().
        if (process.env.TENANT_RLS_ENFORCE === "true") {
          try {
            await enforceWorkspaceRlsPolicies();
          } catch (rlsErr) {
            console.warn(
              `[RLS] enforceWorkspaceRlsPolicies failed (non-fatal): ${(rlsErr as Error).message}`,
            );
          }
        }
        return;
      } finally {
        // Only issue ROLLBACK if COMMIT was never reached. After a successful
        // COMMIT the transaction is closed and the xact-scoped advisory lock
        // auto-released; issuing ROLLBACK against an already-committed
        // connection is an error ("there is no transaction in progress").
        if (!txCommitted) {
          try {
            await client.query('ROLLBACK');
          } catch { /* connection may already be closed or not in a tx */ }
        }
      }
    } catch (err) {
      lastError = err;
      const msg = (err as any).message || String(err);
      console.warn(
        `[DB] Migration error on attempt ${attempt}/${maxRetries}: ${msg.substring(0, 80)}`,
      );

      // ROLLBACK the explicit transaction so the xact-scoped advisory lock
      // is released and the connection returns to a clean state for retry.
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr: any) {
          console.warn(
            `[DB] ROLLBACK after migration error failed: ${String(rollbackErr?.message || rollbackErr).slice(0, 100)}`,
          );
        }
      }

      if (!shouldRetryDatabaseError(err)) {
        console.warn(
          "[DB] Migration retries skipped because the database reported a quota exhaustion error",
        );
        break;
      }

      if (attempt < maxRetries) {
        const delayMs = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
        console.log(`[DB] Retrying in ${delayMs}ms...`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    } finally {
      // Direct migration client must use .end(), not .release()
      if (client) {
        try {
          await client.end();
        } catch (endErr: any) {
          // Log but don't throw; connection cleanup failure shouldn't block error handling
          console.warn('[DB] Migration client end() error:', String(endErr?.message || endErr).slice(0, 100));
        }
      }
    }
  }

  // After all retries exhausted
  markDatabaseUnavailable(lastError);
  console.error(
    "[DB] Migration failed after all retries:",
    (lastError as any).message,
  );
  // CRITICAL FIX: Do NOT set migrationsRan = true on failure
  // This was the defect that allowed broken schema to persist
  // migrationsRan remains false, signaling schema is not ready
  // Server startup must check this flag and fail or enter degraded mode
}

/**
 * CRITICAL SCHEMA VERIFICATION
 * Verifies that critical tables and columns exist after migration.
 * This is the final assertion layer - migrations attempt repair, verification proves repair succeeded.
 */
export async function verifyCriticalSchema(): Promise<{ healthy: boolean; missingColumns: string[]; missingTables: string[] }> {
  const missingColumns: string[] = [];
  const missingTables: string[] = [];

  if (!dbConfigured) {
    return { healthy: false, missingColumns, missingTables: ['database not configured'] };
  }

  let client: PoolClient | null = null;
  try {
    client = await getPool().connect();

    // Critical tables that must exist
    const criticalTables = [
      'notifications',
      'users',
      'analysis_cache',
      'citation_results',
      'audits',
      'paid_jobs',
    ];

    // Check each critical table exists
    for (const table of criticalTables) {
      const tableExists = await client.query(
        `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = $1 AND table_schema = 'public')`,
        [table]
      );
      if (!tableExists.rows[0].exists) {
        missingTables.push(table);
      }
    }

    // Critical columns that must exist in notifications table
    const criticalNotificationColumns = [
      'id',
      'user_id',
      'type',
      'title',
      'message',
      'reference_id',
      'is_read',
      'read_at',
      'metadata',
      'created_at'
    ];

    if (!missingTables.includes('notifications')) {
      for (const column of criticalNotificationColumns) {
        const columnExists = await client.query(
          `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'notifications' AND column_name = $1)`,
          [column]
        );
        if (!columnExists.rows[0].exists) {
          missingColumns.push(`notifications.${column}`);
        }
      }
    }

    // Critical columns in users table
    const criticalUserColumns = ['id', 'email', 'created_at', 'updated_at'];
    if (!missingTables.includes('users')) {
      for (const column of criticalUserColumns) {
        const columnExists = await client.query(
          `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = $1)`,
          [column]
        );
        if (!columnExists.rows[0].exists) {
          missingColumns.push(`users.${column}`);
        }
      }
    }

    const healthy = missingTables.length === 0 && missingColumns.length === 0;

    if (!healthy) {
      console.error('[Schema Verification] FAILED:', { missingTables, missingColumns });
    } else {
      console.log('[Schema Verification] PASSED: All critical schema elements present');
    }

    return { healthy, missingColumns, missingTables };
  } catch (err: any) {
    console.error('[Schema Verification] Error during verification:', err.message);
    return { healthy: false, missingColumns, missingTables: ['verification error'] };
  } finally {
    if (client) client.release();
  }
}

export const pool = new Proxy({} as Pool, {
  get(_target, prop) {
    const real = getPool() as any;
    return real[prop];
  },
});

export async function getConnection(): Promise<PoolClient> {
  const client = await getPool().connect();
  // Set tenant context for this connection from current trace
  await setTenantContextFromTrace(client).catch(() => {
    // If setting tenant context fails, connection still works but without RLS isolation
  });
  return client;
}

/**
 * Set tenant context for RLS enforcement.
 * All subsequent queries in this connection will be filtered by tenant_id.
 */
export async function setTenantContext(
  client: ClientBase,
  tenantId: string | null,
  bypassRls: boolean = false,
): Promise<void> {
  if (tenantId) {
    await client.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
  } else {
    await client.query("SELECT set_config('app.tenant_id', NULL, false)");
  }

  if (bypassRls) {
    await client.query("SELECT set_config('app.bypass_rls', 'true', false)");
  } else {
    await client.query("SELECT set_config('app.bypass_rls', 'false', false)");
  }
}

/**
 * Clear tenant context (reset to no tenant restriction).
 */
export async function clearTenantContext(client: ClientBase): Promise<void> {
  await client.query("SELECT set_config('app.tenant_id', NULL, false)");
  await client.query("SELECT set_config('app.bypass_rls', 'false', false)");
}

/**
 * Set tenant context from trace context.
 * Reads tenant_id from async local storage and applies it to the connection.
 * This ensures RLS policies filter results by the current request's tenant.
 */
export async function setTenantContextFromTrace(client: ClientBase): Promise<void> {
  try {
    // Import traceContext dynamically to avoid circular dependency
    const { getTraceContext } = await import('./traceContext.js');
    const trace = getTraceContext();
    const tenantId = trace?.tenant_id || null;
    await setTenantContext(client, tenantId, false);
  } catch (err) {
    // If trace context unavailable, continue without tenant isolation
    await clearTenantContext(client);
  }
}

/**
 * Execute a query with automatic tenant context isolation.
 * This is the recommended way to execute queries to ensure RLS policies are applied.
 */
export async function queryWithTenantContext(
  text: string,
  values?: any[],
): Promise<any> {
  const client = await getConnection();
  try {
    return await client.query(text, values);
  } finally {
    client.release();
  }
}

export async function executeTransaction<T>(
  callback: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    // Set tenant context for this transaction from current trace
    await setTenantContextFromTrace(client).catch(() => {
      // Continue even if tenant context fails
    });

    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore rollback errors */
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function healthCheck(): Promise<boolean> {
  if (!dbConfigured) return false;
  // If DB was marked unavailable, allow periodic retry after TTL
  if (!databaseAvailable && lastDatabaseError) {
    const elapsed = new Date().getTime() - lastDatabaseErrorTime;
    if (elapsed < DB_UNAVAILABLE_RETRY_MS) {
      return false;
    }
    // TTL expired - attempt a real connection check
  }
  try {
    await getPool().query("SELECT 1");
    markDatabaseAvailable();
    return true;
  } catch (err) {
    markDatabaseUnavailable(err);
    return false;
  }
}

export async function closePool(): Promise<void> {
  if (poolInstance) await poolInstance.end();
  poolInstance = null;
}
