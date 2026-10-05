# AiVIS Cite Ledger — Verification Evidence Index

> **Purpose**: Single map from evidence type to artifact. Prevents future audits from hunting through commits and logs.

---

## Evidence Map

| Evidence                      | Artifact               |
| ----------------------------- | ---------------------- |
| Canonical export verification | `final-gate-matrix.md` |
| PostgreSQL proof              | `postgres-results.md`  |
| Redis proof                   | `redis-results.md`     |
| Provider proof                | `provider-results.md`  |
| Release decision              | `release-record.md`    |

---

## Artifact Index

| Artifact                            | Purpose                                                      | Status                     |
| ----------------------------------- | ------------------------------------------------------------ | -------------------------- |
| `final-gate-matrix.md`              | Frozen gate matrix (PASS/FAIL/BLOCKED/UNVERIFIED)            | Mostly immutable           |
| `runtime-verification-checklist.md` | Operational document (environment, execution, result)        | Updated per run            |
| `postgres-results.md`               | PostgreSQL runtime evidence                                  | PENDING                    |
| `redis-results.md`                  | Redis runtime evidence                                       | PENDING                    |
| `provider-results.md`               | Provider runtime evidence (OpenRouter, Resend, urlscan)      | PENDING                    |
| `release-record.md`                 | Final release decision with commit SHA + evidence references | _to be created at release_ |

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
