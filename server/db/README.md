# Database Schema Source of Truth

Canonical schema is defined via additive migration files in `server/db/migrations/` and `server/src/migrations/`.

Do not add `server/db/schema.sql` back.

Why:
- It drifted from active graph schema (`scans.workspace_id`, claims workspace backfills, and indexes).
- Runtime migration bootstrap and CI schema validation are wired to migration-based schema paths.
- Reintroducing a standalone snapshot file risks partial/legacy table definitions in operations and tooling.
