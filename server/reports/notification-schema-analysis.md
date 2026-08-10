# Notification Schema Analysis

**Investigator:** Schema Migration Investigator
**Date:** 2026-08-10
**Scope:** `server/src/services/postgresql.ts`, `server/src/services/notificationService.ts`, `server/src/migrations/**`

---

## 1. Is `notifications.reference_id` defined?

**YES** — in two places, both in `server/src/services/postgresql.ts`:

| Location                     | Line    | Statement                                                                                             |
| ---------------------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| Fresh-install `CREATE TABLE` | 6528    | `CREATE TABLE IF NOT EXISTS notifications (... reference_id TEXT ...)`                                |
| Fresh-install `ALTER`        | 6548    | `_q('ALTER TABLE notifications ADD COLUMN IF NOT EXISTS reference_id TEXT')`                          |
| Existing-DB reconciler       | 642-647 | `notifications: [reference_id TEXT, is_read, read_at, metadata]` in `reconcileCriticalTableColumns()` |

**Consumer:** `server/src/services/notificationService.ts`

- Line 180: `INSERT INTO notifications (..., reference_id) VALUES (...)`
- Line 245: `SELECT ... n.reference_id ...`

---

## 2. Is it only defined in fresh-install paths?

**Partially.** The `CREATE TABLE` (6528) and `ALTER` (6548) are in the **fresh-install** branch — the `_q()` DDL batch that runs only when `coreTablesExist === false` (i.e., a brand-new database).

For an **existing** database, the ONLY path that adds `reference_id` is `reconcileCriticalTableColumns()` (line 608), which is called at line 5886 inside the `coreTablesExist === true` branch.

---

## 3. Is existing-database upgrade logic present?

**YES** — `reconcileCriticalTableColumns()` (line 608-677):

- Iterates `critical` tables including `notifications`.
- Runs un-gated `ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS %s` for each column.
- Uses `pg-format` (imported line 3) for safe identifier quoting.
- Logs `[DB] Reconciler: notifications converged` on success.
- Called every boot at line 5886, wrapped in try/catch that logs `[DB] Critical-table reconciler failed`.

---

## 4. Is reconciliation executed?

**In code: YES.** The call chain is:

```
runMigrations() (line 740)
  → checkDatabaseInitialized() (line 758)
  → if coreTablesExist (line 759)
      → ... patchStatements ...
      → reconcileCriticalTableColumns(client) (line 5886)
      → markDatabaseAvailable(); migrationsRan = true; return (line 5921)
```

**In production: NO (evidence of stale build).** The reconciler is committed (git status clean, latest commit 2026-08-09) but the production logs (2026-08-10) show the column still missing. The running container predates the reconciler.

---

## 5. Can reconciliation silently fail?

**YES — three ways:**

1. **Stale deployment** (the actual cause): the running build predates `reconcileCriticalTableColumns()`. The reconciler never executes.
2. **Swallowed startup error** (`server.ts` line 24444-24452): `runMigrations()` is wrapped in `try/catch` that logs `[Startup] Migration error (non-fatal)` and **does not exit**. If `runMigrations()` throws before reaching the reconciler, the server starts degraded with no schema repair.
3. **`migrationsRan = true` on failure** (`postgresql.ts` line 10855): after all retries are exhausted, `migrationsRan` is set to `true` even though migrations failed. The self-heal loop resets it (`migrationsRan = false` at line 126) but only when `databaseAvailable === false`.

---

## 6. Execution Flow

```
Application startup (server.ts:24444)
  → runMigrations() (postgresql.ts:740)
    → checkDatabaseInitialized() (758)
    → coreTablesExist == TRUE (existing prod DB)
      → patchStatements (idempotent ALTERs)
      → reconcileCriticalTableColumns() (5886)  ← adds reference_id
      → markDatabaseAvailable(); migrationsRan=true; return (5921)
    → coreTablesExist == FALSE (fresh DB)
      → _q() DDL batch incl. notifications CREATE + ALTER (6528, 6548)
      → execute batch (10796)
      → migrationsRan=true (10807)
  → healthCheck() (server.ts:24447)
  → server continues (degraded mode on failure)
```

---

## 7. Failure Possibilities (ranked)

| #   | Possibility                                                  | Evidence                                             | Likelihood        |
| --- | ------------------------------------------------------------ | ---------------------------------------------------- | ----------------- |
| 1   | **Stale deployment** — reconciler committed but not deployed | git clean; prod logs 2026-08-10 vs commit 2026-08-09 | **HIGH (actual)** |
| 2   | Migration error swallowed at startup                         | server.ts:24444-24452 `// Don't exit`                | MEDIUM            |
| 3   | `migrationsRan=true` masks failure                           | postgresql.ts:10855                                  | MEDIUM            |
| 4   | DB permission blocks ALTER                                   | reconciler catches per-column errors (line 666)      | LOW               |
| 5   | Wrong DB target                                              | no evidence; single Railway Postgres                 | LOW               |

---

## Conclusion

`reference_id` is correctly defined and the reconciler is correctly wired in the **current** codebase. The production failure is caused by a **stale deployment** running a build that predates `reconcileCriticalTableColumns()`. The startup flow compounds this by swallowing migration errors and setting `migrationsRan = true` on failure, so a failed migration never blocks startup or triggers visible alerting.
