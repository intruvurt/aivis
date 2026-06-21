# Workspace RLS Enforcement — Runbook

Tenant isolation on AiVIS is enforced today by **application-level `WHERE` clauses**.
Postgres Row-Level Security is structurally enabled but the policies are `USING(true)`
no-ops, so there is no defense-in-depth: a single missing `WHERE` clause would leak
across tenants.

`enforceWorkspaceRlsPolicies()` (`server/src/services/postgresql.ts`) installs real
workspace-scoped RLS. It is **off by default** and **safe by construction** — see the
function doc comment for the four guarantees (bypass-default, column-aware, no
forced-but-policyless window, per-table isolation).

> **Verified:** the policy DDL below was run against real PostgreSQL 16 — all checks
> pass (T1 legacy=4 rows, T2/T4 tenant-scoped visibility, T3/T5 zero cross-tenant
> leakage, T6 the engine rejects the cross-workspace insert). Re-run it on your
> staging DB before enabling in production.

> **Prerequisite — the app's DB role must NOT be a superuser or have BYPASSRLS.**
> PostgreSQL silently skips RLS for those roles even with FORCE enabled, so the
> policies would have no effect. Confirm with:
> `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;`
> Both must be `f`. Managed Postgres (Railway/Supabase/RDS) usually gives the app a
> normal role, but verify — if it's a superuser, create and connect as a dedicated
> non-superuser app role before enabling enforcement.

## Why the previous RLS attempt was inert

- The Phase 5d policies key off an `app.tenant_id` GUC and a `tenant_id` **column**,
  but the app's tenancy unit is `workspace_id` and core tables (`audits`,
  `fixpack_status`, …) have no `tenant_id` column → `CREATE POLICY` fails on the
  missing column, so the policy never applied.
- They call `current_setting('app.tenant_id')` **without** the `missing_ok` flag, so
  an unset GUC raises instead of returning null.
- `withTenantConnection` sets `app.current_workspace_id`, not `app.tenant_id` — a GUC
  mismatch with those dead policies.

The new function fixes all three: `workspace_id` column, `current_setting(…, true)`,
and the `app.current_workspace_id` GUC that `withTenantConnection` already sets.

## Rollout

1. **Stage.** Bring up a staging DB (or the Docker throwaway below) and run the
   verification script. All six checks must pass.
2. **Enable on staging.** Set `TENANT_RLS_ENFORCE=true`; the post-migration hook runs
   `enforceWorkspaceRlsPolicies()` on boot. Exercise the app; confirm normal reads
   still work (legacy paths bypass) and that any path migrated onto
   `withTenantConnection` sees only its workspace's rows.
3. **Enable in production** by setting `TENANT_RLS_ENFORCE=true`. Because the policies
   are bypass-default, this does not change behavior for the ~439 legacy `pool.query`
   call sites — it only takes effect for queries routed through `withTenantConnection`.
4. **Migrate query paths** onto `withTenantConnection`/`tenantQuery` table-by-table.
   Each migrated path gains real isolation; everything else keeps working.

## Rollback

Drop the `*_ws_isolation` policies and recreate a permissive catch-all (or unset
`TENANT_RLS_ENFORCE` and `DROP POLICY` + `ALTER TABLE … NO FORCE ROW LEVEL SECURITY`).

## Verification script

```sql
-- Run on a STAGING database. Reproduces the exact DDL enforceWorkspaceRlsPolicies()
-- emits and proves: T1 legacy=all-rows (non-breaking), T2/T4 tenant-scoped
-- visibility, T3/T5 zero cross-tenant leakage, T6 WITH CHECK blocks cross-workspace
-- writes (T6 is expected to raise an error).
--
--   docker run --rm -d --name rlstest -e POSTGRES_PASSWORD=test postgres:16
--   docker exec -i rlstest psql -U postgres -v ON_ERROR_STOP=0 <<'SQL'
--   ...paste the block below...
--   SQL

-- Non-superuser app role: RLS does NOT apply to superusers, even with FORCE.
DROP ROLE IF EXISTS app_user;
CREATE ROLE app_user NOSUPERUSER LOGIN PASSWORD 'x';

DROP TABLE IF EXISTS audits;
CREATE TABLE audits (id serial PRIMARY KEY, workspace_id uuid, label text);
INSERT INTO audits (workspace_id, label) VALUES
  ('11111111-1111-1111-1111-111111111111', 'A-row-1'),
  ('11111111-1111-1111-1111-111111111111', 'A-row-2'),
  ('22222222-2222-2222-2222-222222222222', 'B-row-1'),
  (NULL, 'global-row');

GRANT SELECT, INSERT, UPDATE, DELETE ON audits TO app_user;
GRANT USAGE, SELECT ON SEQUENCE audits_id_seq TO app_user;

-- Legacy permissive catch-all (what the function replaces with real isolation).
ALTER TABLE audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE audits FORCE ROW LEVEL SECURITY;
CREATE POLICY app_service_all ON audits AS PERMISSIVE FOR ALL TO PUBLIC USING (true) WITH CHECK (true);

-- ── Exact DDL emitted by enforceWorkspaceRlsPolicies() ───────────────────────
ALTER TABLE public."audits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."audits" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "audits_ws_isolation" ON public."audits";
CREATE POLICY "audits_ws_isolation" ON public."audits" AS PERMISSIVE FOR ALL TO PUBLIC
  USING (
    COALESCE(current_setting('app.bypass_rls', true), 'true')::boolean = true
    OR workspace_id IS NULL
    OR workspace_id::text = current_setting('app.current_workspace_id', true)
  )
  WITH CHECK (
    COALESCE(current_setting('app.bypass_rls', true), 'true')::boolean = true
    OR workspace_id IS NULL
    OR workspace_id::text = current_setting('app.current_workspace_id', true)
  );
DROP POLICY IF EXISTS app_service_all ON public."audits";

-- ── Tests as the non-superuser app role ──────────────────────────────────────
SET ROLE app_user;

SELECT 'T1 legacy/no-guc (expect 4)' AS test, count(*) AS rows FROM audits;

SELECT set_config('app.bypass_rls', 'false', false);
SELECT set_config('app.current_workspace_id', '11111111-1111-1111-1111-111111111111', false);
SELECT 'T2 workspace-A visible (expect 3)' AS test, count(*) AS rows FROM audits;
SELECT 'T3 workspace-B leakage under A (expect 0)' AS test, count(*) AS rows FROM audits WHERE label LIKE 'B-%';

SELECT set_config('app.current_workspace_id', '22222222-2222-2222-2222-222222222222', false);
SELECT 'T4 workspace-B visible (expect 2)' AS test, count(*) AS rows FROM audits;
SELECT 'T5 workspace-A leakage under B (expect 0)' AS test, count(*) AS rows FROM audits WHERE label LIKE 'A-%';

SELECT set_config('app.current_workspace_id', '11111111-1111-1111-1111-111111111111', false);
-- T6: cross-workspace INSERT under workspace A must raise an error.
INSERT INTO audits (workspace_id, label) VALUES ('22222222-2222-2222-2222-222222222222', 'A-forges-B');
```
