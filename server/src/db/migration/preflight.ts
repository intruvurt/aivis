import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { Client } from 'pg'

async function main() {
    // Use DATABASE_DIRECT_URL for migrations (bypasses PgBouncer pooling)
    // Fall back to DATABASE_URL if DIRECT_URL is not configured
    const DATABASE_URL = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL
    if (!DATABASE_URL) {
        console.error('DATABASE_DIRECT_URL or DATABASE_URL required')
        process.exit(2)
    }

    const client = new Client({ connectionString: DATABASE_URL })
    try {
        await client.connect()
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        console.error('Cannot connect to database:', message)
        process.exit(3)
    }

    console.log('Database reachable')

    // Check for migration table presence and detect pending migrations
    const migrationTablesRes = await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('migrations','knex_migrations','schema_migrations')`)
    const migrationTables = migrationTablesRes.rows.map((r) => r.table_name)
    if (migrationTables.length === 0) {
        console.warn('No migrations table detected (migrations/knex_migrations/schema_migrations)')
    } else {
        console.log('Migration table detected:', migrationTables.join(', '))
    }

    // Count migration SQL files in server/db/migration
    const migrationsDir = path.resolve(__dirname, '../../../db/migration')
    let sqlFilesCount = 0
    try {
        const files = fs.readdirSync(migrationsDir)
        sqlFilesCount = files.filter((f) => f.endsWith('.sql')).length
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        console.warn('Could not read migration directory:', message)
    }

    let appliedCount = 0
    if (migrationTables.length > 0) {
        // try counting rows in the first detected migration table
        try {
            const cnt = await client.query(`SELECT count(*)::int as c FROM ${migrationTables[0]}`)
            appliedCount = cnt.rows[0].c
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e)
            console.warn('Could not read migration table rows:', message)
        }
    }

    const pendingMigrations = sqlFilesCount > appliedCount

    // Check for recent backup in server/db/backups
    const backupDir = path.resolve(__dirname, '../../../db/backups')
    let hasRecentBackup = false
    try {
        const files = fs.readdirSync(backupDir).map((f) => path.join(backupDir, f))
        const dumps = files.filter((f) => fs.statSync(f).isFile())
        if (dumps.length > 0) {
            const latest = dumps.map((f) => ({ f, m: fs.statSync(f).mtime.getTime() })).sort((a, b) => b.m - a.m)[0]
            const ageMs = Date.now() - latest.m
            const ageHours = ageMs / (1000 * 60 * 60)
            const latestUtc = new Date(latest.m).toISOString().replace(/T/, ' ').replace(/Z$/, ' UTC')
            console.log(`Latest backup: ${latest.f} (${ageHours.toFixed(1)} hours old) — ${latestUtc}`)
            if (ageHours <= 24) hasRecentBackup = true
        }
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        console.warn('Could not inspect backups directory:', message)
    }

    // As an alternative to local filesystem, check backup_audit_log table if present
    try {
        const t = await client.query(`SELECT to_regclass('public.backup_audit_log') as tbl`)
        if (t.rows && t.rows[0] && t.rows[0].tbl) {
            const res2 = await client.query(`SELECT storage_location, checksum, created_at FROM backup_audit_log WHERE status='verified' ORDER BY created_at DESC LIMIT 1`)
            if (res2.rows.length > 0) {
                const latest = res2.rows[0]
                const created = new Date(latest.created_at).getTime()
                const ageHours = (Date.now() - created) / (1000 * 60 * 60)
                console.log(`Latest verified backup (ledger): ${latest.storage_location} — ${ageHours.toFixed(1)} hours old`)
                if (ageHours <= 24) hasRecentBackup = true
            }
        }
    } catch (e) {
        // non-fatal
    }

    if (!hasRecentBackup) {
        console.error('\nBLOCKED\n')
        console.error('Database migration requires backup.')
        console.error('\nLatest verified backup:')
        console.error('  (none found within 24 hours)')
        console.error('\nMaximum age:')
        console.error('  24 hours')
        console.error('\nAction:')
        console.error('  Run server/db/backup/create-backup.sh first.')
        await client.end()
        process.exit(4)
    }

    if (pendingMigrations) {
        console.warn('Pending migrations detected: SQL files present but not applied to DB')
    }

    console.log('Preflight checks passed')
    await client.end()
    process.exit(0)
}

main().catch((e: unknown) => {
    const message = e instanceof Error ? e.message : String(e)
    console.error(message)
    process.exit(10)
})
