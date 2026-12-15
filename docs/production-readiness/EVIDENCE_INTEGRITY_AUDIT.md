# Evidence Ledger and Provenance Audit

Commit `95f749af`. Real PostgreSQL 16.15 + pgvector 0.x (local), server booted from built `dist/`.

## PR-P0-01: schema patches were silently rolled back (fixed)

**Where:** `server/src/services/postgresql.ts`, `runMigrations()`, main `patchStatements` loop and the 47
incremental `inc0NN` loops, all inside one `BEGIN … COMMIT` (BEGIN ~L953, COMMIT ~L6460).

**Actual behaviour (measured):** each statement ran as `await client.query(stmt)` in a `try/catch`. When one
failed, Postgres put the transaction in the aborted state. Every later statement failed with
`current transaction is aborted, commands ignored until end of transaction block`, the code logged them as
"non-fatal" and continued, and the final `COMMIT` was silently turned into a `ROLLBACK`.

Boot log on a real DB before the fix:

```
[DB] Patch stmt failed (non-fatal): UPDATE user_sessions SET session_token_hash = ... | column "session_token" does not exist
[DB] Patch stmt failed (non-fatal): UPDATE user_sessions SET session_token_last4 ... | current transaction is aborted ...
... (1,602 such lines)
[DB] Schema patch complete: 37 applied, 534 skipped (hash a4ff2954e8920dd6)
```

After the fix (`queryInSavepoint`: `SAVEPOINT` / `ROLLBACK TO SAVEPOINT` per statement):

```
[DB] Schema patch complete: 566 applied, 5 skipped (hash a4ff2954e8920dd6)
[DB] Incremental patch 026 complete: 5 applied, 0 skipped ...
```

The 5 remaining failures are genuine (they reference legacy columns that a fresh DB never had) and are now
isolated. **Impact:** explains the project-history trap "schema columns added only in `_ddl` never reach existing
DBs" and the missing `citation_results.attribution` columns that broke probe persistence in production.
Whether production's current patch hash has a failing statement is **UNVERIFIED**; the first boot after deploy
will log `Schema patch complete: N applied, M skipped`. Operators should read that line.

**Regression test:** `productionAuditRemediation.test.ts` › "a failing patch statement no longer aborts the
statements after it" (real Postgres).

## PR-P0-02: `agency` tier rejected by the database (fixed in code)

The first-boot DDL creates `users_tier_canonical CHECK (tier IN ('observer','starter','alignment','signal','scorefix'))`.
`agency` is a `CanonicalTier`, sold via `PAYPAL_TIER_PRICING.agency` and Stripe plans. On any database built
from this DDL, `UPDATE users SET tier='agency'` fails, so an Agency purchase cannot be provisioned (and the
same DDL rewrites legacy `'Agency'` users to `signal`). Measured: `auditAccess.db.test.ts` inserting an `agency`
user fails with `violates check constraint "users_tier_canonical"`.

Fix: DDL includes `agency`; a patch statement re-creates the constraint where it exists without `agency`.
Verified on real Postgres: constraint now lists `agency`. **Production state UNVERIFIED** — run
`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='users_tier_canonical';` and check
for users stuck on the wrong tier after Agency purchases.

## PR-P1-01: a clean database cannot be bootstrapped (open)

The 922-statement first-boot batch runs as one multi-statement query. On a clean PG16:

- Without pgvector, `CREATE EXTENSION vector` fails and aborts the batch, although the code logs
  "pgvector extension unavailable; vector indexes will not be created" and appears to treat it as optional.
- With pgvector, the batch still fails: `CREATE INDEX idx_audits_user_entity_id ON audits(user_id, entity_id)`
  runs before any statement adds `audits.entity_id`.
- Executing the batch statement-by-statement: 33 errors on the first pass, 7 that never resolve
  (`audits.entity_id`, `user_sessions.session_token` ×2, `audit_evidence.key`, `audit_run_id`, `url`, `tenant_id`).

The server keeps running and reports `/api/live` "alive" with no schema. Remediation: generate a schema dump
from production (`pg_dump --schema-only`), make it the canonical baseline migration, and add a CI job that
bootstraps an empty Postgres and boots the server.

## Ledger immutability

| Table | Protection found | Verified |
|---|---|---|
| `citation_ledger`, `cite_ledger`, `fix_artifacts` | BEFORE UPDATE / DELETE triggers raise `immutable citation ledger` | DDL present; the trigger integration test fails on fixture drift, so not executed |
| `audit_events` | BEFORE UPDATE / DELETE triggers | DDL present |
| `audit_sessions` | finalized rows immutable | DDL present |
| `citation_verification_results` | none (`ON CONFLICT DO NOTHING` insert) | append-only by convention |
| `citation_results` | none; verification worker UPDATEs `verification_status` in place | mutable, no audit event |
| `audits.result` JSON | mutable; late background patches rewrite it (`auditLatePatch.ts`) | by design; no history of prior values |

## Provenance concerns

- `UPDATE audits SET methodology_version = '2026.1' WHERE methodology_version IS NULL AND status='completed'`
  assigns a methodology version to audits whose real methodology is unknown (P2). Should be `'unknown'`.
- `services/audit/evidenceLedger.ts` emits a fixed 30-row signal set per audit (values per site). Absent
  signals are rows, so a missing observation can be represented — but the scoring code must treat
  "not collected" separately from "collected as absent"; not proven by tests here.
- Score ancestry: `audit_score_snapshots.score_version` exists and `scoreAncestry.ts` falls back to
  `'unknown'` rather than inventing a version (good).
- RLS: the first-boot DDL `ENABLE` + `FORCE ROW LEVEL SECURITY` on every public table. If the production DB role
  is not a superuser and has no policies, it would read zero rows; prod presumably connects as a superuser,
  which bypasses RLS entirely. Tenant isolation is therefore enforced only in application SQL. UNVERIFIED for prod.

## Concurrency

`paidJobs.integration.test.ts` (concurrent claim, idempotency, stale recovery) could not run: its fixture uses a
payments column set that no longer exists ("inconsistent types deduced for parameter $1"). Concurrent-worker
evidence integrity is therefore **UNVERIFIED**.
