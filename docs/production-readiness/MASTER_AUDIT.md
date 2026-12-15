# AiVIS Master Production Readiness Audit

**Audit date:** 2026-12-15 (03:17–04:40 UTC)
**Auditor:** Claude (Opus 5.5), independent technical audit requested by the repository owner
**Repository commit audited:** `95f749afc084ff43afb2f46460ced0a627afa303` (main, "Merge pull request #294", 2026-12-14 22:12 -0500)
**Branch for remediation:** `claude/project-thread-fmc3wj`
**Git status at start:** clean (0 tracked modifications, 0 untracked files). 4,029 tracked files.

## Verdict: NOT READY

AiVIS is **not production ready** and should not be described as such. It is a large, actively running system
(prod serves real audits) with real evidence collection, but this audit found release-blocking defects that the
existing test suite could not see, because every database-backed test is skipped in CI.

Blocking reasons (per the release rules in the audit brief):

1. **Schema integrity (P0, fixed in this branch, needs prod confirmation).** Any single failing schema-patch
   statement aborted the migration transaction, so all 571 patch statements were silently rolled back on every
   boot. Measured on real Postgres 16: 534 of 571 reported "skipped", the rest rolled back by the aborted COMMIT.
   This is the root cause of the recurring "column exists in code but not in prod" incidents in project history.
2. **Paid tier cannot be provisioned on a DB created by this code (P0, fixed, prod state UNVERIFIED).** The
   `users_tier_canonical` CHECK omits `agency`, a tier sold through Stripe and PayPal.
3. **Unauthorized cross-tenant access (P1, fixed).** Any signed-in user could read, export and *rewrite*
   another tenant's knowledge-graph resolutions via `/api/graph/*/:scanId`. Proven over HTTP at HEAD
   (tenant B got HTTP 200 on tenant A's scan) and closed (now 404).
4. **Fresh-environment bootstrap is broken (P1, open).** The first-boot DDL batch fails on a clean database
   (33 statement errors, 7 persistent after repeated passes). Disaster recovery and new environments cannot be
   built from code.
5. **Deployment config does not start the workers it claims (P1, open, prod UNVERIFIED).** `railway.toml`'s
   queue-worker runs `queueEntry.js`, which starts only 4 consumers; the citation, cite-ledger,
   citation-verification, tracking and 9 other queue consumers are only started by `server.ts`, which that
   service never loads.
6. **Live production not verified by this audit.** The audit container cannot reach `aivis.biz` /
   `api.aivis.biz` (network allowlist). No claim in this report is based on production observation except where
   quoted from dated earlier checks in project notes, and those are labelled.

## What was verified, and how

| Evidence type | What ran | Result |
|---|---|---|
| Clean install | `npm ci` (root workspaces) | PASS (116 s) |
| Static + build gates | `npm run ci:local` (21 checks) on HEAD | 20 PASS, 1 FAIL (`test-client`: prerender test runs before client build; passes after build) |
| Gates after remediation | `npm run ci:local -- --skip test-client` + client vitest after build | 20/20 PASS, client 82 passed / 1 skipped |
| Server unit tests | vitest | 1,175 passed, 154 skipped, 13 todo (193 files, 19 skipped) |
| Real PostgreSQL 16.15 + pgvector | local cluster, port 5440 | Fresh bootstrap FAILS; patch path fixed and verified |
| Real Redis | local redis-server, port 6390 | Worker harness integration: PASS (SIGTERM drain, Redis-down startup) |
| DB-gated tests (normally skipped) | 11 files against real PG | 24 failures, all fixture/schema drift (see INTEGRATION_TEST_MATRIX) |
| Runtime API | built `dist/` server, `WORKER_ROLE=all`, two real users | Cross-tenant probes recorded before and after fix |
| Regression tests added | `server/src/tests/productionAuditRemediation.test.ts` | 12/12 PASS with real Postgres; 9 pass + 3 skip without DB |

Commands executed are listed in INTEGRATION_TEST_MATRIX.md.

## Scorecard

Scores are only given where this audit gathered evidence. A category without enough evidence is **UNVERIFIED**
and contributes nothing. The weighted total is therefore a floor, not an estimate.

| Category | Weight | Score | Basis |
|---|---:|---|---|
| AI citation integrity | 15% | 45 / 100 | Verifier called timeouts and bot-blocks "hallucinated" and had no SSRF guard; legacy tester counted outages as "not mentioned" (both fixed). Multi-model path separates statuses correctly. Two parallel ledgers (`citation_ledger`, `cite_ledger`) are trigger-protected (append-only). |
| Evidence provenance and ledger | 15% | 40 / 100 | Immutability triggers exist on `citation_ledger`, `cite_ledger`, `fix_artifacts`, `audit_events`. But patch rollback bug meant evidence columns never reached existing DBs; `methodology_version` back-filled to `'2026.1'` for audits whose real version is unknown. |
| AI platform integrations | 10% | UNVERIFIED | No provider keys or egress in the audit container. Only failure-path code reviewed. |
| Entity intelligence | 10% | UNVERIFIED (code review only) | Graph tenant leak fixed; `/subject-resolution` and entity-name routes read global tables (open). |
| Visibility scoring integrity | 10% | 50 / 100 | Score version recorded on snapshots; `check:scoring-authority` passes only against a ratchet baseline of 789 legacy hits; dead `aiController` asks an LLM to invent a score from a URL (unmounted). |
| API and backend reliability | 10% | 45 / 100 | Gates green; `server.ts` is 25,867 lines with 159 inline routes; fresh DB bootstrap broken. |
| PWA functionality | 10% | 55 / 100 (static only) | SW never caches API or HTML; logout clears token but not in-memory report state; no browser install/offline test run. |
| Security and tenant isolation | 10% | 40 / 100 | Proven IDOR (fixed); SSRF in verifier (fixed); prod-only scraper guard is hostname-only; adversarial tenant DB test cannot run (fixture rot). |
| Billing and entitlements | 5% | 35 / 100 | Stripe: signature + serializable event reservation (good). PayPal: no event dedupe; Agency tier blocked by DB constraint (fixed). |
| Deployment and observability | 5% | 30 / 100 | Worker entrypoint gap; `/api/health` commit stale in prod (earlier notes); deploy not observable from here. |

**Weighted score over verified categories only: 35.0 of 80 possible weight points (20 points UNVERIFIED) → not a passing grade, and
the release class is NOT READY regardless of the average because of open P1s and an unverified production state.**

## Findings summary

| ID | Sev | Title | Status |
|---|---|---|---|
| PR-P0-01 | P0 | Schema patch: one failing statement rolls back every patch | **Fixed + tested** |
| PR-P0-02 | P0 | `users_tier_canonical` forbids the sold `agency` tier | **Fixed + tested** (prod constraint UNVERIFIED) |
| PR-P1-01 | P1 | Fresh-database bootstrap fails (33 errors, 7 persistent) | Open |
| PR-P1-02 | P1 | Provider errors counted as "not mentioned" in mention rate | **Fixed + tested** |
| PR-P1-03 | P1 | Citation verifier SSRF and timeout→"hallucinated" | **Fixed + tested** |
| PR-P1-04 | P1 | Cross-tenant graph read/rewrite via `/api/graph/*/:scanId` and unscoped `/search` | **Fixed + tested + HTTP-proven** |
| PR-P1-05 | P1 | Fabricated `AggregateRating` (4.8★/47, 4.6★/1) in public structured data | **Fixed** |
| PR-P1-06 | P2 | `queueEntry.ts` (repo's queue-worker entry) does not start citation/cite-ledger/verification consumers. Production has no queue-worker service (5 Railway services; web runs `entry.mjs` → `server.ts`), so prod is unaffected | Partly fixed in #297 (citation + verification); cite-ledger still missing. Prod: confirm `[Workers] Queue workers started` in Lucent-Pictor_ioT logs |
| PR-P1-07 | P1 | DB integration tests rotted; tenant-isolation adversarial test cannot run | Open |
| PR-P1-08 | P1 | Production not reachable from audit environment; no live verification | Open (environment) |
| PR-P2-* | P2 | 11 reliability/UX/billing items | Open, see REMEDIATION_PLAN |
| PR-P3-* | P3 | 6 debt items | Open |

Full detail, per-finding evidence and regression tests: REMEDIATION_PLAN.md.

## Known limitations of this audit

- No live production access (network allowlist). Production behaviour is UNVERIFIED.
- No AI provider credentials; provider success paths are UNVERIFIED. Provider *failure* handling was reviewed in code.
- No browser PWA run (install, update, offline). PWA findings are static analysis of `sw.js`, the manifest and stores.
- No payment-provider sandbox; billing findings are code review plus DB constraint evidence.
- Python citation service, Cloudflare Workers and the MCP/x402 gateway were not exercised.
- The audit was time-boxed to one session; dozens of route modules were not individually reviewed for IDOR.
  The graph routes were found by targeted search, which suggests a full route-by-route ownership review is warranted.
