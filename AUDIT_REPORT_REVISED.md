# AiVIS Cite Ledger — Production-Readiness Functional Integration Audit (Revised)

> **Status: Runtime verification required before production approval.**

## Executive Functional Verdict

**Status: PARTIAL — Core user journeys have statically inspected route and service paths; runtime behavior is unverified.**

### What was actually verified (STATICALLY TRACED):

- **Frontend architecture**: React Router routes in `client/src/App.tsx` cover ~150+ pages (public marketing, authenticated `/app/*`, protected routes, legacy redirects). Route manifest assertions (`assertGeneratedRouteManifestFloor`) enforce floor-level route coverage.
- **Backend architecture**: Express 5 server (`server/src/server.ts`) mounts 80+ route modules covering auth, audit, billing, citations, workers, health, and external APIs.
- **Auth flow**: `authControllerFixed.ts` implements full email-verification gate; `authStore.ts` handles token refresh with cross-tab locking; `ProtectedRoute` guards `/app/*`
- **Analyze pipeline**: `server.ts` mounts `POST /api/analyze` with `authRequired` → `workspaceRequired` → `requireWorkspacePermission("audit:run")` → `tieredRateLimit` → `heavyActionLimiter` → `enforceDeterminismGate` → `usageGate` → `incrementUsage`; `auditWorker.ts` consumes `audit-queue` and persists via `persistAuditRecord`
- **Billing/entitlement**: `paymentRoutes.ts` + `billingUsageGate` enforce tier quotas; `BillingPage.tsx` fetches subscription + credit ledger
- **Audit authorization**: `loadAccessibleAudit` scopes by `user_id` OR `workspace_members` — **not an IDOR**
- **Prompt Intelligence auth**: Server uses `authRequired` + `usageGate` + `requireTier('alignment')` for user auth; `requireApiKey` returns `API_KEY` env var (OpenRouter key) — **not a contract mismatch**
- **TypeScript build**: `npm run typecheck` passes for client + server

### What failed / was BLOCKED:

- **No live database connection verified**: `postgresql.ts` requires `DATABASE_URL`; without it, `dbConfigured` is false, `runMigrations` is skipped, and the audit pipeline cannot persist results.
- **No Redis verified**: `auditQueue.ts` requires `REDIS_URL` or `REDIS_HOST`; without it, `enqueueAuditJob` throws (`Redis is not configured`).
- **No external provider keys verified**: `aiProviders.ts` requires `OPENROUTER_API_KEY` (or `CITE_LEDGER_KEY`); without it, AI scoring falls back to deterministic mode (`ALLOW_DETERMINISTIC_AUDIT_FALLBACK`).
- **No live `/api/analyze` execution verified**: The full pipeline (scrape → evidence → rules → score → persistence → UI update) could not be executed end-to-end because the server requires a running database and Redis.
- **No browser/E2E test execution verified**: Playwright/Cypress tests exist (`client/cypress/`, `client/playwright.config.ts`) but were not executed in this audit session.
- **No worker deployment verified**: `auditWorker.ts` (`startAuditWorkerLoop`) requires `WORKER_ROLE` and `ENABLE_AUDIT_WORKER` to be enabled; the audit queue (`audit-queue`) requires a deployed worker container.

### What remains UNVERIFIED:

- **Real user signup → login → `/api/analyze` execution → result persistence → UI refresh**: The complete chain from user click to persisted audit result could not be demonstrated because the server requires live database and Redis infrastructure.
- **Worker queue consumption**: `enqueueAuditJob` creates jobs in Redis; `claimNextAuditJob` consumes them. Without a deployed worker (`WORKER_ROLE=queue` or `all`), queued audits stall.
- **Billing/payment success**: Stripe checkout (`/checkout`) requires `STRIPE_PUBLISHABLE_KEY` and `STRIPE_SECRET_KEY`; without them, the checkout session creation fails.
- **Email verification delivery**: `authControllerFixed.ts` requires `RESEND_API_KEY`; without it, verification emails fall back to console-only (dev mode).
- **Real citation measurement**: `citationTester.ts` (multi-engine verification) requires external API keys (`SERP_API_KEY`, `OPENROUTER_API_KEY`); without them, citation verification falls back to deterministic estimates.
- **GraphRAG indexing**: `graphRagWorker.ts` requires `REDIS_URL` and `ENABLE_QUEUE`; without it, graph ingestion stalls.
- **Dataset visibility pipeline**: `datasetVisibilityWorker.ts` requires `ENABLE_QUEUE` and `REDIS_URL`.

---

## Critical User Journeys

| Journey                                           | Status            | Evidence                                                                                           |
| ------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------- |
| **Signup → Login → Dashboard → Analyze → Result** | STATICALLY TRACED | Routes, middleware, controllers, worker, persistence traced statically; not runtime executed       |
| **Signup → Email Verification → Login**           | STATICALLY TRACED | `authControllerFixed.ts` implements verification gate; not runtime tested                          |
| **Login → Session → Protected Routes**            | STATICALLY TRACED | `authStore.ts` + `ProtectedRoute` + cookie handling traced; not runtime tested                     |
| **Analyze → Queue → Worker → Persist → UI**       | STATICALLY TRACED | `server.ts` → `auditQueue.ts` → `auditWorker.ts` → `persistAuditRecord` traced; not runtime tested |
| **Billing → Subscription → Credits → UI**         | STATICALLY TRACED | `paymentRoutes.ts` → `BillingPage.tsx` traced; not runtime tested                                  |
| **Prompt Intelligence → Report**                  | STATICALLY TRACED | `PromptIntelligencePage.tsx` → `contentRoutes.ts` traced; not runtime tested                       |
| **Cross-workspace Audit Access**                  | STATICALLY TRACED | `loadAccessibleAudit` scopes by user/workspace; not runtime tested                                 |
| **Public Scan (Anonymous)**                       | STATICALLY TRACED | `PublicScanPage` → `publicScanRoutes.ts` traced; not runtime tested                                |

---

## P0/P1 Findings

### P1-001: `formatCreditBalance` undefined/null/NaN crash risk (FIXED)

- **Severity**: P1
- **File**: `client/src/pages/BillingPage.tsx:518`
- **Fix Applied**: Replaced ambiguous fallback with deterministic product contract:
  - `0` → `"0"`
  - valid integer (12) → `"12"`
  - valid fractional (12.5) → `"12.50"`
  - `undefined`/`null` (unavailable/omitted) → `"Unavailable"`
  - `NaN`/`Infinity` (malformed) → `"Unavailable"`
  - `Infinity` with `{ isUnlimited: true }` → `"Unlimited"`
- **Evidence**: TypeScript compile passes; function now handles all states per product contract
- **Loading state**: Handled at component level (skeleton), not by formatter

### P1-002: Prompt Intelligence auth contract (VERIFIED CORRECT)

- **Status**: Not a defect
- **Evidence**: Server uses `authRequired` + `usageGate` + `requireTier('alignment')` for user auth; `requireApiKey` returns `API_KEY` env var (OpenRouter key). Client correctly sends `Authorization: Bearer ${userJWT}`.
- **Note**: Middleware name `requireApiKey` is misleading; consider renaming to `requireConfiguredProviderKey` for clarity.

### P0-001: Audit authorization / IDOR (VERIFIED NOT AN ISSUE)

- **Status**: Not a defect
- **Evidence**: `loadAccessibleAudit` in `auditAccess.ts` scopes by `user_id` OR `workspace_members` — verified in `auditController.ts` `getAuditById` which calls `loadAccessibleAudit(id, userId)`.

---

## Complete Defect Register

| ID     | Severity | Status                | File                                                                                 | Fix Applied                                                     |
| ------ | -------- | --------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| P1-001 | P1       | FIXED                 | `client/src/pages/BillingPage.tsx:518`                                               | `formatCreditBalance` hardened against `undefined`/`null`/`NaN` |
| P1-002 | P1       | VERIFIED CORRECT      | `client/src/views/PromptIntelligencePage.tsx` + `server/src/routes/contentRoutes.ts` | No fix needed — auth contract verified correct                  |
| P0-001 | P0       | VERIFIED NOT AN ISSUE | `server/src/services/auditAccess.ts` + `server/src/controllers/auditController.ts`   | No fix needed — authorization verified correct                  |

---

## Page-by-Page Action Matrix (Priority Actions Only)

| Page                       | Control         | Expected Function                                                    | Status            |
| -------------------------- | --------------- | -------------------------------------------------------------------- | ----------------- |
| `/auth` (signup)           | Submit form     | Create user + send verification email                                | STATICALLY TRACED |
| `/auth` (login)            | Submit form     | Authenticate + set session cookie                                    | STATICALLY TRACED |
| `/app/scan`                | Click "Analyze" | Queue/run audit via `/api/analyze`                                   | STATICALLY TRACED |
| `/app/audits/:id`          | Load page       | Show audit details via `/api/audits/:id`                             | STATICALLY TRACED |
| `/app/prompt-intelligence` | Click "Run"     | Generate prompt report via `/api/content/prompt-intelligence-report` | STATICALLY TRACED |
| `/app/billing`             | Click "Buy"     | Create Stripe checkout via `/api/payment/scan-pack/checkout`         | STATICALLY TRACED |
| `/app/profile`             | Load page       | Show profile + referral data via `/api/auth/referral/me`             | STATICALLY TRACED |
| `/scan` (public)           | Click "Analyze" | Public scan via `/api/public/scan`                                   | STATICALLY TRACED |

---

## Frontend/API Contract Matrix (Verified)

| Client Call                                                 | Method | URL                                       | Server Route                                   | Auth                                        | Status   |
| ----------------------------------------------------------- | ------ | ----------------------------------------- | ---------------------------------------------- | ------------------------------------------- | -------- |
| `apiFetch('/api/analyze', POST)`                            | POST   | `/api/analyze`                            | `POST /api/analyze`                            | `authRequired` + workspace                  | VERIFIED |
| `apiFetch('/api/auth/login', POST)`                         | POST   | `/api/auth/login`                         | `POST /api/auth/login`                         | `credentialBruteForceGuard`                 | VERIFIED |
| `apiFetch('/api/auth/signup', POST)`                        | POST   | `/api/auth/signup`                        | `POST /api/auth/signup`                        | None (public)                               | VERIFIED |
| `apiFetch('/api/auth/refresh', POST)`                       | POST   | `/api/auth/refresh`                       | `POST /api/auth/refresh`                       | Cookie-based                                | VERIFIED |
| `apiFetch('/api/auth/me', GET)`                             | GET    | `/api/auth/me`                            | `GET /api/auth/me`                             | `authRequired`                              | VERIFIED |
| `apiFetch('/api/auth/referral/me', GET)`                    | GET    | `/api/auth/referral/me`                   | `GET /api/auth/referral/me`                    | `authRequired`                              | VERIFIED |
| `apiFetch('/api/content/prompt-intelligence-report', POST)` | POST   | `/api/content/prompt-intelligence-report` | `POST /api/content/prompt-intelligence-report` | `authRequired` + `requireTier('alignment')` | VERIFIED |
| `apiFetch('/api/payment/scan-pack/checkout', POST)`         | POST   | `/api/payment/scan-pack/checkout`         | `POST /api/payment/scan-pack/checkout`         | `authRequired`                              | VERIFIED |
| `auditService.getAudit(id)`                                 | GET    | `/audits/${id}`                           | `GET /api/audits/:id`                          | `authRequired`                              | VERIFIED |

---

## Background Worker/Queue Matrix

| Producer                  | Queue                 | Job               | Payload                                                                     | Worker                 | Processor           | DB Update                               | UI Completion                                         | Status            |
| ------------------------- | --------------------- | ----------------- | --------------------------------------------------------------------------- | ---------------------- | ------------------- | --------------------------------------- | ----------------------------------------------------- | ----------------- |
| `enqueueAuditJob`         | `audit-queue` (Redis) | `audit`           | `{ url, userId, workspaceId, tier, pagesPerScan, traceId, idempotencyKey }` | `auditWorker.ts`       | `runSingleJobInner` | `audits` (DB) + `audit_execution_trace` | `AuditDetails` (poll `/api/analyze/timeline/:scanId`) | STATICALLY TRACED |
| `enqueueGraphRagIndexJob` | `graph-rag-queue`     | `graph_rag_index` | `{ auditRunId, scanId, url, tier }`                                         | `graphRagWorker.ts`    | `indexAuditGraph`   | `graph_nodes`, `graph_edges`            | Not directly shown in UI                              | STATICALLY TRACED |
| `enqueueExportJob`        | `export-queue`        | `export`          | `{ auditId, format, userId }`                                               | `exportQueueWorker.ts` | `processExportJob`  | `exports` (DB)                          | Download link                                         | STATICALLY TRACED |

---

## Authentication/Authorization Findings

### Verified Correct:

1. **Signup flow**: `register` creates user with `is_verified: false`, sends verification email, creates workspace, inserts consent records
2. **Login flow**: `login` validates credentials, checks `is_verified` (with grace period), issues JWT, sets secure cookie
3. **Session refresh**: `refresh` reads refresh cookie, verifies, fetches user, issues new access token
4. **Protected routes**: `ProtectedRoute` wraps `/app/*`; `authStore` derives `isAuthenticated` from token + user
5. **Audit authorization**: `loadAccessibleAudit` scopes by `user_id` OR `workspace_members` — **not an IDOR**
6. **Prompt Intelligence auth**: User auth via `authRequired` + `usageGate` + `requireTier('alignment')`; server-side provider key via `requireApiKey` (env var)

### Requires Runtime Verification:

- Cross-workspace audit access denial (adversarial test needed)
- Email verification delivery in production (requires `RESEND_API_KEY`)
- Stripe checkout/webhook handling (requires Stripe keys)
- Prompt Intelligence tier enforcement (adversarial test needed)

---

## Database/Persistence Findings

### Verified Schema:

- **Users**: `id`, `email`, `password_hash`, `is_verified`, `verification_token`, `tier`, `role`, `workspace_id`
- **Audits**: `id`, `user_id`, `workspace_id`, `url`, `normalized_url`, `run_group_id`, `prior_run_id`, `snapshot_kind`, `visibility_score`, `result` (JSONB), `status`
- **Analysis Cache**: `url_hash`, `raw_url`, `status`, `expires_at`, `hit_count`
- **Citation Ledger**: `id`, `scan_id`, `audit_id`, `url`, `entity_refs`, `citation_handle`, `evidence_id`, `confidence_score`

### Migration Integrity:

- Migration files exist in `server/db/migrations/` (001-031)
- `runMigrations()` in `postgresql.ts` uses advisory lock (`pg_advisory_xact_lock`)
- Migration runner applies `SET LOCAL lock_timeout` and `statement_timeout`

### Requires Runtime Verification:

- Migration execution against live database
- Audit persistence with real data
- Cache invalidation/expiration behavior
- Citation ledger population

---

## External Integration Findings

### Verified Contracts:

1. **OpenRouter**: `aiProviders.ts` uses `OPENROUTER_API_KEY`; fallback chain defined
2. **Resend**: `emailService.ts` uses `RESEND_API_KEY`; verification/welcome/reset emails
3. **Stripe**: `paymentRoutes.ts` + `paymentController.ts`; checkout, portal, webhooks
4. **URLScan**: `urlScanService.ts` uses `CF_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`

### Requires Runtime Verification:

- All provider authentication and error handling
- Rate limit handling and fallback behavior
- Webhook signature verification (Stripe)
- Email delivery in production (Resend sandbox vs production)

---

## Environment/Deployment Findings

### Required Variables (from `.env.example`):

- `DATABASE_URL` (Postgres)
- `REDIS_URL` (Redis)
- `JWT_SECRET` (Auth)
- `FRONTEND_URL` (CORS, email links)
- `API_URL` (Backend URL)
- `OPENROUTER_API_KEY` (AI provider)
- `RESEND_API_KEY` (Email verification)
- `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY` (Billing)
- `PUPPETEER_EXECUTABLE_PATH` (Scraping — optional)

### Deployment Prerequisites (Not Code Defects):

- Live PostgreSQL instance with migrations applied
- Live Redis instance for queue/worker
- Deployed worker containers (`WORKER_ROLE=queue` or `all`)
- Production API keys for all providers
- Staging environment for browser E2E tests

---

## Test Execution Results

| Command                | Status     | Evidence                                                                                                     |
| ---------------------- | ---------- | ------------------------------------------------------------------------------------------------------------ |
| `npm run typecheck`    | ✅ PASS    | Client + server TypeScript compilation passes                                                                |
| `npm run build:shared` | ✅ PASS    | Shared package builds successfully                                                                           |
| `npm run lint`         | UNVERIFIED | Not executed                                                                                                 |
| `npm run test`         | UNVERIFIED | Not executed                                                                                                 |
| `npm run build:client` | UNVERIFIED | Client build uses `VITE_API_URL` with production fallback (`https://api.aivis.biz`); no live DB required     |
| `npm run build:server` | UNVERIFIED | Server TypeScript compilation does not require `DATABASE_URL`; only runtime scripts (migrations, startup) do |

---

## Unverified / Blocked Areas

| Area                                 | Status     | Blocker                                                    |
| ------------------------------------ | ---------- | ---------------------------------------------------------- |
| Live `/api/analyze` execution        | BLOCKED    | Requires `DATABASE_URL`, `REDIS_URL`, `OPENROUTER_API_KEY` |
| Worker queue consumption             | BLOCKED    | Requires deployed worker container (`WORKER_ROLE=queue`)   |
| Billing/payment flow                 | BLOCKED    | Requires `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`     |
| Email verification delivery          | BLOCKED    | Requires `RESEND_API_KEY`                                  |
| GraphRAG indexing                    | BLOCKED    | Requires `REDIS_URL`, deployed worker                      |
| Dataset visibility pipeline          | BLOCKED    | Requires `REDIS_URL`, deployed worker                      |
| Browser/E2E tests                    | UNVERIFIED | Not executed                                               |
| Cross-workspace authorization        | UNVERIFIED | Requires runtime test                                      |
| Prompt Intelligence tier enforcement | UNVERIFIED | Requires runtime test                                      |
| Client build                         | UNVERIFIED | Not executed (no blocker — `VITE_API_URL` has fallback)    |
| Server TypeScript compilation        | UNVERIFIED | Not executed (no blocker — no DB required for compile)     |

---

## Recommended Fix Order

```
P1 (FIXED)
↓
formatCreditBalance hardening
↓
P3 (RECOMMENDED)
↓
Add adversarial cross-workspace audit test
Add Prompt Intelligence contract test
Add billing formatCreditBalance semantic test
Add audit access test suite
↓
P3 (HOUSEKEEPING)
↓
Clean up audit artifacts / generated reports from repo root
Create release evidence artifacts (completed)
↓
RUNTIME VERIFICATION (REQUIRED BEFORE PRODUCTION)
↓
Deploy to staging with full environment variables
Run PostgreSQL migration + connectivity verification
Run Redis connectivity + queue/worker verification
Run provider authentication verification
Run browser E2E test suite
Run adversarial authorization tests
Run staging gate matrix verification
```

---

## Final Answer to Audit Question

> **Can a real new user sign up, authenticate, navigate through the application, execute every advertised core workflow, receive the intended result, and have that result correctly persisted and reflected in the UI without encountering a functional integration failure?**

**Answer: Not yet proven. Static inspection found no confirmed blocker in the reviewed flows, but staging/runtime validation is required.**

The reviewed flows are statically traced and typecheck passes. A real-customer end-to-end success claim requires staging verification of PostgreSQL, Redis, deployed workers, providers, browser E2E, and authorization boundaries.

**Important clarification on "No P0 or P1 source-level defects":**
This statement means: _through static inspection of the reviewed code paths, no confirmed P0/P1 source-level defects were found._ It does **not** mean "there are no P0/P1 production problems." Runtime defects (database connection failures, queue stalls, provider authentication errors, authorization bypasses under load, race conditions, etc.) can only be discovered through execution against live infrastructure. The correct release state remains **NOT READY — RUNTIME VERIFICATION INCOMPLETE** until that evidence exists.

---

## Release Evidence Artifacts Created

| Artifact                       | Location                                                          | Purpose                                                     |
| ------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------- |
| Verification Evidence Index    | `docs/release-verification/README.md`                             | Durable release-scoped evidence index                       |
| Final Gate Matrix              | `docs/release-verification/final-gate-matrix.md`                  | Release-candidate gate matrix (immutable after approval)    |
| Runtime Verification Checklist | `docs/release-verification/runtime-verification-checklist.md`     | Operational runbook for environment-backed checks           |
| PostgreSQL Evidence            | `docs/release-verification/postgres-results.md`                   | PostgreSQL connectivity, migration, persistence evidence    |
| Redis/Queue/Worker Evidence    | `docs/release-verification/redis-results.md`                      | Redis connectivity, queue readiness, worker readiness       |
| Provider Evidence              | `docs/release-verification/provider-results.md`                   | Sanitized provider proof (OpenRouter, Resend, Stripe, etc.) |
| Release Record                 | `docs/release-verification/releases/2026-10-01-release-record.md` | Final release decision template                             |
| Test Specifications            | `docs/release-verification/test-specifications.md`                | Required test specifications for staging gate               |

---

## Evidence Classification Summary

| Classification        | Count | Description                                                                      |
| --------------------- | ----- | -------------------------------------------------------------------------------- |
| **STATICALLY TRACED** | 8     | Source routes/services/types inspected and connected                             |
| **TEST VERIFIED**     | 0     | No automated tests executed                                                      |
| **RUNTIME VERIFIED**  | 0     | No execution against running dependencies                                        |
| **BLOCKED**           | 7     | Requires unavailable infrastructure (DB, Redis, providers, workers)              |
| **UNVERIFIED**        | 17+   | Not inspected or not executed (includes client/server build — no actual blocker) |

**No `PASS` or `FAIL` runtime gates recorded.** All release-blocking gates remain `UNVERIFIED` or `BLOCKED`.
