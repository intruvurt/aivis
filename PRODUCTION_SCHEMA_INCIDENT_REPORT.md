# PRODUCTION SCHEMA INCIDENT REPORT

**Incident:** `notifications.reference_id` missing in production
**Date:** 2026-08-10
**Severity:** P1 (persistent 500 on a core endpoint + background notification failures)
**Status:** Diagnosis complete — remediation pending redeploy

---

# Executive Summary

## Incident Impact

- `GET /api/features/notifications?limit=25` returns **500** continuously (frontend polls every ~30s).
- `[competitor-autopilot] notification failed for <url>: column "reference_id" of relation "notifications" does not exist` — background notifications are silently dropped.
- No data loss; the failure is isolated to the `notifications` table write/read path.

## Confirmed Facts

1. `notificationService.ts` writes and reads `notifications.reference_id` (lines 180, 245).
2. The production `notifications` table is **missing** the `reference_id` column.
3. The current codebase **correctly** defines `reference_id` in both fresh-install DDL (postgresql.ts:6528, 6548) and the existing-DB reconciler `reconcileCriticalTableColumns()` (postgresql.ts:608, called at 5886).
4. The reconciler fix is **committed** (git status clean; latest commit 2026-08-09).
5. Production logs are from **2026-08-10** — after the commit — yet the column is still missing.
6. The startup flow **swallows** migration errors (server.ts:24450-24451) and sets `migrationsRan = true` on failure (postgresql.ts:10855), so schema drift never blocks startup or triggers alerting.

## Root Cause Confidence

**HIGH.** The only explanation consistent with all evidence is a **stale deployment** running a build that predates `reconcileCriticalTableColumns()`, compounded by a startup flow that silently tolerates schema drift.

---

# Timeline

| Event                      | Timestamp                                                      |
| -------------------------- | -------------------------------------------------------------- |
| Commit with reconciler fix | 2026-08-09 (dfb998e6)                                          |
| First observed failure     | 2026-08-10 06:23:43 (competitor-autopilot notification failed) |
| Detection                  | Notification API 500s + autopilot error logs                   |
| Recovery                   | **Pending** — requires redeploy                                |

---

# Root Cause Classification

```
F. Multiple contributing causes
```

**Primary cause — A. Stale deployment:**

- Evidence: File `server/src/services/postgresql.ts`, Line 5886 (`reconcileCriticalTableColumns(client)`).
- Observed behavior: Reconciler is committed and wired, but production `notifications` table still lacks `reference_id` (2026-08-10 logs).
- Impact: The reconciler that would add the column never runs in production.
- Fix: Redeploy the latest build.

**Contributing cause — C. Migration failure tolerated silently:**

- Evidence: File `server/src/server.ts`, Line 24450-24451 (`// Don't exit - server will start in degraded mode`).
- Observed behavior: `runMigrations()` errors are logged as non-fatal and startup continues.
- Impact: Even if the reconciler throws, the server starts degraded with no alert.
- Fix: Add a `verifyCriticalSchema()` gate; make migration failure = startup failure under `STRICT_STARTUP_ENV`.

**Contributing cause — C. `migrationsRan = true` on failure:**

- Evidence: File `server/src/services/postgresql.ts`, Line 10855.
- Observed behavior: After retries are exhausted, `migrationsRan` is set to `true` even though migrations failed.
- Impact: Subsequent `runMigrations()` calls short-circuit (line 741) and never retry schema repair.
- Fix: Only set `migrationsRan = true` on success; on failure, leave it `false` so the self-heal loop retries.

**Excluded causes:**

- **B. Migration never executed** — the reconciler IS in the code; it's just not deployed.
- **D. Database permission issue** — no `[DB] RECONCILE FAILURE` log appears; the reconciler never ran.
- **E. Wrong database target** — single Railway Postgres; no multi-DB evidence.

---

# Immediate Remediation

## 1. SQL Fix (run against production DB)

```sql
ALTER TABLE notifications
ADD COLUMN IF NOT EXISTS reference_id TEXT;
```

This is idempotent and safe. It immediately unblocks both the notification API and competitor-autopilot notifications.

## 2. Deployment Fix

**Redeploy the latest build** so `reconcileCriticalTableColumns()` runs on boot. On the next boot it will execute the same `ALTER TABLE ... ADD COLUMN IF NOT EXISTS reference_id TEXT` (postgresql.ts:642-647) and converge the schema automatically.

## 3. Verification Steps

1. Confirm column exists:
   ```sql
   SELECT column_name FROM information_schema.columns
   WHERE table_name = 'notifications';
   ```
2. Confirm notification insert succeeds:
   ```sql
   INSERT INTO notifications (user_id, scope, event_type, title, message, metadata, reference_id)
   VALUES (NULL, 'platform', 'test', 't', 'm', NULL, 'test-ref');
   ```
3. Confirm `GET /api/features/notifications?limit=25` returns **200**.
4. Confirm competitor-autopilot logs show no more `notification failed` errors.
5. Confirm workers start normally (AuditHeartbeat present, no startup crash).

---

# Permanent Prevention

## 1. Startup Schema Gate (REQUIRED)

Enforce the strict sequence:

```
runMigrations()
  → verifyCriticalSchema()   // NEW: assert notifications.reference_id etc. exist
  → startServer()
```

- Add `verifyCriticalSchema()` that queries `information_schema.columns` for critical columns and throws if missing.
- Under `STRICT_STARTUP_ENV` (already supported by the determinism gate), a missing critical column must **fail startup**, not degrade.

## 2. Schema Health Endpoint (REQUIRED)

Create `GET /api/system/schema-health`:

```json
{
  "database": "healthy",
  "schema": "healthy",
  "missingColumns": []
}
```

- Query `information_schema.columns` for the critical table set.
- Report `missingColumns` explicitly so drift is self-evident.
- This would have surfaced this incident immediately.

## 3. Deployment Identity Logging (REQUIRED)

Every boot should log, together:

- commit SHA (`RAILWAY_GIT_COMMIT_SHA` / `GIT_SHA`)
- build timestamp
- database target (host/db name)
- migration version / schema state

Currently only commit SHA is logged (server.ts:1408, 13712, 24416); no build timestamp or migration version.

## 4. Migration Failure Visibility (REQUIRED)

- **Never** set `migrationsRan = true` on failure (postgresql.ts:10855).
- Make migration failure = startup failure under strict mode.
- Emit a Sentry/alert on any `[DB] RECONCILE FAILURE` or `[Startup] Migration error`.
- Add a boot-time log line: `[DB] Schema verified: notifications.reference_id present`.

---

# Validation Requirements

Before closing the incident, verify all of the following with evidence:

| Check                                   | Expected                       | How to verify                              |
| --------------------------------------- | ------------------------------ | ------------------------------------------ |
| `notifications.reference_id` exists     | column present                 | `information_schema.columns` query         |
| Notification insert succeeds            | no error                       | manual INSERT                              |
| Notification fetch succeeds             | 200                            | `GET /api/features/notifications?limit=25` |
| Competitor autopilot notifications work | no `notification failed`       | grep logs                                  |
| Frontend polling returns 200            | 200                            | poll endpoint                              |
| Workers start normally                  | AuditHeartbeat present         | logs                                       |
| Migration system passes clean startup   | no `[Startup] Migration error` | startup logs                               |

---

# Evidence Index

| Report                    | Path                                             |
| ------------------------- | ------------------------------------------------ |
| Schema Migration Analysis | `server/reports/notification-schema-analysis.md` |
| Deployment Drift Analysis | `server/reports/deployment-drift-analysis.md`    |
| Database Schema Health    | `server/reports/database-schema-health.md`       |
| Startup Migration Flow    | `server/reports/startup-migration-flow.md`       |

---

# Conclusion

The incident is a **stale deployment** (primary) compounded by a **startup flow that silently tolerates schema drift** (contributing). The immediate fix is a one-line idempotent `ALTER TABLE` plus a redeploy. The permanent fix requires a startup schema gate, a schema-health endpoint, deployment identity logging, and making migration failures visible instead of swallowed. No code change is required to resolve the immediate incident — the reconciler already exists in the committed codebase.
