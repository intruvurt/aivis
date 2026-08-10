# Startup Migration Flow

**Investigator:** Backend Runtime Engineer
**Date:** 2026-08-10

---

## 1. Startup Sequence (server.ts)

The production startup flow is:

```
server.ts:24444
  await measureStartupPhase("database_init", async () => {
    try {
      await runMigrations();          // line 24446
      ready = await healthCheck();    // line 24447
      ...
    } catch (err) {
      console.error("[Startup] Migration error (non-fatal):", err.message);  // line 24450
      // Don't exit - server will start in degraded mode                       // line 24451
    }
    return ready;
  });
```

**This is the `runMigrations() → (start failures ignored) → startServer()` pattern** — NOT the strict `runMigrations() → verifySchema() → startServer()` gate.

---

## 2. Migration Error Handling (postgresql.ts)

`runMigrations()` (line 740):

- Retries up to `maxRetries` (default 3, env `DB_MIGRATION_MAX_RETRIES`).
- On retry exhaustion (line 10850-10855):
  ```ts
  markDatabaseUnavailable(lastError);
  console.error("[DB] Migration failed after all retries:", ...);
  // Don't throw - allow server to start even if migrations fail
  migrationsRan = true;   // ← line 10855
  ```
- **`migrationsRan = true` is set even on failure.** This means subsequent calls to `runMigrations()` short-circuit (`if (migrationsRan || !dbConfigured) return;` line 741) and never retry the schema repair.

---

## 3. Self-Heal Loop (postgresql.ts)

`startDatabaseSelfHealLoop()` (line 117):

- Only runs when `databaseAvailable === false` (line 130).
- Resets `migrationsRan = false` (line 126) and re-runs `runMigrations()`.
- If the DB is reachable but the schema is wrong (column missing), `databaseAvailable` is `true`, so the self-heal loop **does not fire**. The missing column is never repaired.

---

## 4. Identified Gaps

| #   | Gap                                  | Location              | Impact                                                                 |
| --- | ------------------------------------ | --------------------- | ---------------------------------------------------------------------- |
| 1   | **Migration errors swallowed**       | server.ts:24450-24451 | Server starts degraded; no schema repair, no alert                     |
| 2   | **`migrationsRan=true` on failure**  | postgresql.ts:10855   | Subsequent `runMigrations()` calls short-circuit; repair never retried |
| 3   | **No `verifyCriticalSchema()` gate** | absent                | Server starts even when critical columns are missing                   |
| 4   | **Self-heal only on DB-unavailable** | postgresql.ts:130     | Schema drift with healthy DB is never self-healed                      |
| 5   | **No schema-health endpoint**        | absent                | Drift is invisible until a 500 surfaces                                |

---

## 5. Required Fix (Permanent Prevention)

Enforce the strict gate:

```
runMigrations()
  → verifyCriticalSchema()   // NEW: assert notifications.reference_id etc. exist
  → startServer()
```

And make migration failure = startup failure (or at minimum, a hard-fail env toggle `STRICT_STARTUP_ENV` that the existing determinism gate already supports).

---

## 6. Conclusion

The startup flow **does not** enforce schema correctness. It swallows migration errors, sets `migrationsRan = true` on failure, and starts the server in degraded mode. This is why a missing `notifications.reference_id` column can persist indefinitely without any startup failure or alert — the system is designed to "start anyway," which masks schema drift.
