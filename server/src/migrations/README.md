# ⚠️ These `.sql` files are NOT executed — they are historical specs

**Source of truth for the production schema is `server/src/services/postgresql.ts`**
(`runMigrations()`), NOT the numbered `.sql` files in this directory or in
`server/src/db/migrations/`.

`runMigrations()` never reads or runs these files. The real schema is built from:

1. The big inline `CREATE TABLE IF NOT EXISTS …` block (fresh-database `else`
   branch), and
2. Hash-versioned **incremental patches** `inc026 … inc047` (the
   `coreTablesExist` branch), each guarded by `schema_patch_versions`.

The only references to `.sql` in `postgresql.ts` are the legacy-snapshot
blocklist (`assertLegacySnapshotRetired`) and comments.

## Why these files still exist

They are the original **design specs** that the application code was written
against. They are kept for historical/intent reference only. Do **not** assume a
table or column exists in production just because a `.sql` file here defines it.

## They cannot simply be auto-executed

Running them idempotently at boot would **break** prod, because the inline schema
deliberately diverges from these specs:

- `entities.id` is **TEXT** inline, but several `.sql` files declare UUID FKs to
  `entities(id)` (type-mismatch failure).
- Many `.sql` files use Supabase-style `auth.uid()` RLS policies; prod is
  self-managed Railway Postgres with **no `auth` schema**.

## If you add or change a table

When you author a new `NNN_*.sql` here, you **must** mirror it into
`postgresql.ts` as a new `incNNN` patch (or inline DDL), translating away any
`auth.*` RLS and matching the inline column types (e.g. TEXT entity ids). The
`.sql` file alone does nothing in production.

### Orphaned-table incidents this has caused

- `034_user_agent_deployments.sql` → `user_agents` / `agent_executions` were
  never created in prod; `userAgentService.ts`'s scheduler flooded logs with
  `relation "user_agents" does not exist` every ~15s. Fixed by `inc046`.
- `014_cloudflare_visibility_signals.sql` (`cloudflare_metrics`) and
  `019_graph_expansion_pipeline.sql` (`entity_relationships`, `content_pages`,
  `rss_events`) were referenced by live services but created nowhere. Fixed by
  `inc047`.

### Known non-mirrored tables that are intentionally left alone

These are defined in `.sql` files but have **no live code references**, so they
are deliberately not mirrored: `tier_config` (015), `stripe_webhook_events`
(013, superseded by `stripe_events`), `evidence_ledger_entries` / `benchmark_index`
(020), `ai_file_crawl_jobs` (028), `feature_overrides` (033). If you start
querying any of them, add an `inc` patch first.
