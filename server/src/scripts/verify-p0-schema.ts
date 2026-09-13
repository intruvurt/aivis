#!/usr/bin/env node
/**
 * P0 Schema Verification Script
 * 
 * Confirms that the P0 migration has been applied to the production database.
 * Run this in production after deployment to verify schema changes are live.
 * 
 * Usage:
 *   npx ts-node server/src/scripts/verify-p0-schema.ts
 */

import { getPool } from '../services/postgresql.js';

const REQUIRED_COLUMNS = {
    public_report_links: ['snapshot_json'],
    audits: ['workspace_id', 'tier_at_analysis'],
};

async function main() {
    const pool = getPool();
    console.log('[P0] Verifying schema migrations...\n');

    let allPassed = true;

    for (const [tableName, columns] of Object.entries(REQUIRED_COLUMNS)) {
        console.log(`Checking table: ${tableName}`);

        for (const columnName of columns) {
            try {
                const { rows } = await pool.query(
                    `SELECT column_name, data_type, is_nullable
           FROM information_schema.columns
           WHERE table_name = $1 AND column_name = $2`,
                    [tableName, columnName]
                );

                if (rows.length === 0) {
                    console.log(`  ❌ MISSING: ${columnName}`);
                    allPassed = false;
                } else {
                    const { data_type, is_nullable } = rows[0];
                    console.log(`  ✅ EXISTS: ${columnName} (${data_type}, nullable=${is_nullable === 'YES'})`);
                }
            } catch (err: any) {
                console.log(`  ❌ ERROR querying ${columnName}: ${err.message}`);
                allPassed = false;
            }
        }
        console.log();
    }

    if (!allPassed) {
        console.error('[P0] Schema verification FAILED. Some columns are missing.');
        process.exit(1);
    }

    console.log('[P0] Schema verification PASSED. All required columns exist.');
    process.exit(0);
}

main().catch((err) => {
    console.error('[P0] Fatal error:', err);
    process.exit(1);
});
