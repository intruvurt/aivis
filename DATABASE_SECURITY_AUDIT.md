# Database Security Audit

This document outlines checks and requirements for tenant isolation, RLS, and indexing for AiVIS production Postgres.

## Goals

- Ensure tenant-owned tables include tenant scoping columns
- Confirm RLS and policies where applicable
- Verify service role bypass and documented exceptions
- Ensure indexes exist for join/filter columns

## Tenant-owned table requirements

Every tenant-owned table must include at least one of the following scoping columns:

- `workspace_id`
- `tenant_id`
- `created_by` (as a secondary project-level audit)

If none are present, the table must be documented with the reason and an alternative isolation strategy.

## Checks (SQL)

1. Find tables containing `workspace_id`:

```sql
SELECT table_schema, table_name
FROM information_schema.columns
WHERE column_name = 'workspace_id';
```

2. Find tables missing tenant scoping (heuristic):

```sql
SELECT table_schema, table_name
FROM information_schema.tables t
WHERE t.table_type='BASE TABLE'
AND t.table_schema NOT IN ('pg_catalog','information_schema')
AND NOT EXISTS (
  SELECT 1 FROM information_schema.columns c
  WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name
  AND c.column_name IN ('workspace_id','tenant_id')
);
```

3. Check for RLS policies enabled:

```sql
SELECT schemaname, relname, relrowsecurity
FROM pg_stat_user_tables
WHERE relrowsecurity = true;
```

4. Index coverage for tenant filters (example):

```sql
SELECT indexname, indexdef FROM pg_indexes WHERE indexdef ILIKE '%(workspace_id)%' OR indexdef ILIKE '%(tenant_id)%';
```

## Operational Rules

- RLS may be used but must be documented and tested; default is application-level WHERE clauses
- Service-role DB credentials must be isolated; avoid embedding in client code
- Migration process must include preflight that verifies tenant constraints are not dropped

## Acceptance Criteria

- All critical tenant tables contain `workspace_id` or `tenant_id`
- At least one index exists for tenant-scoped queries per table
- RLS policies either enabled and tested or a documented app-level isolation strategy exists
