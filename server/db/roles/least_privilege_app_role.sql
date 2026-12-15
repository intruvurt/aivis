-- ─────────────────────────────────────────────────────────────────────────────
-- Least-privilege application role (REMEDIATION_PLAN PR-P2-12)
--
-- Production confirmed on 2026-12-15 that the app connects as a Postgres
-- SUPERUSER (rolsuper = true, rolbypassrls = true). This script creates a
-- dedicated login role that:
--   * is NOT a superuser, cannot create databases or roles, cannot replicate;
--   * keeps BYPASSRLS, so behaviour is unchanged: every table has FORCE ROW
--     LEVEL SECURITY with almost no policies, and tenant isolation is enforced
--     by application ownership checks, not by RLS;
--   * owns every application object in schema public, because runMigrations()
--     runs CREATE / ALTER TABLE / CREATE OR REPLACE FUNCTION on every boot.
--
-- What this removes: superuser-only powers an attacker would get through any
-- SQL injection (COPY ... PROGRAM, pg_read_file, ALTER SYSTEM, reading other
-- databases, creating roles).
--
-- Extensions (pgcrypto, vector) stay owned by the superuser. The app's
-- `CREATE EXTENSION IF NOT EXISTS` is a no-op when they already exist, and it
-- runs inside a savepoint, so it never blocks boot.
--
-- Run as the CURRENT superuser, connected to the application database:
--
--   psql "$SUPERUSER_DATABASE_URL" \
--     -v app_role=aivis_app \
--     -v app_password="$NEW_APP_PASSWORD" \
--     -f server/db/roles/least_privilege_app_role.sql
--
-- Idempotent: re-running updates the password and re-assigns any objects the
-- superuser created since (for example after a deploy that ran as superuser).
-- Rollback: point DATABASE_URL back at the superuser. A superuser can still
-- read and alter objects owned by the new role, so nothing else is needed.
-- ─────────────────────────────────────────────────────────────────────────────

\set ON_ERROR_STOP on

-- Keep the password out of psql output and logs.
\o /dev/null
SELECT set_config('aivis.app_role', :'app_role', false);
SELECT set_config('aivis.app_password', :'app_password', false);
\o

DO $$
DECLARE
  r   TEXT := current_setting('aivis.app_role');
  pw  TEXT := current_setting('aivis.app_password');
BEGIN
  IF r !~ '^[a-z_][a-z0-9_]{0,62}$' THEN
    RAISE EXCEPTION 'app_role must be a lowercase identifier, got %', r;
  END IF;
  IF length(coalesce(pw, '')) < 24 THEN
    RAISE EXCEPTION 'app_password must be at least 24 characters';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
    EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', r, pw);
  ELSE
    EXECUTE format('ALTER ROLE %I LOGIN PASSWORD %L', r, pw);
  END IF;
  EXECUTE format(
    'ALTER ROLE %I NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS INHERIT',
    r
  );

  EXECUTE format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO %I', current_database(), r);
  EXECUTE format('GRANT USAGE, CREATE ON SCHEMA public TO %I', r);
END
$$;

-- Hand every application object in schema public to the app role. Objects that
-- belong to an extension (deptype 'e') are skipped: they stay with the
-- extension owner.
DO $$
DECLARE
  r   TEXT := current_setting('aivis.app_role');
  obj RECORD;
  n   INTEGER := 0;
BEGIN
  -- Tables, partitioned tables, views, materialized views, sequences, foreign tables.
  -- Sequences owned by a table column follow their table, so they are skipped.
  FOR obj IN
    SELECT c.oid, c.relname, c.relkind
      FROM pg_class c
      JOIN pg_namespace ns ON ns.oid = c.relnamespace
     WHERE ns.nspname = 'public'
       AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
       AND pg_get_userbyid(c.relowner) <> r
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
       AND NOT (c.relkind = 'S' AND EXISTS (
             SELECT 1 FROM pg_depend d
              WHERE d.objid = c.oid AND d.classid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')))
  LOOP
    EXECUTE format(
      'ALTER %s public.%I OWNER TO %I',
      CASE obj.relkind
        WHEN 'v' THEN 'VIEW'
        WHEN 'm' THEN 'MATERIALIZED VIEW'
        WHEN 'S' THEN 'SEQUENCE'
        WHEN 'f' THEN 'FOREIGN TABLE'
        ELSE 'TABLE'
      END,
      obj.relname, r
    );
    n := n + 1;
  END LOOP;

  -- Functions and procedures (trigger functions included).
  FOR obj IN
    SELECT p.oid, p.prokind
      FROM pg_proc p
      JOIN pg_namespace ns ON ns.oid = p.pronamespace
     WHERE ns.nspname = 'public'
       AND pg_get_userbyid(p.proowner) <> r
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format(
      'ALTER %s %s OWNER TO %I',
      CASE obj.prokind WHEN 'p' THEN 'PROCEDURE' WHEN 'a' THEN 'AGGREGATE' ELSE 'FUNCTION' END,
      obj.oid::regprocedure, r
    );
    n := n + 1;
  END LOOP;

  -- Enum / composite / domain types the app created (not row types of tables).
  FOR obj IN
    SELECT t.oid
      FROM pg_type t
      JOIN pg_namespace ns ON ns.oid = t.typnamespace
     WHERE ns.nspname = 'public'
       AND t.typtype IN ('e', 'd', 'c')
       AND (t.typrelid = 0 OR (SELECT relkind FROM pg_class WHERE oid = t.typrelid) = 'c')
       AND pg_get_userbyid(t.typowner) <> r
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER TYPE %s OWNER TO %I', obj.oid::regtype, r);
    n := n + 1;
  END LOOP;

  RAISE NOTICE 'least_privilege_app_role: % object(s) now owned by %', n, r;
END
$$;

-- Report what the new role is.
SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication
  FROM pg_roles
 WHERE rolname = current_setting('aivis.app_role');

-- Anything in public still not owned by the app role (should be extension
-- objects only).
SELECT c.relname, c.relkind, pg_get_userbyid(c.relowner) AS owner
  FROM pg_class c
  JOIN pg_namespace ns ON ns.oid = c.relnamespace
 WHERE ns.nspname = 'public'
   AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
   AND pg_get_userbyid(c.relowner) <> current_setting('aivis.app_role');
