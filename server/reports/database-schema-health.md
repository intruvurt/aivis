# Database Schema Health

**Investigator:** Database Reliability Engineer
**Date:** 2026-08-10

---

## 1. Database Connection Target

**Single Railway Postgres** (PgBouncer pooler). No evidence of multiple database environments.

- `server/src/services/postgresql.ts` — `getPool()` (line 399) is the single pool used by all services.
- `server/src/config/bootstrapEnv.ts` — normalizes `DATABASE_URL` / `POSTGRES_URL` aliases.
- No multi-tenant DB routing; `tenantQuery()` (line 265) uses the same pool with RLS.

**Conclusion:** Wrong-database-target is **NOT** a contributing cause.

---

## 2. Schema Reality (expected vs observed)

**Expected** (from `reconcileCriticalTableColumns`, line 642-647):

```sql
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS reference_id TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS metadata JSONB;
```

**Observed** (from production logs 2026-08-10):

```
column "reference_id" of relation "notifications" does not exist
```

The column is **absent** in production.

---

## 3. Migration User Permissions

**Not directly verifiable** from this workspace (no DB credentials/psql access). However:

- The reconciler runs as the same service-role user that creates tables on fresh installs.
- If that user can `CREATE TABLE`, it can `ALTER TABLE ... ADD COLUMN`.
- The reconciler catches per-column errors (line 666) and logs `[DB] RECONCILE FAILURE`, so a permission failure would be visible in logs — **no such log appears** in the provided production output.

**Conclusion:** Permission issue is **UNLIKELY**. The reconciler simply never ran (stale build).

---

## 4. ALTER TABLE Privilege Test

**Cannot execute** against production from this workspace (no DB access). The SQL to run manually is:

```sql
ALTER TABLE notifications
ADD COLUMN IF NOT EXISTS reference_id TEXT;
```

This is idempotent and safe. It is the immediate remediation.

---

## 5. Connection Pool Target

`getPool()` (line 399) is the single canonical pool. `notificationService.ts` uses `getPool()` (line 180, 245) and optionally an injected `client` for transactional writes. No pool misconfiguration.

---

## 6. Health Summary

| Check                      | Status        | Evidence                           |
| -------------------------- | ------------- | ---------------------------------- |
| Correct database           | ✅            | Single Railway Postgres            |
| Correct schema             | ❌            | `reference_id` missing             |
| Migration user permissions | ⚠️ UNVERIFIED | No failure log; likely fine        |
| ALTER privilege            | ⚠️ UNVERIFIED | No failure log; likely fine        |
| Connection pool target     | ✅            | Single `getPool()`                 |
| Reconciler executed        | ❌            | Column still missing → stale build |

**Root cause:** The reconciler that adds `reference_id` to existing DBs is committed but **not deployed**. The production container runs an older build.

---

## 7. Recommended Schema Health Endpoint

Add `GET /api/system/schema-health` returning:

```json
{
  "database": "healthy",
  "schema": "healthy",
  "missingColumns": []
}
```

This would have made the incident self-evident (schema would report `unhealthy` with `missingColumns: ["notifications.reference_id"]`).
