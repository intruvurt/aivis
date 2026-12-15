# AiVIS Master Production Readiness Audit

**Audit date:** 2026-12-15 (03:17–04:40 UTC)
**Auditor:** Claude (Opus 5.5), independent technical audit requested by the repository owner
**Repository commit audited:** `95f749afc084ff43afb2f46460ced0a627afa303` (main, "Merge pull request #294", 2026-12-14 22:12 -0500)
**Branch for remediation:** `claude/project-thread-fmc3wj`
**Git status at start:** clean (0 tracked modifications, 0 untracked files). 4,029 tracked files.

## Status update: 2026-12-15 ~19:00 UTC (round 3; main = b2994f3 plus this round's PR)

**Verdict: still NOT READY, but close.** Every finding left open after round 2 is now fixed, downgraded with evidence,
or waiting on an owner step. The remaining blockers are owner actions, listed below. No known code defect blocks
release once this round's PR is merged and deployed.

New since round 2:

- **Live production evidence (PR-P1-08, now partially closed).** The owner's PC ran checks against prod all day:
  health ready, sign-in, `/status`, boot logs, deploy fingerprints, and six real audits (aivis.biz ×4,
  coupleup.xyz, nike.com earlier). Each report was checked against its stored result. PRs #309 to #313 fixed what
  was wrong, and later runs confirmed the fixes live. A scripted two-tenant probe against prod has still not been run.
- **Body/query id sweep done** (REMEDIATION_PLAN "Round 3"). It found a GitHub App installation takeover (P1),
  unchecked installation and fix ids on `/v1`, an unauthenticated "anonymised" leaderboard that listed every
  tenant's audited URLs, and a cross-tenant cohort export. All fixed in this round's PR.
- **Browser worker**: open to unauthenticated callers (live 200), storage unbound, and pointed at the wrong host
  in prod. Code fixed; owner must set the URL and the worker secret.
- PR-P2-01 and PR-P2-09 fixed. PR-P2-10 downgraded to P3 with evidence. PR-P2-11 confirmed against Railway
  (deadline 2027-01-01). PR-P3-07 left as is, with the reason recorded.
- AI probes: the Grok 9.8 s cut-off (a budget split bug) is fixed. gpt-5-mini/GLM empty answers are fixed
  by a reasoning budget, not yet confirmed live.

Re-scored (all ten categories now have evidence):

| Category | Weight | Round 2 | Now | Basis |
|---|---:|---|---|---|
| Evidence provenance and ledger | 15% | 60 | 70 | Late live-check results no longer erased by job completion (#313). Live reports reconciled against stored rows |
| AI citation integrity | 15% | 55 | 65 | Mention and domain-citation rules fixed and confirmed live (#309–#311). P2-01 fixed. Probe reuse and attachment fixed |
| API and backend reliability | 10% | 60 | 65 | Job-completion overwrite and AI timeout split fixed. Prod boot and deploys read |
| Security and tenant isolation | 10% | 55 | 60 | Path, body and query sweeps complete, 5 new cross-tenant gaps closed. Capped: prod DB still superuser until the owner's cutover |
| Billing and entitlements | 5% | 55 | 55 | No new evidence |
| Deployment and observability | 5% | 40 | 50 | Prod config confirmed. Two misconfigs found (worker URL, unused railway.toml). Config-as-code EOL 2027-01-01 |
| PWA functionality | 10% | 60 | 65 | SW stale-shell fix (no browser run) |
| Visibility scoring integrity | 10% | 50 | 65 | Page-load, schema, robots, ecommerce and preliminary-label errors fixed and confirmed on live runs |
| AI platform integrations | 10% | UNVERIFIED | 55 | Live: OpenRouter multi-model probe (6–7 of 8 models), You.com 200, query generation via claude-sonnet-4.5, Geekflare key works. Browser worker down in prod (URL); gpt-5-mini fix unconfirmed |
| Entity intelligence | 10% | UNVERIFIED | 50 | Live: entity profile and alias fixes (founder names, slogan, www). AI still confuses aivis.biz with another "Aivis" |

**Weighted: 61.5 of 100** (round 2: 44.5 of 80 verified). That is not a passing grade under the brief's release
rules, so the verdict stays NOT READY.

Owner steps that move it to "ready with known P2/P3 items":
1. Merge this round's PR after setting the browser-worker secret (same value as Railway `CF_BIX_WORKER_SECRET`), and set
   `CF_BIX_WORKER_URL=https://browser-worker.steep-brook-7ce4.workers.dev`.
2. Run the least-privilege DB role cutover (DB_ROLE_CUTOVER.md).
3. Move Railway settings off config as code before 2027-01-01.
4. One scripted two-tenant probe against prod (closes PR-P1-08).

## Status update: 2026-12-15 ~05:00 UTC (main after PRs #296–#300, plus open #301 and #302)

**Verdict for current main: still NOT READY**, but every P0 and the code-side P1s are now closed. The gap is
mostly verification, not known broken code:

| Item | State now | Evidence |
|---|---|---|
| PR-P0-01 patch rollback | Fixed, **confirmed in prod** | Prod boot log (build f1019256) records patch hash `a6943acc00aca8b8`, which I recomputed from #296's `patchStatements`. The runner records a hash only when every statement succeeds |
| PR-P0-02 `agency` tier | Fixed, **confirmed in prod** | Owner ran `pg_get_constraintdef` on prod: CHECK lists `agency` |
| PR-P1-01 empty-DB bootstrap | Fixed for the bootstrap and main patch (#299, #301) | Empty PG16: 573/573 patch statements, hash recorded. Residual: `inc049`/`inc050` entity-graph tables collide with bootstrap shapes (now PR-P3-07) |
| PR-P1-06 worker entrypoint | Closed | #297 merged (citation, verification, cite-ledger); prod log shows all three workers started in Lucent-Pictor_ioT |
| PR-P1-07 DB-gated tests | Fixed (#299, #300, #301) | `TEST_DATABASE_URL=<empty PG16> npm run ci:local -- --only test-server-db`: 1,226 passed, 0 failed, run twice on new databases. Includes the adversarial tenant-isolation suite |
| PR-P1-08 live verification | **Open (environment)** | Still no route from the audit container to `aivis.biz` |
| x402 paid path | Fixed (#300) | It could not write a payment or paid job at all (`payments.user_id`, missing `paid_jobs.limits`). It now requires a linked account (owner decision). Still off in prod (no CDP keys, `ENABLE_MCP` unset) |
| memory archives | Fixed (#299) | `VECTOR(768)` column vs 1536-dim embeddings: every archive insert failed |
| P2-02/03/04/05/06/07/08 | Fixed in #302 | Regression tests listed in REMEDIATION_PLAN |
| **PR-P2-12** RLS is not an isolation layer | **Confirmed in prod; mitigation in review** | Owner ran the role query on 2026-12-15: `rolsuper = true`, `rolbypassrls = true`. Owner chose a least-privilege role plus a route review. `server/db/roles/least_privilege_app_role.sql` and `DB_ROLE_CUTOVER.md` (boot and 1,241 DB tests pass as the new role locally). The route review closed 6 ownership gaps (REMEDIATION_PLAN). Prod stays superuser until the owner switches `DATABASE_URL` |

Why still NOT READY: production has not been exercised end to end by this audit (PR-P1-08). Tenant isolation is
application-only, and production still connects as a superuser until the owner runs the DB_ROLE_CUTOVER.md steps
(PR-P2-12). The route-by-route ownership review is done for routes that take an id in the path (see REMEDIATION_PLAN).
Routes that take ids only in the body or query were not swept the same way.

Updated scorecard (only categories with new evidence changed; the basis is in the table above):

| Category | Weight | Before | Now |
|---|---:|---|---|
| Evidence provenance and ledger | 15% | 40 | 60: patches reach prod (confirmed), no fake methodology back-fill, no "verified" without a stored evidence row |
| AI citation integrity | 15% | 45 | 55: verifier persistence gate; outage/SSRF fixes from #296 |
| API and backend reliability | 10% | 45 | 60: empty-DB boot, DB suites run, worker entrypoint closed |
| Security and tenant isolation | 10% | 40 | 55: graph entity routes owner-filtered, scraper SSRF guard in all environments with DNS, logout purge, adversarial tenant suite passing. Capped by PR-P2-12 and the missing route review |
| Billing and entitlements | 5% | 35 | 55: PayPal replay dedupe, no re-capture loop, no unverified webhooks, x402 attributable. Agency confirmed in prod |
| Deployment and observability | 5% | 30 | 40: prod boot logs read and patch state confirmed; health fingerprint staleness not re-checked |
| PWA functionality | 10% | 55 | 60: logout clears per-account state (static and unit-tested; no browser run) |
| Visibility scoring integrity | 10% | 50 | 50 (no new evidence) |
| AI platform integrations | 10% | UNVERIFIED | UNVERIFIED |
| Entity intelligence | 10% | UNVERIFIED | UNVERIFIED |

**Weighted over verified categories: 44.5 of 80 possible weight points** (was 35.0). The release class stays
NOT READY until PR-P1-08 and PR-P2-12 have evidence.

---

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
