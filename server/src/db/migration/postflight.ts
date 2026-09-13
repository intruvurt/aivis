import { Client } from 'pg'

async function tableExists(client: Client, table: string) {
    const res = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
        [table]
    )
    return (res.rowCount ?? 0) > 0
}

async function columnExists(client: Client, table: string, column: string) {
    const res = await client.query(
        `SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2 LIMIT 1`,
        [table, column]
    )
    return (res.rowCount ?? 0) > 0
}

async function hasIndex(client: Client, table: string) {
    const res = await client.query(`SELECT count(*)::int as c FROM pg_indexes WHERE schemaname='public' AND tablename=$1`, [table])
    return res.rows[0].c > 0
}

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

    const requiredTables = ['users', 'audits', 'citation_ledger', 'subscriptions']
    console.log('Migration verification')
    let allOk = true
    for (const t of requiredTables) {
        const ok = await tableExists(client, t)
        const colOk = ok ? await columnExists(client, t, 'id') : false
        const idxOk = ok ? await hasIndex(client, t) : false
        console.log(`${t.padEnd(24)} ${ok ? 'OK' : 'MISSING'}  columns:id:${colOk ? 'OK' : 'MISSING'}  indexes:${idxOk ? 'OK' : 'MISSING'}`)
        if (!ok || !colOk || !idxOk) allOk = false
    }

    if (!allOk) {
        console.error('Migration verification failed')
        await client.end()
        process.exit(5)
    }

    // simple sanity queries
    try {
        await client.query('SELECT 1')
        console.log('\nSTATUS: READY')
        await client.end()
        process.exit(0)
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        console.error('Postflight queries failed:', message)
        await client.end()
        process.exit(6)
    }
}

main().catch((e: unknown) => {
    const message = e instanceof Error ? e.message : String(e)
    console.error(message)
    process.exit(10)
})
