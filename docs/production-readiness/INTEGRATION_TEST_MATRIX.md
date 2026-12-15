# Integration Test Matrix

All runs on 2026-12-15 in the cloud audit container (Linux, Node v22.23.5, npm 10.9.9; repo pins Node 22.22.3,
so npm prints EBADENGINE warnings). Working tree = commit `95f749af` (first run) and `95f749af` + this branch's
changes (second run).

## Infrastructure used

| Component | Real or mock | Detail |
|---|---|---|
| PostgreSQL | **Real** | 16.15 (Ubuntu), local cluster on port 5440; pgvector installed from Ubuntu packages mid-audit |
| Redis | **Real** | redis-server on port 6390 |
| API server | **Real** | built `server/dist`, `NODE_ENV=development`, `WORKER_ROLE=all` |
| AI providers | **Not available** | `OPENROUTER_API_KEY` set to an invalid value; egress to providers blocked |
| Stripe / PayPal / x402 | **Not available** | dummy keys for boot validation only |
| Production (`aivis.biz`, `api.aivis.biz`) | **Not reachable** | container network allowlist |
| Browser | Not run | Chromium present but no PWA suite exists to run |

## Gate results

| Gate | Command | HEAD | After remediation |
|---|---|---|---|
| Clean dependency install | `npm ci --no-audit --fund false` | PASS 116 s | (not re-run; no manifest change) |
| Shared build | `npm --prefix shared run build` | PASS | PASS |
| Schema / evidence / route / secret / deps checks (9) | `ci:local` | PASS | PASS |
| Scoring authority | `check:scoring-authority` | PASS (against a 789-hit ratchet baseline) | PASS |
| Migration dry run | `db:migrate:canonical:dry` (offline) | PASS | PASS |
| Format | `quality:format:check` | PASS | PASS |
| ESLint (errors) | `quality:lint:errors` | PASS | PASS |
| No placeholders | `lint:no-placeholders` | PASS | PASS |
| TypeScript | `quality:typecheck` (client + server) | PASS | PASS |
| Client unit tests | `client vitest --run` | **FAIL** (prerender test needs `client/dist`; `ci:local` runs it before the build). After build: 77 passed, 1 skipped | 82 passed, 1 skipped (after build) |
| Server unit tests | `server vitest run` | 1,166 passed, 151 skipped, 13 todo | 1,175 passed, 154 skipped, 13 todo |
| Client build | `client run build` | PASS | PASS |
| Server build | `build:server` | PASS | PASS |
| Retrieval contract | `retrieval:contract` | PASS | PASS |
| Fresh DB bootstrap | boot server on empty PG16 | **FAIL** (no pgvector: batch aborts; with pgvector: `audits.entity_id` missing) | FAIL (not fixed) |
| Schema patch on partial DB | boot server | **37 applied, 534 skipped** | **566 applied, 5 skipped** |
| DB-gated tests (11 files) | vitest with `DATABASE_URL` | 24 failed (fixture drift) | unchanged except new file |
| Worker harness vs real Redis | `workerHarness.integration.test.ts` with `TEST_REDIS_PORT` | PASS (SIGTERM drain, Redis-down startup) | PASS |
| Remediation regression tests | `productionAuditRemediation.test.ts` | n/a | **12/12 PASS** with real PG; 9 pass + 3 skip without |
| Cross-tenant HTTP probes | curl, users A/B | IDOR: B gets 200 | B gets 404 |
| E2E user journey | `e2e-real-user-journey.test.ts` | SKIPPED (needs `RUN_E2E_TESTS` + server; signup needs an email provider) | SKIPPED |
| PWA browser tests | none exist | NOT RUN | NOT RUN |
| Deployment smoke test | `verify:deployment:prod` | NOT RUN (no network) | NOT RUN |

Skipped tests are not counted as passed anywhere in this audit.

## DB-gated test failures on real Postgres (pre-existing)

| File | Failures | Root cause |
|---|---|---|
| `p0-public-link-integration.test.ts` | 11 | fixture inserts `workspaces.org_id`; schema has `organization_id NOT NULL` |
| `verify-p0-database.test.ts` | 4 | same workspace fixture + `information_schema` query bug (`table_name` column) |
| `paidJobs.integration.test.ts` | 4 | fixture inserts into `payments` with a column set and `'tx-'||$1` that no longer type-check |
| `auditAccess.db.test.ts` | 2 | fixture uses tier `agency` → DB constraint (real bug PR-P0-02) |
| `citationLedgerDbTriggers.integration.test.ts` | 2 | "audit … not found for score snapshot" — fixture order |
| `tenantIsolationAdversarial.db.test.ts` | 1 | `Redis is not a constructor` when `REDIS_URL` is set under vitest mocks |

These suites have been skipped in every CI run, so they rotted. They are the only tests that assert tenant
isolation, ledger immutability and paid-job concurrency against a real database.

## Signup path

`POST /api/auth/signup` requires `termsAccepted` + `privacyAccepted` and returns
`503 EMAIL_PROVIDER_UNAVAILABLE` when no email provider is configured; test users were inserted directly and
signed in through `POST /api/auth/login` (real bcrypt + JWT).

## Commands executed (abridged, in order)

```
git branch --show-current; git log -1; git status --porcelain
npm run ci:local -- --install
redis-server --port 6390 --daemonize yes
initdb -D /tmp/pg/data; pg_ctl start -o '-p 5440'; createdb aivis_audit
NODE_ENV=production node server/startup/entry.mjs   # env validation observed
NODE_ENV=development WORKER_ROLE=all node server/startup/entry.mjs
apt-get install postgresql-16-pgvector
psql -f batch.sql (first-boot DDL captured from the PG log), statement by statement
npx vitest run <11 DB-gated files> with DATABASE_URL, TEST_REDIS_PORT
npm --prefix server run build:server; npx vitest run src/tests/productionAuditRemediation.test.ts
npm run ci:local -- --skip test-client; (cd client && npx vitest run)
curl probes as users A and B before and after the graph fix
```
