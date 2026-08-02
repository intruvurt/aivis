import 'dotenv/config';

import type { QueryResultRow } from 'pg';
import { getPool } from '../src/services/postgresql.js';

type DriftCheck = {
    id: string;
    description: string;
    countSql: string;
    sampleSql: string;
};

type DriftResult = {
    id: string;
    description: string;
    violations: number;
    sampleRows: QueryResultRow[];
};

function readArgValue(name: string): string | null {
    const arg = process.argv.find((entry) => entry.startsWith(`${name}=`));
    if (!arg) return null;
    const [, value] = arg.split('=');
    return typeof value === 'string' ? value : null;
}

function hasFlag(flag: string): boolean {
    return process.argv.includes(flag);
}

function printDbTarget(): void {
    const raw = String(process.env.DATABASE_URL || '').trim();
    console.log('[db:invariant-drift] Database target:');

    if (!raw) {
        console.log('[db:invariant-drift] host=(missing DATABASE_URL)');
        return;
    }

    try {
        const parsed = new URL(raw);
        const host = parsed.hostname || '(missing)';
        const port = parsed.port || '(default)';
        const database = parsed.pathname ? parsed.pathname.replace(/^\//, '') || '(missing)' : '(missing)';
        const user = parsed.username ? decodeURIComponent(parsed.username) : '(missing)';
        const password = parsed.password ? '********' : '(empty)';

        console.log(`[db:invariant-drift] host=${host}`);
        console.log(`[db:invariant-drift] port=${port}`);
        console.log(`[db:invariant-drift] database=${database}`);
        console.log(`[db:invariant-drift] user=${user}`);
        console.log(`[db:invariant-drift] password=${password}`);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.log(`[db:invariant-drift] target-parse-error=${message}`);
    }
}

function parseSampleLimit(): number {
    const raw = readArgValue('--sample-limit');
    if (!raw) return 25;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return 25;
    return Math.min(parsed, 500);
}

const driftChecks: DriftCheck[] = [
    {
        id: 'score-snapshot-owner-workspace-mismatch',
        description: 'audit_score_snapshots owner/workspace must match audits',
        countSql: `
      SELECT COUNT(*)::bigint AS count
      FROM audit_score_snapshots s
      LEFT JOIN audits a ON a.id = s.audit_id
      WHERE a.id IS NULL
         OR s.user_id IS DISTINCT FROM a.user_id
         OR s.workspace_id IS DISTINCT FROM a.workspace_id
    `,
        sampleSql: `
      SELECT
        s.audit_id,
        s.user_id AS snapshot_user_id,
        s.workspace_id AS snapshot_workspace_id,
        a.user_id AS audit_user_id,
        a.workspace_id AS audit_workspace_id,
        s.created_at
      FROM audit_score_snapshots s
      LEFT JOIN audits a ON a.id = s.audit_id
      WHERE a.id IS NULL
         OR s.user_id IS DISTINCT FROM a.user_id
         OR s.workspace_id IS DISTINCT FROM a.workspace_id
      ORDER BY s.created_at DESC
      LIMIT $1
    `,
    },
    {
        id: 'score-citation-lineage-mismatch',
        description: 'audit_score_citation_refs must resolve to same audit lineage through citation_ledger -> scan_runs',
        countSql: `
      SELECT COUNT(*)::bigint AS count
      FROM audit_score_citation_refs r
      LEFT JOIN citation_ledger cl ON cl.id = r.cite_ledger_id
      LEFT JOIN scan_runs sr ON sr.id = cl.scan_id
      WHERE cl.id IS NULL
         OR sr.id IS NULL
         OR NOT (sr.audit_id = r.audit_id OR sr.id = r.audit_id)
    `,
        sampleSql: `
      SELECT
        r.audit_id,
        r.layer,
        r.cite_ledger_id,
        cl.scan_id,
        sr.audit_id AS scan_run_audit_id,
        r.created_at
      FROM audit_score_citation_refs r
      LEFT JOIN citation_ledger cl ON cl.id = r.cite_ledger_id
      LEFT JOIN scan_runs sr ON sr.id = cl.scan_id
      WHERE cl.id IS NULL
         OR sr.id IS NULL
         OR NOT (sr.audit_id = r.audit_id OR sr.id = r.audit_id)
      ORDER BY r.created_at DESC
      LIMIT $1
    `,
    },
    {
        id: 'dataset-visibility-owner-mismatch',
        description: 'dataset_visibility.user_id must match dataset_entries.user_id',
        countSql: `
      SELECT COUNT(*)::bigint AS count
      FROM dataset_visibility v
      LEFT JOIN dataset_entries d ON d.id = v.dataset_entry_id
      WHERE d.id IS NULL
         OR v.user_id IS DISTINCT FROM d.user_id
    `,
        sampleSql: `
      SELECT
        v.id,
        v.dataset_entry_id,
        v.user_id AS visibility_user_id,
        d.user_id AS entry_user_id,
        v.last_seen
      FROM dataset_visibility v
      LEFT JOIN dataset_entries d ON d.id = v.dataset_entry_id
      WHERE d.id IS NULL
         OR v.user_id IS DISTINCT FROM d.user_id
      ORDER BY v.last_seen DESC
      LIMIT $1
    `,
    },
    {
        id: 'citation-results-duplicate-key',
        description: 'citation_results must be unique on (citation_test_id, query, platform)',
        countSql: `
      SELECT COUNT(*)::bigint AS count
      FROM (
        SELECT citation_test_id, query, platform
        FROM citation_results
        GROUP BY citation_test_id, query, platform
        HAVING COUNT(*) > 1
      ) dup
    `,
        sampleSql: `
      SELECT
        citation_test_id,
        query,
        platform,
        COUNT(*)::integer AS duplicate_count,
        MIN(created_at) AS first_seen,
        MAX(created_at) AS last_seen
      FROM citation_results
      GROUP BY citation_test_id, query, platform
      HAVING COUNT(*) > 1
      ORDER BY duplicate_count DESC, last_seen DESC
      LIMIT $1
    `,
    },
    {
        id: 'export-jobs-owner-workspace-mismatch',
        description: 'audit_export_jobs owner/workspace must match audits',
        countSql: `
      SELECT COUNT(*)::bigint AS count
      FROM audit_export_jobs e
      LEFT JOIN audits a ON a.id::text = e.audit_id
      WHERE a.id IS NULL
         OR e.user_id IS DISTINCT FROM a.user_id::text
         OR e.workspace_id IS DISTINCT FROM a.workspace_id::text
    `,
        sampleSql: `
      SELECT
        e.id,
        e.audit_id,
        e.user_id AS export_user_id,
        e.workspace_id AS export_workspace_id,
        a.user_id::text AS audit_user_id,
        a.workspace_id::text AS audit_workspace_id,
        e.created_at
      FROM audit_export_jobs e
      LEFT JOIN audits a ON a.id::text = e.audit_id
      WHERE a.id IS NULL
         OR e.user_id IS DISTINCT FROM a.user_id::text
         OR e.workspace_id IS DISTINCT FROM a.workspace_id::text
      ORDER BY e.created_at DESC
      LIMIT $1
    `,
    },
    {
        id: 'export-events-owner-workspace-mismatch',
        description: 'audit_export_events owner/workspace must match audits',
        countSql: `
      SELECT COUNT(*)::bigint AS count
      FROM audit_export_events e
      LEFT JOIN audits a ON a.id::text = e.audit_id
      WHERE a.id IS NULL
         OR e.user_id IS DISTINCT FROM a.user_id::text
         OR e.workspace_id IS DISTINCT FROM a.workspace_id::text
    `,
        sampleSql: `
      SELECT
        e.id,
        e.audit_id,
        e.user_id AS export_user_id,
        e.workspace_id AS export_workspace_id,
        a.user_id::text AS audit_user_id,
        a.workspace_id::text AS audit_workspace_id,
        e.created_at
      FROM audit_export_events e
      LEFT JOIN audits a ON a.id::text = e.audit_id
      WHERE a.id IS NULL
         OR e.user_id IS DISTINCT FROM a.user_id::text
         OR e.workspace_id IS DISTINCT FROM a.workspace_id::text
      ORDER BY e.created_at DESC
      LIMIT $1
    `,
    },
];

async function runCheck(check: DriftCheck, sampleLimit: number): Promise<DriftResult> {
    const pool = getPool();
    const countRes = await pool.query<{ count: string }>(check.countSql);
    const violations = Number.parseInt(countRes.rows[0]?.count || '0', 10);
    const sampleRes = violations > 0
        ? await pool.query(check.sampleSql, [sampleLimit])
        : { rows: [] as QueryResultRow[] };

    return {
        id: check.id,
        description: check.description,
        violations: Number.isFinite(violations) ? violations : 0,
        sampleRows: sampleRes.rows,
    };
}

async function main(): Promise<void> {
    const sampleLimit = parseSampleLimit();
    const reportOnly = hasFlag('--report-only');
    const showDbTarget = hasFlag('--show-db-target');

    if (showDbTarget) {
        printDbTarget();
    }

    let results: DriftResult[];
    try {
        results = [];
        for (const check of driftChecks) {
            // Keep execution sequential to make failure location unambiguous.
            results.push(await runCheck(check, sampleLimit));
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[db:invariant-drift] FAIL: ${message}`);
        process.exit(1);
        return;
    }

    const totalViolations = results.reduce((sum, result) => sum + result.violations, 0);

    console.log('[db:invariant-drift] Read-only pre-validation drift report');
    console.log(`[db:invariant-drift] checks=${results.length} sampleLimit=${sampleLimit} totalViolations=${totalViolations}`);

    for (const result of results) {
        console.log(`\n[db:invariant-drift] ${result.id}`);
        console.log(`[db:invariant-drift] description=${result.description}`);
        console.log(`[db:invariant-drift] violations=${result.violations}`);
        if (result.violations > 0) {
            console.log(`[db:invariant-drift] sampleRows=${JSON.stringify(result.sampleRows, null, 2)}`);
        }
    }

    if (totalViolations > 0 && !reportOnly) {
        console.error('[db:invariant-drift] FAIL: integrity drift detected; clean rows before VALIDATE CONSTRAINT');
        process.exit(2);
        return;
    }

    if (totalViolations > 0) {
        console.warn('[db:invariant-drift] WARN: drift detected (report-only mode)');
    } else {
        console.log('[db:invariant-drift] PASS: no historical drift detected for probed invariants');
    }
}

main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[db:invariant-drift] FAIL: ${message}`);
    process.exit(1);
});
