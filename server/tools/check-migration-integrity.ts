/**
 * check-migration-integrity.ts
 *
 * Migration drift detector: connects to the live Postgres database and verifies
 * that critical tables and their required columns match what the server code
 * expects. Runs after migrations, before server boot assertions.
 *
 * Usage:
 *   DATABASE_URL=... tsx tools/check-migration-integrity.ts
 *
 * Exit codes:
 *   0  — all checks pass
 *   1  — drift detected (missing tables or columns)
 *   2  — DB connection failed
 */

import pg from 'pg';

const { Pool } = pg;

const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) {
    console.error('[migration-integrity] DATABASE_URL not set — skipping (use --offline to suppress)');
    if (process.argv.includes('--offline')) process.exit(0);
    process.exit(2);
}

const pool = new Pool({ connectionString: DB_URL, max: 1, connectionTimeoutMillis: 10000 });

// ── Canonical schema manifest ─────────────────────────────────────────────────
// For each critical table: required columns (subset — NOT exhaustive). These are
// the columns that server code directly accesses by name. Add new entries here
// whenever a migration adds a column that server code depends on.

interface TableManifest {
    required: string[];          // columns that MUST exist
    checkConstraints?: string[]; // constraint names that must exist (optional)
}

const MANIFEST: Record<string, TableManifest> = {
    users: {
        required: [
            'id', 'email', 'password_hash', 'tier', 'is_verified',
            'login_attempts', 'locked_until', 'last_login', 'created_at', 'updated_at',
        ],
    },
    user_sessions: {
        required: [
            'id', 'user_id', 'session_token_hash', 'session_token_last4',
            'expires_at', 'revoked_at', 'last_active_at', 'created_at',
        ],
    },
    analysis_cache: {
        required: [
            'id', 'raw_url', 'url', 'url_hash', 'result', 'status',
            'analyzed_at', 'expires_at', 'last_accessed_at', 'hit_count',
            'created_at', 'updated_at',
        ],
    },
    payments: {
        required: [
            'id', 'user_id', 'stripe_customer_id', 'stripe_subscription_id',
            'plan', 'status', 'current_period_start', 'current_period_end',
            'last_synced_at', 'stripe_last_event_id', 'created_at', 'updated_at',
            // x402 crypto paid-job ledger columns (shared table)
            'network', 'asset', 'amount', 'payer_wallet', 'payee_wallet',
            'transaction_hash', 'tool_name', 'raw_header',
        ],
    },
    paid_jobs: {
        required: [
            'id', 'workspace_id', 'user_id', 'payment_id', 'job_type', 'status',
            'idempotency_key', 'credits_charged', 'input', 'result', 'error',
            'attempts', 'max_attempts', 'locked_at', 'locked_by',
            'created_at', 'started_at', 'completed_at', 'failed_at',
        ],
    },
    citation_ledger: {
        required: [
            'id', 'scan_id', 'query_id', 'source_id', 'source_type', 'position',
            'mentioned', 'cited', 'context', 'sentiment', 'confidence', 'model',
            'raw_evidence', 'extracted_signal', 'evidence_hash', 'ledger_hash',
            'created_at',
        ],
    },
    schema_patch_versions: {
        required: ['version_hash', 'applied_at'],
    },
    schema_patches: {
        required: ['patch_id', 'applied_at'],
    },
    workspaces: {
        required: ['id', 'organization_id', 'name', 'slug', 'created_by_user_id', 'is_default', 'created_at'],
    },
    usage_daily: {
        required: ['user_id', 'date', 'requests', 'scan_units', 'compute_units', 'entities_extracted', 'citations_generated'],
    },
    audits: {
        required: ['id', 'user_id', 'url', 'created_at'],
    },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

async function getTableColumns(
    client: pg.PoolClient,
    table: string,
): Promise<Set<string>> {
    const res = await client.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
        [table],
    );
    return new Set(res.rows.map((r) => r.column_name));
}

async function tableExists(client: pg.PoolClient, table: string): Promise<boolean> {
    const res = await client.query<{ exists: boolean }>(
        `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = $1
     ) AS exists`,
        [table],
    );
    return res.rows[0]?.exists ?? false;
}

async function getAppliedPatches(client: pg.PoolClient): Promise<{
    hashGated: number;
    serialPatches: string[];
}> {
    let hashGated = 0;
    let serialPatches: string[] = [];

    try {
        const r1 = await client.query(`SELECT COUNT(*) AS n FROM schema_patch_versions`);
        hashGated = parseInt(r1.rows[0]?.n ?? '0', 10);
    } catch { /* table may not exist yet */ }

    try {
        const r2 = await client.query(`SELECT patch_id FROM schema_patches ORDER BY patch_id`);
        serialPatches = r2.rows.map((r) => r.patch_id as string);
    } catch { /* table may not exist yet */ }

    return { hashGated, serialPatches };
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
    let client: pg.PoolClient | null = null;
    let driftDetected = false;

    try {
        client = await pool.connect();
        console.log('[migration-integrity] Connected to database');

        // 1. Check each table in the manifest
        const missingTables: string[] = [];
        const driftReport: Array<{ table: string; missing: string[] }> = [];

        for (const [table, manifest] of Object.entries(MANIFEST)) {
            const exists = await tableExists(client, table);
            if (!exists) {
                missingTables.push(table);
                continue;
            }

            const actual = await getTableColumns(client, table);
            const missing = manifest.required.filter((col) => !actual.has(col));
            if (missing.length > 0) {
                driftReport.push({ table, missing });
            }
        }

        if (missingTables.length > 0) {
            console.error(
                '\n[migration-integrity] MISSING TABLES:\n',
                missingTables.map((t) => `  • ${t}`).join('\n'),
                '\n  → Run server migrations or check bootstrap DDL\n',
            );
            driftDetected = true;
        }

        if (driftReport.length > 0) {
            console.error('\n[migration-integrity] COLUMN DRIFT DETECTED:');
            for (const { table, missing } of driftReport) {
                console.error(`  Table: ${table}`);
                console.error(`    Missing columns: ${missing.join(', ')}`);
            }
            console.error(
                '\n  → Run server migrations or add ALTER TABLE ... ADD COLUMN IF NOT EXISTS\n',
            );
            driftDetected = true;
        }

        // 2. Report migration tracking state
        const { hashGated, serialPatches } = await getAppliedPatches(client);
        console.log(
            `[migration-integrity] Migration state: ${hashGated} hash-gated batch(es) applied,`,
            `${serialPatches.length} serial patch(es) applied`,
            serialPatches.length > 0 ? `(latest: ${serialPatches.at(-1)})` : '',
        );

        // 3. Check paid_jobs-specific columns added in recent migrations
        // These are the widened columns from paidJobsService.ts patch
        if (await tableExists(client, 'paid_jobs')) {
            const paidJobCols = await getTableColumns(client, 'paid_jobs');
            const recentRequired = ['result', 'error', 'locked_at', 'locked_by', 'result_hash'];
            const recentMissing = recentRequired.filter((c) => !paidJobCols.has(c));
            if (recentMissing.length > 0) {
                console.error(
                    `[migration-integrity] paid_jobs missing recent columns: ${recentMissing.join(', ')}`,
                    '\n  → Ensure latest migration patch ran\n',
                );
                driftDetected = true;
            } else {
                console.log('[migration-integrity] paid_jobs schema: OK (all worker columns present)');
            }
        }

        if (driftDetected) {
            console.error('[migration-integrity] DRIFT DETECTED — deployment blocked');
            process.exit(1);
        }

        const tablesChecked = Object.keys(MANIFEST).filter(
            (t) => !missingTables.includes(t),
        );
        console.log(
            `[migration-integrity] OK — ${tablesChecked.length}/${Object.keys(MANIFEST).length} tables verified, no column drift`,
        );
        process.exit(0);

    } catch (err: any) {
        console.error('[migration-integrity] DB connection/query failed:', err?.message ?? err);
        process.exit(2);
    } finally {
        client?.release();
        await pool.end().catch(() => { });
    }
}

main();
