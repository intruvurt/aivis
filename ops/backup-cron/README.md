# Nightly database backup (Railway cron service)

Railway's built-in backups need the Pro plan, so production is backed up by a
small cron service instead. Each night it runs `pg_dump --format=custom` against
Postgres-WVe9, checks that `pg_restore --list` reads the dump back, uploads the
dump and its `.sha256` to the Railway bucket `S33S_store` under `postgres/`, and
deletes objects older than 14 days. A failed step exits non-zero, so the run shows
as failed in Railway.

## Service settings
- Source: this repo, Dockerfile `ops/backup-cron/Dockerfile` (build arg `PG_MAJOR` = server major version)
- Cron schedule: `15 7 * * *` (07:15 UTC, 2:15 AM New York)
- Restart policy: never (a cron run should not loop)
- Variables (reference variables, no pasted secrets):
  - `BACKUP_DATABASE_URL` = Postgres-WVe9's direct URL (not PgBouncer)
  - `BACKUP_S3_BUCKET`, `BACKUP_S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION` = the S33S_store bucket's credentials
  - optional `BACKUP_RETENTION_DAYS` (default 14), `BACKUP_PREFIX` (default `postgres/`)

## Restore
1. Download the dump and its `.sha256`, then run `sha256sum -c aivis_<ts>.dump.sha256`.
2. Restore into a new, empty database first, never straight over production:
   `pg_restore --no-owner --dbname "$TARGET_URL" aivis_<ts>.dump`
3. Point the app at it only after checking row counts.

The bucket lives on Railway. For protection against losing the Railway account itself,
copy a dump off Railway now and then (for example to the owner's PC).
