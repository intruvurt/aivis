# Database Recovery - Backup & Restore

This directory contains scripts and helpers for backup, verification, and restore testing.

Scripts

- `backup/create-backup.sh` — create a timestamped PostgreSQL custom-format dump. Requires `DATABASE_URL`.
- `backup/verify-backup.sh` — validate a dump file and write a SHA256.
- `restore/restore-test.sh` — restore a dump into a temporary database, run verification queries, then drop it. DO NOT run against production.

Checks

- `src/db/migration/preflight.ts` — pre-migration checks (DB reachable, recent backup present).
- `src/db/migration/postflight.ts` — post-migration verification (required tables + basic queries).

Usage examples

Create backup:

```bash
export DATABASE_URL="postgresql://user:pass@host:5432/dbname"
bash server/db/backup/create-backup.sh
```

Verify backup file:

```bash
bash server/db/backup/verify-backup.sh server/db/backups/aivis_2026-07-16_0830.dump
```

Run a non-production restore test (requires `createdb`/`dropdb` privileges):

```bash
bash server/db/restore/restore-test.sh server/db/backups/aivis_2026-07-16_0830.dump
```

CI

- A GitHub Actions workflow `.github/workflows/db-preflight.yml` runs `npm --prefix server run db:preflight` on PRs.

# Database Schema Source of Truth

Canonical schema is defined via additive migration files in `server/db/migrations/` and `server/src/migrations/`.

Do not add `server/db/schema.sql` back.

Why:

- It drifted from active graph schema (`scans.workspace_id`, claims workspace backfills, and indexes).
- Runtime migration bootstrap and CI schema validation are wired to migration-based schema paths.
- Reintroducing a standalone snapshot file risks partial/legacy table definitions in operations and tooling.
