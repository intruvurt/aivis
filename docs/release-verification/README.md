# AiVIS Cite Ledger — Verification Evidence Index

> **Purpose:** A durable, release-scoped index linking every material verification
> claim to the exact repository artifact or captured runtime evidence that supports it.
> This prevents release decisions from depending on transient terminal output, chat
> summaries, or unverifiable audit claims.

## Evidence rules

- A `PASS` requires a reproducible command or runtime observation and a retained artifact.
- A `FAIL` requires the failing command, assertion, log excerpt, or reproducible path.
- `BLOCKED` means the check could not run because a required dependency or environment
  condition was unavailable.
- `UNVERIFIED` means the check was not executed. It is not equivalent to `PASS`.
- No artifact may contain production credentials, raw authorization headers, session
  cookies, customer-private payloads, or unredacted sensitive provider responses.
- Runtime evidence must record the commit SHA, execution time, environment identifier,
  command, exit code, and sanitized result.
- Release approval must reference immutable or content-addressed evidence from the
  release candidate commit.

## Evidence map

| Evidence area | Primary artifact | Supporting artifact |
|---|---|---|
| Build, typecheck, lint, unit, integration, and E2E gates | `final-gate-matrix.md` | `runtime-verification-checklist.md` |
| Shared package runtime/export verification | `final-gate-matrix.md` | Shared-build command output reference |
| PostgreSQL migration and persistence proof | `postgres-results.md` | `runtime-verification-checklist.md` |
| Redis, queue, and worker readiness proof | `redis-results.md` | Worker startup/shutdown evidence |
| External provider proof | `provider-results.md` | Sanitized provider result summaries |
| Deployment and release decision | `release-record.md` | All applicable evidence artifacts |

## Artifact index

| Artifact | Purpose | Update policy | Required metadata |
|---|---|---|---|
| `final-gate-matrix.md` | Release-candidate matrix of `PASS`, `FAIL`, `BLOCKED`, and `UNVERIFIED` gates | Immutable after release approval; corrections require a new dated amendment or a new release record | Commit SHA, timestamp, command, exit code, evidence reference |
| `runtime-verification-checklist.md` | Operational runbook and verification record for environment-backed checks | Updated per run | Environment identifier, operator, timestamp, prerequisites, command, sanitized result |
| `postgres-results.md` | PostgreSQL connectivity, migration, ownership/isolation, and persistence evidence | Updated per verified runtime run | Database environment label, migration version, command, exit code, redacted output |
| `redis-results.md` | Redis connectivity, queue readiness, worker readiness, job processing, and graceful shutdown evidence | Updated per verified runtime run | Redis environment label, queue/worker roles, command, exit code, redacted output |
| `provider-results.md` | Sanitized proof for OpenRouter, Resend, URLScan, Stripe, and other required providers | Updated per verified runtime run | Provider, environment label, capability checked, command/request class, sanitized result |
| `release-record.md` | Final release decision for one release candidate | Created once per release candidate | Release identifier, commit SHA, deployment target, approver, gate summary, known exceptions |

## Evidence chain

```text
product or engineering claim
  ↓
automated test or runtime verification command
  ↓
declared environment and prerequisite state
  ↓
observed, sanitized result with exit code
  ↓
evidence artifact linked to the release candidate commit
  ↓
release decision
```

## Release decision rule

A release is eligible only when every release-blocking gate is explicitly recorded as:

- `PASS`; or
- an approved, documented exception with an owner, expiry date, risk statement, and rollback plan.

A `BLOCKED` or `UNVERIFIED` release-blocking gate is not approval evidence.

## Required release metadata

Every release record must include:

```text
- Release identifier
- Git commit SHA
- Branch or release tag
- Build artifact version or image digest
- Deployment target
- Migration status
- Commands executed
- Command exit codes
- Test and runtime evidence references
- Environment identifiers, never secrets
- Known exceptions and expiry dates
- Rollback version and rollback owner
- Final decision and approver
```