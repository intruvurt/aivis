/**
 * consolidateBackfill.ts — scoped, reachability-based multi-source backfill.
 *
 * DATABASE_URL (acela) was seeded from the source-of-truth (supabase). This tool
 * backfills ONLY the genuinely-new data from the three older snapshots
 * (zephyr, neon-ancient, neon-fancy), scoped to avoid duplicating history.
 *
 * Why "scoped": child tables (citation_ledger, scan_queries, audit_score_citation_refs,
 * graph_*) use per-scan surrogate UUIDs, so the same logical row has a different
 * UUID in each snapshot and can't be deduped by PK. Bulk-copying them would
 * duplicate history for audits that already exist in acela. Instead we copy only
 * rows REACHABLE (via FK chains) from a "new root":
 *   - new users  (email not already in acela), and
 *   - new audits  (audit id not already in acela).
 * Everything owned by an already-present audit/user is left alone.
 *
 * Identity safety: users dedupe by lower(email), not UUID. Divergent-UUID users
 * are remapped (source uuid -> canonical acela uuid) on every user-FK column, so
 * their genuinely-new audits attach to the existing canonical account. All inserts
 * are ON CONFLICT (pk) DO NOTHING — dest rows are never overwritten.
 *
 * Usage (from server/):
 *   tsx tools/consolidateBackfill.ts          # DRY RUN
 *   tsx tools/consolidateBackfill.ts --exec   # writes
 */
import 'dotenv/config';
import pg from 'pg';
const { Pool } = pg;
const DRY_RUN = !process.argv.includes('--exec');
const DEST_URL = process.env.DATABASE_URL?.trim();
if (!DEST_URL) {
    console.error('DATABASE_URL (dest) not set');
    process.exit(1);
}
const SOURCES = [
    { name: 'zephyr', url: process.env.ZEPHYR_DATABASE_URL?.trim() },
    { name: 'neon-ancient', url: process.env.SOURCE_DATABASE_URL?.trim() },
    { name: 'neon-fancy', url: process.env.OLD_DATABASE_URL?.trim() },
];
const ssl = { rejectUnauthorized: false };
const dest = new Pool({ connectionString: DEST_URL, max: 4, ssl, connectionTimeoutMillis: 20_000, statement_timeout: 120_000 });
// Stable entities (PK-dedupable, not per-scan surrogates): copied in full so
// audits' workspace_id/organization_id FKs resolve. NOT registered as scope
// roots — they exist for FK resolution only, and must not broaden child scope.
const ROOT_FULL = new Set(['organizations', 'workspaces']);
// Unsalvageable: these reference cite_ledger / per-scan graph rows we deliberately
// don't copy (non-dedupable surrogate UUIDs), so every insert FK-fails. Skip them
// rather than spray FK-violation warnings; the evidence is reconstructable.
const SKIP_TABLES = new Set(['audit_score_citation_refs', 'graph_edges', 'graph_community_membership']);
async function listTables(p) {
    return (await p.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`)).rows.map((r) => r.tablename);
}
async function columns(p, t) {
    return (await p.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [t])).rows.map((r) => r.column_name);
}
async function primaryKey(p, t) {
    return (await p.query(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
     WHERE i.indrelid=$1::regclass AND i.indisprimary ORDER BY array_position(i.indkey, a.attnum)`, [t])).rows.map((r) => r.attname);
}
/** All FK edges in dest: child table -> [{col, parentTable, parentCol}]. */
async function fkGraph(p) {
    const { rows } = await p.query(`
    SELECT tc.table_name AS child, kcu.column_name AS col, ccu.table_name AS parent, ccu.column_name AS pcol
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name=kcu.constraint_name AND tc.table_schema=kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name=ccu.constraint_name AND tc.table_schema=ccu.table_schema
    WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public'`);
    const m = new Map();
    for (const r of rows) {
        if (r.child === r.parent)
            continue; // ignore self-refs for ordering/scoping
        if (!m.has(r.child))
            m.set(r.child, []);
        m.get(r.child).push({ col: r.col, parentTable: r.parent, parentCol: r.pcol });
    }
    return m;
}
/** Topological order (parents before children); leftovers appended. */
function topoOrder(tables, fks) {
    const set = new Set(tables);
    const deps = new Map();
    for (const t of tables)
        deps.set(t, new Set((fks.get(t) || []).map((f) => f.parentTable).filter((p) => set.has(p) && p !== t)));
    const out = [];
    const done = new Set();
    let progress = true;
    while (out.length < tables.length && progress) {
        progress = false;
        for (const t of tables) {
            if (done.has(t))
                continue;
            if ([...deps.get(t)].every((d) => done.has(d))) {
                out.push(t);
                done.add(t);
                progress = true;
            }
        }
    }
    for (const t of tables)
        if (!done.has(t))
            out.push(t); // cycle leftovers
    return out;
}
async function main() {
    console.log(`\n${'='.repeat(60)}\n  AiVIS scoped consolidation backfill — ${DRY_RUN ? 'DRY RUN' : 'EXECUTING'}\n${'='.repeat(60)}`);
    const destTables = await listTables(dest);
    const destSet = new Set(destTables);
    const fks = await fkGraph(dest);
    const order = topoOrder(destTables, fks);
    const canon = new Map((await dest.query(`SELECT lower(email) e, id::text id FROM users WHERE email IS NOT NULL`)).rows.map((r) => [r.e, r.id]));
    const destAuditIds = new Set((await dest.query(`SELECT id::text id FROM audits`)).rows.map((r) => r.id));
    let grandIns = 0;
    for (const src of SOURCES) {
        if (!src.url) {
            console.log(`\n### ${src.name}: (no URL)`);
            continue;
        }
        const sp = new Pool({ connectionString: src.url, max: 4, ssl, connectionTimeoutMillis: 20_000, statement_timeout: 120_000 });
        try {
            console.log(`\n### ${src.name}`);
            // ── user crosswalk + new-user inserts ───────────────────────────────────
            const srcUsers = (await sp.query(`SELECT id::text id, lower(email) email FROM users`)).rows;
            const remap = new Map();
            const newUserIds = new Set();
            const destUserCols = new Set(await columns(dest, 'users'));
            const commonUserCols = (await columns(sp, 'users')).filter((c) => destUserCols.has(c));
            for (const u of srcUsers) {
                const cid = u.email ? canon.get(u.email) : undefined;
                if (cid)
                    remap.set(u.id, cid);
                else {
                    remap.set(u.id, u.id);
                    newUserIds.add(u.id);
                    if (u.email)
                        canon.set(u.email, u.id);
                    if (!DRY_RUN) {
                        const row = (await sp.query(`SELECT ${commonUserCols.map((c) => `"${c}"`).join(',')} FROM users WHERE id=$1`, [u.id])).rows[0];
                        const vals = commonUserCols.map((c) => row[c]);
                        const ph = vals.map((_, i) => `$${i + 1}`).join(',');
                        await dest.query(`INSERT INTO users (${commonUserCols.map((c) => `"${c}"`).join(',')}) VALUES (${ph}) ON CONFLICT (id) DO NOTHING`, vals);
                    }
                }
            }
            const divergent = [...remap.entries()].filter(([s, c]) => s !== c).length;
            // ── scope roots: new users + new audits ─────────────────────────────────
            const accepted = new Map(); // table -> accepted (post-remap) pk ids
            accepted.set('users', new Set(newUserIds));
            const srcAuditIds = (await sp.query(`SELECT id::text id FROM audits`)).rows.map((r) => r.id);
            const newAuditIds = new Set(srcAuditIds.filter((id) => !destAuditIds.has(id)));
            console.log(`  users: ${srcUsers.length} src | ${newUserIds.size} new | ${divergent} divergent remapped | new audits: ${newAuditIds.size}`);
            const srcTables = new Set(await listTables(sp));
            for (const t of order) {
                if (!srcTables.has(t))
                    continue;
                if (SKIP_TABLES.has(t))
                    continue;
                const sCols = await columns(sp, t);
                const dCols = new Set(await columns(dest, t));
                const cols = sCols.filter((c) => dCols.has(c));
                const pk = await primaryKey(dest, t);
                if (!cols.length || pk.length < 1)
                    continue;
                const single = pk.length === 1 ? pk[0] : null; // only single-col PKs seed downstream chaining
                const pkColsList = pk.map((c) => `"${c}"`).join(',');
                const keyOf = (row) => pk.map((c) => String(row[c])).join('');
                const tableFks = (fks.get(t) || []).filter((f) => cols.includes(f.col));
                const userFkCols = tableFks.filter((f) => f.parentTable === 'users').map((f) => f.col);
                // Which FK columns can bring a row into scope (parent is a scoped table)?
                const scopingFks = tableFks.filter((f) => accepted.has(f.parentTable) || f.parentTable === 'audits' || f.parentTable === 'users');
                const isRoot = t === 'audits' || t === 'users' || ROOT_FULL.has(t);
                if (!isRoot && scopingFks.length === 0)
                    continue; // not reachable from any new root
                const colList = cols.map((c) => `"${c}"`).join(',');
                const rows = (await sp.query(`SELECT ${colList} FROM "${t}"`)).rows;
                if (!rows.length)
                    continue;
                const destPk = new Set((await dest.query(`SELECT ${pkColsList} FROM "${t}"`)).rows.map(keyOf));
                const acc = new Set();
                let ins = 0;
                for (const row of rows) {
                    for (const uc of userFkCols) {
                        const v = row[uc];
                        if (v != null && remap.has(String(v)))
                            row[uc] = remap.get(String(v));
                    }
                    // in-scope? (computed AFTER user remap so remapped PKs/keys are correct)
                    let inScope = false;
                    if (t === 'users')
                        inScope = single ? newUserIds.has(String(row[single])) : false;
                    else if (t === 'audits')
                        inScope = single ? newAuditIds.has(String(row[single])) : false;
                    else if (ROOT_FULL.has(t))
                        inScope = true; // copy all stable entities (PK-dedup skips existing)
                    else
                        inScope = scopingFks.some((f) => {
                            const v = row[f.col];
                            if (v == null)
                                return false;
                            const sv = String(v);
                            if (f.parentTable === 'audits')
                                return newAuditIds.has(sv);
                            if (f.parentTable === 'users')
                                return newUserIds.has(sv);
                            return accepted.get(f.parentTable)?.has(sv) ?? false;
                        });
                    if (!inScope)
                        continue;
                    if (single)
                        acc.add(String(row[single]));
                    if (destPk.has(keyOf(row)))
                        continue; // already present
                    if (!DRY_RUN) {
                        const vals = cols.map((c) => row[c]);
                        const ph = vals.map((_, i) => `$${i + 1}`).join(',');
                        try {
                            const r = await dest.query(`INSERT INTO "${t}" (${colList}) VALUES (${ph}) ON CONFLICT (${pkColsList}) DO NOTHING`, vals);
                            if (r.rowCount)
                                ins++;
                        }
                        catch (e) {
                            console.log(`    warn ${t}: ${String(e.message).slice(0, 90)}`);
                        }
                    }
                    else
                        ins++;
                }
                // ROOT_FULL tables exist for FK resolution only — do NOT register them as
                // accepted parents, or workspace-scoped child tables would broaden scope.
                if (single && acc.size && !ROOT_FULL.has(t))
                    accepted.set(t, new Set([...(accepted.get(t) || []), ...acc]));
                if (ins > 0) {
                    console.log(`  ${DRY_RUN ? 'would copy' : 'copied'} ${t}: ${ins}${userFkCols.length ? ` (remap:${userFkCols.join(',')})` : ''}`);
                    grandIns += ins;
                }
            }
        }
        catch (e) {
            console.log(`  ${src.name} FAILED: ${String(e.message).slice(0, 140)}`);
        }
        finally {
            await sp.end().catch(() => { });
        }
    }
    console.log(`\n${'='.repeat(60)}\n  Total rows ${DRY_RUN ? 'to insert' : 'inserted'}: ${grandIns}\n  ${DRY_RUN ? 'Run with --exec to write.' : 'Done.'}\n${'='.repeat(60)}`);
    await dest.end();
}
main().catch((e) => { console.error('Fatal:', e); process.exit(1); });
//# sourceMappingURL=consolidateBackfill.js.map