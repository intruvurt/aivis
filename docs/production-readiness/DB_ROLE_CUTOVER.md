# Cutover: run the app as a least-privilege database role

**Why (PR-P2-12):** on 2026-12-15 the owner confirmed that production connects as a Postgres superuser
(`rolsuper = true`, `rolbypassrls = true`). Row-level security therefore does nothing, and any SQL injection
would run with full server powers (`COPY … PROGRAM`, `pg_read_file`, `ALTER SYSTEM`, other databases).

**What changes:** the app connects as a new role, `aivis_app`. That role:
- owns every application table, view, sequence, function and type in `public`
- keeps `BYPASSRLS`
- is not a superuser, cannot create databases or roles, and cannot replicate

App behaviour does not change. Tenant isolation is still enforced by application ownership checks (see
"Ownership model" below). Real RLS policies are a separate, later project.

**What it does not change:** extensions (`pgcrypto`, `vector`) stay owned by the superuser.

## Verified locally (2026-12-15, PG16 + pgvector)

| Check | Result |
|---|---|
| Script on a fully migrated DB | 312 objects re-owned. Afterwards no `public` relation is left owned by the superuser |
| Every patch statement re-run as `aivis_app` (patch versions cleared first) | `Schema patch complete: 572 applied, 0 skipped`, no `permission denied` or `must be owner`, `Database already initialized`, server listening. One known, non-permission failure: `inc050` rename collision (PR-P3-07) |
| Empty DB (superuser pre-created the extensions, then ran the script), then `ci:local test-server-db` as `aivis_app` | **1,241 passed, 0 failed**, 109 skipped |
| Password kept out of psql output | yes (`\o /dev/null` around `set_config`) |

## Steps (production)

1. **Back up** the Postgres service (Railway → Postgres → Backups), or confirm a recent automatic backup exists.
2. **Generate a password** of at least 24 characters. Store it only in Railway variables.
3. **Run the script as the current superuser** against the app database. Use the direct Postgres URL, not PgBouncer:
   ```bash
   psql "$SUPERUSER_DATABASE_URL" \
     -v app_role=aivis_app \
     -v app_password="$NEW_APP_PASSWORD" \
     -f server/db/roles/least_privilege_app_role.sql
   ```
   Expect `NOTICE: … object(s) now owned by aivis_app`, a role row with `rolsuper = f, rolbypassrls = t`, and an
   empty "still not owned" list.
4. **Point the app at the new role.** In the Lucent-Pictor_ioT service variables, change the user and password in
   `DATABASE_URL`, and in `DATABASE_DIRECT_URL` if it is set. `runMigrations()` uses the direct URL when present.
   If `DATABASE_URL` goes through PgBouncer, PgBouncer must also accept `aivis_app`: either update its upstream
   credentials or user list, or point the app straight at Postgres for this step.
5. **Redeploy** and read the boot log. You should see the following, and no `permission denied` or `must be owner` lines:
   - `Schema patch … already applied` (or `complete … 0 skipped`)
   - `Database already initialized`
   - `Server running`
6. **Confirm** from a psql session opened with the new URL:
   ```sql
   SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;
   -- expect: aivis_app | f | t
   ```
7. Run a free scan and open an existing report to confirm reads and writes.

**Rollback:** put the superuser credentials back in `DATABASE_URL` and `DATABASE_DIRECT_URL` and redeploy. A
superuser can still use objects owned by `aivis_app`, so nothing else needs undoing.

**After future manual changes:** if anyone creates tables as the superuser (for example a hand-run SQL file), re-run
the script. It is idempotent and re-owns anything new.

## Ownership model (what actually isolates tenants)

Isolation is enforced in application code. Every route that takes an audit, scan, report or workspace id must
check ownership, for example with:
- `userCanAccessAudit`
- `userCanAccessScan` / `filterRowsByScanAccess`
- workspace membership
- `public_report_links` tokens

The route ownership review that accompanies this change is recorded in REMEDIATION_PLAN.md (PR-P2-12).
