# Architecture Map (as executed, not as named)

Commit `95f749af`. Sizes measured with `wc -l`.

## Workspace

| Package | Role | Notes |
|---|---|---|
| `client/` | React 19 + Vite SPA/PWA, Cloudflare Pages | 135 page files; prerender step writes `client/dist` |
| `server/` | Express 5 API + all workers | 280,542 lines of non-test TS; 363 files in `services/`; 108 route modules; `server.ts` alone is **25,867 lines** with 159 inline `app.<verb>()` routes |
| `shared/` | `@aivis/shared-types` | Root barrel star-exports `runtimeShims.js` stubs that can shadow real exports (known trap; import real values from `@aivis/shared-types/types/index`). Committed `.d.ts` files drift from `.ts` sources |
| `workers/*` | Cloudflare Workers | built by `tools/build-workers.cjs` |
| `python/` | citation service | not exercised in this audit |

The repository root also carries ~150 historical report/probe files (`*.md`, `*.txt`, `*.cjs`, `scheduler.ts.bak/.old/.new`).
They are not part of the build but make it hard to tell current truth from past reports.

## Deployment topology (from config; production UNVERIFIED)

```
Cloudflare Pages (aivis.biz)  --->  api.aivis.biz (Railway "web", WORKER_ROLE=api)
                                       |  enqueue (BullMQ / Redis)
                                       v
             Railway "queue-worker": node server/startup/entry.mjs dist/workers/queueEntry.js
             Railway "automation-worker" (3 replicas): dist/workers/automationEntry.js -> imports server.js
```

- `railway.toml` declares the three services with `[services.*]` tables. Railway's config-as-code schema applies
  per-service files; whether these tables are honoured or the dashboard values win is **UNVERIFIED**.
  `railway.json` (healthcheck `/api/live`) and `railway.toml` (healthcheck `/api/health`) disagree.
- Railway builds `ops/docker/Dockerfile` (Node 22 trixie, Playwright Chromium). The root `Dockerfile`
  (Node 22 alpine, `CMD node dist/server.js`) is a second, unused image definition.

### Which process starts which consumer

| Consumer | Started by `queueEntry.ts` | Started by `server.ts` (role queue/all or ENABLE_QUEUE) |
|---|:-:|:-:|
| audit worker loop | yes | yes |
| paid audit worker, paid jobs recovery | yes | no |
| embedding enrichment | yes | no |
| tracking, competitor fix, raw document, analyze compiler, dataset visibility, graphRag | no | yes |
| **cite-ledger, citation, citation-verification** | **no** | yes |
| GSC pull, rescan queue, domain audit, event outbox, probe queue | no | yes |
| fix / PR workers | no | role fix/all |
| scheduler, self-healing, citation revalidation, billing reconciliation | no | role automation/all |

With the repo's `railway.toml` (web: `ENABLE_QUEUE=false`; queue-worker: `queueEntry.js`), the right-hand
consumers run **nowhere**. Production audits do complete (earlier live checks), so prod must be configured
differently from the repo. **Update 15 Dec:** the Railway project has no queue-worker or automation-worker service; the only app service (Lucent-Pictor_ioT) runs `node server/startup/entry.mjs`, so `railway.toml`'s `[services.*]` tables are not deployed and consumers start from `server.ts` when its queue role is on. Finding PR-P1-06 (now P2).

## Main execution path (synchronous audit)

```
PWA (client/src) -> POST /api/analyze (server.ts inline)
  -> authRequired / tier + usage gates
  -> scraper.ts (scrapeWebsite: http_fetch / cf_browser_run / playwright; SSRF hostname check in production only)
  -> rule engine + services/audit/evidenceLedger.ts (30 signal rows) -> scoring snapshot (score_version)
  -> AI1 / DCRM model calls via lib/openRouterChat.ts
  -> audits row write -> late background patches via services/auditLatePatch.ts
       (answer presence, multi-model probe -> citation_measurement)
  -> client polls /api/audits/:id/live-checks
```

## Queue path

```
API -> BullMQ queue (infra/queues/*) -> Redis -> worker (workers/*.ts, createWorker/workerHarness)
    -> Postgres (citation_results, citation_verification_results, cite_ledger ...)
    -> SSE (services/sseHub.js) / polling -> client
```

Worker harness verified against real Redis: graceful SIGTERM drain and Redis-down startup (see test matrix).

## Schema authority (three competing sources)

1. `server/src/services/postgresql.ts` (11,7k lines): first-boot `_ddl` batch (922 statements) + `patchStatements`
   (572) + 47 incremental hash-gated patch blocks, all run at boot. **This is what production actually uses.**
2. `server/db/migrations/*.sql` (30 files, duplicate numbers `001`, `013`) via `db:migrate:canonical`.
3. `server/src/migrations/*.ts` (22 files).

The first-boot batch cannot build a clean DB (PR-P1-01). Columns added only to `_ddl` never reach existing DBs.

## Citation / evidence module map

| Module | Wired into production? | Role |
|---|---|---|
| `services/citationTester.ts` | yes (citations controller, quick snapshot, audit measurement fallback) | legacy multi-platform tester |
| `services/auditCitationMeasurement.ts` | yes (audit late patch) | multi-model probe; separates cited / not_cited / error |
| `services/citationVerifier.ts` + `workers/citationVerificationWorker.ts` | worker only via `server.ts` role queue | 4-level URL verification |
| `services/citeLedgerService.ts` | yes (8 importers) | `cite_ledger` writes |
| `services/citationPersistenceService.ts` | yes | persistence for measurement + evidence metrics |
| `services/citationGraphPersistence.ts` | only via `rawDocument.worker.ts` | graph persistence |
| `services/aivisCitationCoreV2.ts` | only via `entityInfluenceGraph` -> mentions controller | |
| `services/audit/evidenceLedger.ts` vs `services/visibility/evidenceValidation/evidenceLedger.ts` | both imported (19 importers total) | **two modules with the same name** |
| `entityClarity` | three files (`services/`, `services/audit/`, `services/audit/grounding/`) | duplicate implementations |
| `citationLedger` | no module of that name; it is the `citation_ledger` table | |
| `canonicalIdentity` | test file only | no implementation by that name |
| `controllers/aiController.ts` + `routes/aiRoutes.ts` | **not mounted** | dead; prompts an LLM to invent a 0–100 score from a URL alone. Delete. |
