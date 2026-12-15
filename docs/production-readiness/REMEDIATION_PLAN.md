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

## Open — P1

| ID | Finding | Minimal safe remediation | Regression test |
|---|---|---|---|
| PR-P1-01 | Clean DB bootstrap fails (no-pgvector abort; `audits.entity_id` index before column; 7 persistent errors) | Baseline migration from a prod `pg_dump --schema-only`; make pgvector failure truly optional; CI job that boots on empty Postgres | CI: empty PG → `/api/readiness` 200 and zero DDL errors |
| PR-P1-06 | Downgraded to P2 (15 Dec): `queueEntry.ts` starts 4 consumers, but production runs no queue-worker service (Railway: Redis, Lucent-Pictor_ioT, Python-Citation-Service, Postgres, PgBouncer). The web service loads `server.ts`, which starts all queue consumers when Redis is up and `ENABLE_QUEUE`/`ENABLE_AUDIT_WORKER`/queue `WORKER_ROLE` is set | #297 adds citation + verification to `queueEntry.ts`; add `startCiteLedgerWorker`/`stopCiteLedgerWorker` too. Confirm in prod logs: `[Workers] Queue workers started (…citation/cite-ledger…)` vs `Queue-core workers skipped` | Boot test asserting each queue has a registered consumer |
| PR-P1-07 | DB-gated test suites rotted (24 failures) and never run | Fix fixtures (`organization_id`, payments columns, Redis mock), then run them in `ci:local` with a disposable Postgres + Redis | The suites themselves |
| PR-P1-08 | No live production verification possible from the audit environment | Run `verify:deployment:prod` and a scripted two-tenant probe from a session in the `aivis` cloud environment (allows `aivis.biz`) or via Remote Control | Smoke test output attached to the release |

## Open — P2

| ID | Finding | Location |
|---|---|---|
| PR-P2-01 | Hash-fallback embeddings drive `out_of_context` / `overgeneralized` problem types | `citationVerifier.ts` `diagnoseProblemType` |
| PR-P2-02 | Verifier marks `citation_results` verified even if its evidence row failed to persist | `citationVerificationWorker.ts` |
| PR-P2-03 | `methodology_version` back-filled to `'2026.1'` for audits with unknown version | `postgresql.ts` ~L3090 |
| PR-P2-04 | PayPal webhook: no event-id dedupe; replayed capture → endless 500 retries | `paypalRoutes.ts` |
| PR-P2-05 | PayPal verification passes without `PAYPAL_WEBHOOK_ID` outside production | `paypalService.ts` |
| PR-P2-06 | Graph entity/subject routes read global tables (possible cross-tenant data) | `graphRoutes.ts` |
| PR-P2-07 | Scraper SSRF check: production-only, hostname-only, no DNS rebinding defence | `scraper.ts` ~L2248 |
| PR-P2-08 | Logout leaves in-memory report + workspace stores; multi-account leak in same tab | `authStore.ts`, `analysisStore.ts` |
| PR-P2-09 | SW serves install-time shell for any non-OK/redirected navigation (stale chunks) | `client/public/sw.js` |
| PR-P2-10 | JWT in `localStorage` | `authStore.ts` |
| PR-P2-11 | `railway.toml` and `railway.json` disagree (healthcheck path); multi-service tables may be ignored | repo root |

## Open — P3

| ID | Finding |
|---|---|
| PR-P3-01 | `ci:local` runs `test-client` before `build-client`; prerender test fails on a clean tree |
| PR-P3-02 | Dead `controllers/aiController.ts` + `routes/aiRoutes.ts` (unmounted) prompt an LLM to invent scores — delete |
| PR-P3-03 | Duplicate modules: two `evidenceLedger.ts`, three `entityClarity.ts`; two Dockerfiles |
| PR-P3-04 | `server.ts` 25,867 lines with 159 inline routes; `postgresql.ts` 11.7k lines with three schema authorities |
| PR-P3-05 | ~150 historical reports and probe scripts at repo root; committed `.d.ts` drift in `shared/types` |
| PR-P3-06 | `Boolean(import.meta.env.VITE_AUTOSCOREFIX_SIMULATE_FAILURE)` treats `"0"` as on |

## Suggested order

1. Deploy this branch; read the first boot's `Schema patch complete` line and the `users_tier_canonical` definition in prod.
2. PR-P1-06: read the Lucent-Pictor_ioT startup log for `Queue workers started` vs `Queue-core workers skipped`; that decides whether citation verification runs at all.
3. PR-P1-07 + PR-P1-01 together (a disposable-Postgres CI job unblocks both).
4. PR-P1-08 live smoke from the `aivis` environment.
5. P2 security items (06, 07, 04, 05), then the rest.
