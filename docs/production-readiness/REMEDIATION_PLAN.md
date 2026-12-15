# Remediation Plan

Severity: P0 security/data/billing/outage · P1 core function broken or misleading · P2 reliability/UX · P3 debt.
"Fixed" means changed in branch `claude/project-thread-fmc3wj`, with a regression test, and the full
`ci:local` gate set re-run green. Production effect is UNVERIFIED until deployed and the boot log is read.

## Fixed in this branch

### PR-P0-01 Schema patch rollback
- **File:** `server/src/services/postgresql.ts` — `runMigrations()` patch loops; new `queryInSavepoint()`.
- **Actual:** first failing patch statement aborted the transaction; all later statements failed; COMMIT became ROLLBACK.
- **Expected:** a failing patch statement is skipped; the rest apply and commit.
- **Root cause:** per-statement `try/catch` inside one transaction without savepoints.
- **Evidence:** real PG boot log 37 applied / 534 skipped → 566 applied / 5 skipped.
- **Impact:** schema changes silently never reached existing databases (matches production incidents).
- **Remediation:** `SAVEPOINT` / `ROLLBACK TO SAVEPOINT` around each of the 52 patch statements calls.
- **Regression test:** `productionAuditRemediation.test.ts` › savepoint test (real PG). **Result: PASS.**

### PR-P0-02 `agency` tier forbidden by DB constraint
- **File:** `postgresql.ts` first-boot DDL `users_tier_canonical`; new patch statement re-creating it.
- **Actual:** `CHECK (tier IN ('observer','starter','alignment','signal','scorefix'))`.
- **Expected:** every `CanonicalTier` accepted.
- **Evidence:** `auditAccess.db.test.ts` insert of `agency` user rejected on real PG.
- **Impact:** Agency purchases cannot be provisioned on DBs carrying this constraint. Prod UNVERIFIED.
- **Regression test:** constraint test (real PG). **PASS.** Constraint observed updated on the audit DB.
- **Follow-up:** query prod for the constraint and for paying Agency customers whose `users.tier` is not `agency`.

### PR-P1-02 Provider outages counted as "not mentioned"
- **Files:** `server/src/services/citationTester.ts` (`calculateCitationSummary`, error rows, suppressed rows), `shared/types/index.ts` (`AICitationResult.measurement_status`).
- **Actual:** error rows `mentioned:false` were in the mention-rate denominator.
- **Expected:** only real observations count; failures reported separately.
- **Remediation:** rows tagged `provider_error` / `suppressed`; summary adds `results_measured`, `results_provider_error`, `results_suppressed`, `mention_rate_status`.
- **Regression tests:** 3 unit tests. **PASS.**
- **Follow-up:** make `mention_rate` `null` when `not_measured` and show it in the UI; handle empty/malformed provider responses the same way.

### PR-P1-03 Verifier SSRF and false "hallucinated"
- **File:** `server/src/services/citationVerifier.ts` (`fetchPublicUrl`, `classifyExistence`, `httpExistenceCheck`, `verifyCitation`).
- **Actual:** no host check; timeouts/403/429/5xx and unfetchable content → `hallucinated`.
- **Expected:** private targets refused; only 404/410 mean "does not exist"; other failures are `unreachable` with verdict `error`.
- **Regression tests:** classification + 5 private-target refusals. **PASS.**

### PR-P1-04 Cross-tenant graph access
- **File:** `server/src/routes/graphRoutes.ts` (`userCanAccessScan`, `denyUnlessScanAccess`; 5 scan routes + `/search`).
- **Evidence:** HTTP 200 for a non-owner at HEAD; 404 after. See SECURITY_AUDIT.md.
- **Regression test:** owner/outsider/invalid-id test (real PG). **PASS.**

### PR-P1-05 Fabricated star ratings in structured data
- **Files:** `client/src/views/PricingPage.tsx`, `client/src/pages/AboutPage.tsx`, `client/src/seo/schemaRegistry.ts`.
- **Actual:** `AggregateRating` 4.8 from 47 reviews (Pricing, About) and 4.6 from 1 rating (registry); no reviews data source exists in the schema.
- **Expected:** no rating markup until real, sourced reviews exist (Google review-snippet policy; audit brief §13).
- **Remediation:** removed the three blocks. **Verification:** client typecheck, lint, tests, build PASS.
- **Not changed:** `PublicReportPage.tsx` emits a `Review` whose `ratingValue` is the audit's visibility score. It is real data but presents a score as a review rating; recommend removing (P2).

## Round 2 (2026-12-15, PRs #297–#302)

| ID | Change | Regression test | Result |
|---|---|---|---|
| PR-P1-01 | First-boot DDL applied per statement in savepoints until stable (#299). Legacy-column statements guarded, tenant RLS helper skips tables without `tenant_id`, `inc033` jsonb cast (#301) | Empty-DB boot: 573/573 patch, hash recorded | PASS |
| PR-P1-06 | `queueEntry.ts` starts citation, verification and cite-ledger workers (#297) | Prod boot log | Confirmed |
| PR-P1-07 | Fixtures match real schema (#299, #300). `ci:local test-server-db` migrates once, then runs the suite on `TEST_DATABASE_URL`; reports SKIPPED without it (#301) | Whole server suite on empty PG16 | 1,226 pass, 0 fail (×2) |
| x402 | Account required before payment; `payments.user_id`, `paid_jobs.limits` (#300) | `x402AccountRequired`, `mcpToolsAccessToken`, `paidJobs.integration` | PASS |
| memory | `memory_archives.embedding` 768 → 1536 (#299) | `memory/integration` | PASS |
| PR-P2-02 | Verifier flags `evidence_persisted`; worker fails the job instead of stamping verified (#302) | `citationVerificationPersistence` | PASS |
| PR-P2-03 | Removed the `'2026.1'` methodology back-fill; unknown stays NULL and out of the index (#302) | n/a (data rule) | Note: rows already stamped in prod cannot be told apart |
| PR-P2-04 | PayPal webhook event-id dedupe; capture webhook marks our own payment row instead of re-capturing (#302) | `paypalWebhook` | PASS |
| PR-P2-05 | No `PAYPAL_WEBHOOK_ID` → reject; explicit non-prod opt-in only (#302) | `paypalWebhook` | PASS |
| PR-P2-06 | `/relationships`, `/visibility-events`, `/content-pages` filtered to caller's scans; `/subject-resolution` needs a contributing scan (#302) | `productionAuditRemediation` › entity rows | PASS (real PG) |
| PR-P2-07 | Scraper guard runs in every environment and resolves DNS (#302). Residual: resolve-then-fetch TOCTOU (no IP pinning) | `scraperSsrfGuard` | PASS |
| PR-P2-08 | Logout runs registered store resets and purges `aivis-analysis` / `aivis-workspace` (#302) | client `logoutCleanup` | PASS |

## Round 3 (2026-12-15 evening)

### Body/query id sweep (completes the PR-P2-12 route review)

Method: every `req.body.*Id`, `req.query.*Id` and destructured `*Id`/`*_id` read in `server.ts`, `routes/*` and
`controllers/*` (58 sites) was traced to the query or service it feeds.

| Route | Problem | Fix | Test |
|---|---|---|---|
| `GET /api/github-app/callback` | **P1.** `installation_id` comes from the query string. Any user holding a valid state for their own account could name another customer's installation; `saveInstallation` re-assigned it (`ON CONFLICT … SET user_id`), giving read access to their repos (`/tree`, `/file`) and PR creation | Only claim an installation with no AiVIS owner (missing, or the webhook's GitHub-id placeholder created within 15 min) or one the caller already owns | `readinessRound3.test.ts` |
| `POST /v1/projects` | `repo_installation_id` from the body was stored unchecked; the PR worker acts through it | Must be a non-suspended installation the caller owns, else 403 | same |
| `POST /v1/pr` | Fix loaded by id with no org or project check (leaked issue title/severity into a PR in the caller's repo) | Fix must belong to an audit of the named, org-owned project | same |
| `POST /v1/fix` | `project_id` not tied to the issue | Issue must belong to that project | same |
| `GET /api/benchmarks/leaderboard` | **Unauthenticated**, commented "anonymised", returned URL, page title and domain of every tenant's audits | Returns rank, score, niche only (no client caller) | same |
| `GET /api/benchmarks/export` | Filter cohorts matched every tenant's audits and exported URL + title | Limited to audits the caller can access, for both cohort kinds | same |
| `POST /api/citations/existence` | `auditId` linked the scan run to any audit; query insights are authorised through that link | Must be an accessible audit (UUID), else 404 | type-checked |
| MCP `export_audit` / remediation, ALOE routes | Filtered `audits.status = 'complete'`, but the worker writes `completed`: these never found a normal audit | `status IN ('complete','completed')` | same |

Checked and fine: `queryScanRoutes` (write-only analytics), `pipelineRoutes`, deterministic loop, simulation,
`webMcp` PR (user + workspace filter), cite-ledger multimodal (`loadAccessibleAudit`), assistant (user + workspace),
citation verification (write-only), external API v1 compiler, citation prompt ledger, ecommerce (user-scoped),
portfolio bulk fix, GSC (`getPropertyForUser`), team assignments (membership check), share events, internal
worker routes (worker secret), cohort ownership checks. Left as designed: badge `uid` (public badges), OAuth
`client_id`, PayPal return ids. Low risk, not changed: `/api/probe/*` attach an arbitrary `scanId` to telemetry
(GraphRAG telemetry is unwired by owner decision).

### Browser worker (`workers/browser-worker`)

- Fail-open auth: with no `BROWSER_WORKER_SECRET`, extract, retrieve and the KV read/write/delete API accepted
  anyone. Live check 15 Dec: an unauthenticated extract returned 200. Now fails closed. **Owner: set the
  worker secret (same value as Railway `CF_BIX_WORKER_SECRET`) before this deploys.**
- `kv_bound:false` live: `wrangler.jsonc` binds `BIX_AIVIS`, the code read only `KV`/`browse_con`. Fixed.
- Prod `CF_BIX_WORKER_URL` named a non-existent worker (`aivis.…workers.dev`, Cloudflare 1042). Owner to set
  `https://browser-worker.steep-brook-7ce4.workers.dev` (verified live: health 200, extract 200).

### Findings closed

| ID | Outcome |
|---|---|
| PR-P2-01 | Fixed. Relevance counts only when claim and chunks are real embeddings from one model; otherwise `relevance_method = fallback_hash` and the diagnosis is the new `unsupported` (no invented out_of_context/overgeneralized split) |
| PR-P2-09 | Fixed. The SW returns the server's own response for non-OK or redirected HTML; the install-time shell is used only on network failure. SW v26 |
| PR-P2-10 | Downgraded to P3, not changed. The stored token is the 15-minute access token (`ACCESS_TOKEN_TTL` is unset in prod, so the 15m default applies; prod's `JWT_EXPIRE=7d` is read by no code); refresh lives in an httpOnly cookie, and the API already accepts the httpOnly `aivis_session` cookie with CSRF. An XSS could still call the refresh endpoint with the cookie, so moving the access token out of localStorage alone would not stop an XSS acting as the user; CSP is the control that matters. Full cookie-only migration touches ~36 client files |
| PR-P2-11 | Re-classified as an owner deadline. Railway says config as code (`railway.json`/`railway.toml`) is deprecated, works until **2027-01-01**, and describes one deployment per file; `[services.*]` tables are not a Railway feature, so `railway.toml`'s multi-service layout was never deployed (prod is one service, `WORKER_ROLE=all`). Confirmed on Railway 15 Dec: the service uses `/railway.json` (Dockerfile `ops/docker/Dockerfile`, health `/api/live`, start command from the dashboard); `railway.toml` is unused and now says so at the top. Before 2027-01-01 move these settings to the dashboard or Railway's IaC (`.railway/railway.ts`) |
| PR-P3-07 | Not changed. `audit_export_jobs` ordering was fixed in #305. The `inc049`/`inc050` collision only affects empty databases and the GraphRAG telemetry tables that stay unwired. Editing those arrays would change their hashes and re-run `ALTER TABLE entity_edges RENAME` in prod, so a fix needs a new guarded patch, not an edit |

### AI probe failures

- `x-ai/grok-4.3` "timed out after 9800ms" in Triple-Check: `callAIProvider` split every budget 70/30 for a retry,
  even with `retryOnTimeout: false`, so the 14 s budget became 9.8 s. The first attempt now gets the whole budget
  when no retry will run.
- `openai/gpt-5-mini` empty content with `finish_reason=length`: reasoning tokens count against `max_tokens`
  (OpenRouter reasoning-tokens guide). Reasoning models (`openai/gpt-5*`, `openai/o*`, `z-ai/glm-*`) now send
  `reasoning: { effort: "low" }` in `openrouterPrompt`, `openRouterChat`, the query reality tester and web search.
  Not yet confirmed live.

## Open — P1

| ID | Finding | Minimal safe remediation | Regression test |
|---|---|---|---|
| ~~PR-P1-01~~ | Closed in round 2. Was: Clean DB bootstrap fails (no-pgvector abort; `audits.entity_id` index before column; 7 persistent errors) | Baseline migration from a prod `pg_dump --schema-only`; make pgvector failure truly optional; CI job that boots on empty Postgres | CI: empty PG → `/api/readiness` 200 and zero DDL errors |
| ~~PR-P1-06~~ | Closed in round 2. Was: Downgraded to P2 (15 Dec): `queueEntry.ts` starts 4 consumers, but production runs no queue-worker service (Railway: Redis, Lucent-Pictor_ioT, Python-Citation-Service, Postgres, PgBouncer). The web service loads `server.ts`, which starts all queue consumers when Redis is up and `ENABLE_QUEUE`/`ENABLE_AUDIT_WORKER`/queue `WORKER_ROLE` is set | #297 adds citation + verification to `queueEntry.ts`; add `startCiteLedgerWorker`/`stopCiteLedgerWorker` too. Confirm in prod logs: `[Workers] Queue workers started (…citation/cite-ledger…)` vs `Queue-core workers skipped` | Boot test asserting each queue has a registered consumer |
| ~~PR-P1-07~~ | Closed in round 2. Was: DB-gated test suites rotted (24 failures) and never run | Fix fixtures (`organization_id`, payments columns, Redis mock), then run them in `ci:local` with a disposable Postgres + Redis | The suites themselves |
| PR-P1-08 | No live production verification possible from the audit environment | Run `verify:deployment:prod` and a scripted two-tenant probe from a session in the `aivis` cloud environment (allows `aivis.biz`) or via Remote Control | Smoke test output attached to the release |

## Open — P2

| ID | Finding | Location |
|---|---|---|
| PR-P2-01 | Hash-fallback embeddings drive `out_of_context` / `overgeneralized` problem types | `citationVerifier.ts` `diagnoseProblemType` |
| ~~PR-P2-02~~ (fixed, round 2) | Verifier marks `citation_results` verified even if its evidence row failed to persist | `citationVerificationWorker.ts` |
| ~~PR-P2-03~~ (fixed, round 2) | `methodology_version` back-filled to `'2026.1'` for audits with unknown version | `postgresql.ts` ~L3090 |
| ~~PR-P2-04~~ (fixed, round 2) | PayPal webhook: no event-id dedupe; replayed capture → endless 500 retries | `paypalRoutes.ts` |
| ~~PR-P2-05~~ (fixed, round 2) | PayPal verification passes without `PAYPAL_WEBHOOK_ID` outside production | `paypalService.ts` |
| ~~PR-P2-06~~ (fixed, round 2) | Graph entity/subject routes read global tables (possible cross-tenant data) | `graphRoutes.ts` |
| ~~PR-P2-07~~ (fixed, round 2) | Scraper SSRF check: production-only, hostname-only, no DNS rebinding defence | `scraper.ts` ~L2248 |
| ~~PR-P2-08~~ (fixed, round 2) | Logout leaves in-memory report + workspace stores; multi-account leak in same tab | `authStore.ts`, `analysisStore.ts` |
| PR-P2-09 | SW serves install-time shell for any non-OK/redirected navigation (stale chunks) | `client/public/sw.js` |
| PR-P2-10 | JWT in `localStorage` | `authStore.ts` |
| PR-P2-12 | **New.** RLS is FORCEd on every public table with almost no policies, so it only "works" because the app role bypasses RLS. Isolation is application-only. Confirm with `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;` on prod, then either write real policies or stop forcing RLS | `postgresql.ts` patch DO block (FORCE on all tables) |
| PR-P2-11 | `railway.toml` and `railway.json` disagree (healthcheck path); multi-service tables may be ignored | repo root |

### PR-P2-12 follow-up: route-by-route ownership review (2026-12-15)

Method: every Express route with a path parameter in `server/src/routes/*` and `server.ts` (137 routes) was
listed by script. Each handler, or the controller it calls, was checked for an owner filter (`user_id`,
`userCanAccessAudit`, `userCanAccessScan`, workspace membership, signed tokens). Routes that take ids only in the
body or query string were not swept this way.

| Route | Problem | Fix | Test |
|---|---|---|---|
| `GET /api/brag/:auditId` | Any signed-in user could read any audit's BRAG trail | `userCanAccessAudit`, else 404 | `tenantRouteOwnership.test.ts` |
| `GET /api/traces`, `GET /api/traces/:id` | Listed and returned every user's execution traces | Scoped to `user_id` of the caller | same |
| `GET /api/query/:queryId/insights` | Any signed-in user could read another tenant's query results | Ownership through `scan_runs.audit_id` | same |
| `GET /api/public/audit/ledger/:traceId/{events,projection,verify}` | **Unauthenticated**: served the pipeline ledger (URL, scores) of private audits by request id | Only homepage artifact sessions are public, matching `/audit/session/:id`; else 404 | same |
| `GET /api/visibility-intelligence/ledger/:traceId/{events,projection}` | Any signed-in user could read any scan's events and projection. A duplicate, unreachable `events` route was removed | `userCanAccessScan`, else 404 | same |
| `GET /api/scorefix/import/zip/:sessionId/*` | Uploaded source ZIPs were readable by any user who had the session id | Session is bound to the uploader | type-checked; random UUID ids made it low risk |
| `GET /api/payment/solana/:paymentId` | Unauthenticated status lookup returned the payer's `user_id` | `user_id` dropped from the response | n/a |

Checked and fine: citation tests/evidence/schedules/niche ranking, domain audits, BIX routes (`loadAccessibleAudit`),
MCP job routes (access token), internal compiler routes (fail-closed key), `/api/workers/*` (auth plus admin key in `server.ts`), agent definitions (static registry),
public homepage trace sessions.

Left open, lower risk:
- `GET /api/visibility/stream/:runId` has no owner. By design, runs are cached per domain per day and shared,
  and run ids are random UUIDs.
- `GET /api/mentions/influence/entity/:entityId` reads the shared `graph_entities` graph by design.

## Open — P3

| ID | Finding |
|---|---|
| PR-P3-01 | `ci:local` runs `test-client` before `build-client`; prerender test fails on a clean tree |
| PR-P3-02 | Dead `controllers/aiController.ts` + `routes/aiRoutes.ts` (unmounted) prompt an LLM to invent scores — delete |
| PR-P3-03 | Duplicate modules: two `evidenceLedger.ts`, three `entityClarity.ts`; two Dockerfiles |
| PR-P3-04 | `server.ts` 25,867 lines with 159 inline routes; `postgresql.ts` 11.7k lines with three schema authorities |
| PR-P3-05 | ~150 historical reports and probe scripts at repo root; committed `.d.ts` drift in `shared/types` |
| PR-P3-07 | `inc049`/`inc050` assume a TEXT-keyed telemetry `entity_nodes`, but the bootstrap creates a UUID-keyed one; `audit_export_jobs` is created after the export worker's first reconcile. Both are empty-DB only (prod recorded these patches) |
| PR-P3-06 | `Boolean(import.meta.env.VITE_AUTOSCOREFIX_SIMULATE_FAILURE)` treats `"0"` as on |

## Suggested order

1. Deploy this branch; read the first boot's `Schema patch complete` line and the `users_tier_canonical` definition in prod.
2. PR-P1-06: read the Lucent-Pictor_ioT startup log for `Queue workers started` vs `Queue-core workers skipped`; that decides whether citation verification runs at all.
3. PR-P1-07 + PR-P1-01 together (a disposable-Postgres CI job unblocks both).
4. PR-P1-08 live smoke from the `aivis` environment.
5. P2 security items (06, 07, 04, 05), then the rest.
