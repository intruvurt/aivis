# AiVIS Cite Ledger — Runtime Verification Checklist

> **Status**: PENDING — entry criteria for the runtime verification phase.
> **Baseline**: Architecture + code-integrity verified (see `final-gate-matrix.md`).
> **Rule**: Do not claim runtime readiness until each item below has captured evidence.

---

## Phase Entry Criteria

Before claiming runtime readiness, the following evidence must be captured and
committed to this directory. Each artifact must record:

- **claim** (what is being verified)
- **test** (command / procedure used)
- **runtime condition** (environment, versions, config)
- **observed result** (captured output)
- **release decision** (PASS / FAIL / BLOCKED)

---

## Environment

| Item                    | Value     |
| ----------------------- | --------- |
| Commit SHA              | _pending_ |
| Node version            | _pending_ |
| Package manager version | _pending_ |
| Database version        | _pending_ |
| Redis version           | _pending_ |

---

## Execution Record

| Command   | Timestamp | Operator  | Output Artifact |
| --------- | --------- | --------- | --------------- |
| _pending_ | _pending_ | _pending_ | _pending_       |

---

## Result

PASS / FAIL / BLOCKED — _pending_

---

## 1. PostgreSQL Evidence

Artifact: `postgres-results.md`

| #   | Evidence Item       | Required Proof                                  | Status  |
| --- | ------------------- | ----------------------------------------------- | ------- |
| 1   | Database version    | `SELECT version();` output                      | PENDING |
| 2   | Migration state     | migration table rows / applied migration list   | PENDING |
| 3   | P0 test output      | `verify-p0-database.test.ts` full run (8 tests) | PENDING |
| 4   | Schema verification | `information_schema` column checks pass         | PENDING |
| 5   | Workspace isolation | tenant-isolation suite against real DB          | PENDING |
| 6   | Ledger persistence  | citation-ledger trigger/append-only tests       | PENDING |
| 7   | JSONB snapshots     | `public_report_links.snapshot_json` round-trip  | PENDING |

**Infrastructure required**: isolated PostgreSQL instance + `DATABASE_URL`.

---

## 2. Redis Evidence

Artifact: `redis-results.md`

| #   | Evidence Item              | Required Proof                                    | Status  |
| --- | -------------------------- | ------------------------------------------------- | ------- |
| 1   | Redis connectivity         | `PING` / connection log                           | PENDING |
| 2   | Worker startup logs        | `queueEntry.js` boot output                       | PENDING |
| 3   | Queue registration         | queue observability snapshot lists all queues     | PENDING |
| 4   | Successful enqueue/dequeue | job lifecycle trace (queued → active → completed) | PENDING |
| 5   | Retry behavior             | failed job retried per policy                     | PENDING |
| 6   | Failure handling           | dead-letter / exhausted path observed             | PENDING |

**Infrastructure required**: isolated Redis instance + `REDIS_URL`.

---

## 3. Provider Evidence

Artifact: `provider-results.md`

| Provider   | Required Proof                           | Status  |
| ---------- | ---------------------------------------- | ------- |
| OpenRouter | real request + response + model metadata | PENDING |
| Resend     | accepted send / event evidence           | PENDING |
| urlscan    | submission + result retrieval            | PENDING |

**Infrastructure required**: `OPENROUTER_API_KEY`, `RESEND_API_KEY`, `URLSCAN_API_KEY`.

---

## 4. Final Gate Matrix

Artifact: `final-gate-matrix.md`

Consolidates all gates into a single PASS / FAIL / BLOCKED / UNVERIFIED table
with evidence references for every status.

---

## Evidence Chain

```
claim
  ↓
test
  ↓
runtime condition
  ↓
observed result
  ↓
release decision
```

Every release decision must be reproducible from the repository:
commit SHA, migrations applied, test commands, environment configuration,
and captured outputs/logs.
