# Gated features, citation query generation and AI model check (15 Dec 2026)

Scope: why citation query generation "does not work", whether every tier-gated
feature opens for the right plans, and the wiring of prompt intelligence, GraphRAG
telemetry and interpretation drift. Checked on a local server (Postgres 16, Redis,
five accounts: Observer, Starter, Alignment, Signal, Agency, each with a completed
payment row) and against production logs and the public OpenRouter catalog.

## 1. Citation query generation: root cause

Two gates disagreed and together blocked every plan:

| Plan | Before | After |
| --- | --- | --- |
| Observer | Page shows upgrade wall | Same (correct) |
| Starter, Alignment | "Generate Test Queries" button disabled in `CitationTracker` (client required Signal) | Button works |
| Signal, Agency | Button enabled, server answered **403 FEATURE_LOCKED** | 200 |

- Server gate: `/api/citations/generate-queries`, `/test`, `/tests` use
  `requireBillingFeature('bragEvidenceIds')` (Starter+).
- `buildFeaturesFor()` in `shared/types/plans.ts` and `shared/src/plans.js` (the
  runtime copy) set each tier's features **only for that tier**. Alignment, Signal
  and Agency therefore had `bragEvidenceIds: false`, and Agency had no paid billing
  feature at all.
- The same flaw returned 403 to paid users on prompt intelligence (Alignment+),
  citation audits, competitor tracking and audit templates (section 2).

Production evidence: deploy a09c1ef7 logs since 06:20 UTC show **zero** requests to
any `/api/citations/*` route. That matches a client-side block. Before this fix, any
Signal/Agency attempt would have been a 403.

Fix: features are cumulative along observer → starter → alignment → signal → agency.
Score Fix keeps its own one-time set. The client gate now matches the server (Starter+).
Test: `gatedFeatureLadder.test.ts`.

## 2. Gate probe: 143 tier-gated routes × 5 plans

Script: every route with a tier/billing/usage middleware was called as each plan with
an empty body. Result after the fix: **0 routes where a lower plan is allowed and a
higher plan is denied**. Before the fix there were **43**: every `/api/citations/*`
route, all of `/api/competitors/*`, `/api/audit-template/*` and `/api/audit/citation/*`
denied Signal and/or Agency (and Alignment on the Starter-gated ones). The remaining denials match each route's documented minimum tier.

Also fixed: `/api/ecommerce/*` returned 500 for bad input (missing platform, URL,
connection id) and for missing rows. These now return 400 and 404.

Left as is (by design or a product decision):
- `/api/auto-score-fix/*` and `/api/scorefix/*` open only to Score Fix buyers.
  `TIER_LIMITS.hasAutoFixPR` is false for every subscription, including Agency.
- `/api/reverse-engineer/{model-diff,simulate,rewrite}` ask Alignment for credits (402).
- `TIER_LIMITS.agency.hasWhiteLabel` is false while Signal is true. This looks
  unintended, but it is a pricing decision.

## 3. AI models: 45 retired OpenRouter IDs

The public catalog (`GET /api/v1/models`, 470 models, fetched 15 Dec 2026) did not list
45 model IDs the code calls. Every call to them failed and the caller fell through its
chain. The worst case was query generation: after Claude Sonnet 4.5, its four
fallbacks (`gpt-oss-120b:free`, `nemotron-3-super/nano:free`, `minimax-m2.5:free`) were
all retired, so one primary failure produced template queries.

Fix:
- `config/retiredModels.ts` maps each retired ID to a listed successor. A free model
  maps only to a free model.
- `resolveLiveModelId()` is applied in both OpenRouter senders.
- The literals in runtime code were updated.
- Query generation now tries Sonnet 4.5, then gpt-4o-mini, deepseek-v4-flash and
  gemini-3.1-flash-lite, then free models, then the native fallbacks.
- `services/modelCatalogCheck.ts` logs any configured model missing from the catalog
  at boot (`[ModelCatalog]` line, non-blocking).

Tests: `retiredModels.test.ts`. It includes a source scan, so a retired ID can't come
back.

## 4. Query quality when the URL has no audit

- The prompt said `Page title: N/A`, `Meta description: N/A`. It now uses the live
  page's title and meta description.
- Entity-profile topics came from the whole `/about` page, including navigation and
  session notices. GitHub's top topics were "another tab window reload". The page
  text now prefers `<main>`, drops nav/header/footer, removes known notices and
  decodes entities.
- The template fallback invented the topic "solution" ("Which vendors solve solution
  ..."). With no evidenced topic it now asks brand-level questions only. With
  topics, it uses the grounded topics the AI prompt saw.

Tests: `citationQueryFallback.test.ts`.

## 5. Prompt intelligence, GraphRAG telemetry, interpretation drift

- **Prompt intelligence** (`/app/prompt-intelligence`, Alignment+) calls
  `generate-queries` first. It failed for every paid plan because of section 1. Its
  error now shows the server's message instead of a generic one.
- **GraphRAG indexing** (`graphRagIndexer`, Signal/Agency audits, `graphrag-index`
  queue) is wired. Locally it produced an empty graph only because the container has
  no OpenRouter access. It uses `google/gemini-2.5-flash-lite`, which is still listed.
- **GraphRAG telemetry service** (`telemetry/graphRAGTelemetryService.ts`) is only
  called from the synchronous `/api/analyze` path, which production does not use
  (async queue flow). It keeps entities in memory and never writes `entity_nodes`, so
  production logs `entities: 0, edges: 0` on every boot. Not changed. Wiring it into
  the worker would add a Perplexity probe per audit (cost), so that is a product
  decision.
- **Interpretation drift**: an audit whose AI probes all failed was stored as a drift
  snapshot. That made the next real audit look like large drift. The first snapshot
  was also reported as `stable`. Unmeasured audits are now skipped (`not_measured`),
  and results carry `comparison: first_snapshot | vs_previous_snapshot`.

## Still open
- Live verification of query generation on aivis.biz after deploy (this container
  can't reach openrouter.ai or aivis.biz).
- x402 payments disabled in prod: the facilitator returns 401 on every boot
  (CDP credential).
- The production API service has a Postgres data volume mounted
  (`/var/lib/postgresql/data`). The API image (`ops/docker/Dockerfile`) runs only
  `node server/startup/entry.mjs`, has no Postgres binary, and the server code never
  writes to that path (it talks to the separate Postgres service over
  `DATABASE_URL`). The API does not need the volume; the owner may remove it after
  checking it holds nothing they want.

## 6. Product decisions applied (15 Dec 2026, owner)

- **White label is Agency only.** Before: `TIER_LIMITS.signal.hasWhiteLabel = true`,
  `agency = false` (inverted), and plan feature `whiteLabelReports` started at Signal.
  Now `hasWhiteLabel` and `whiteLabelReports` are true only for Agency (shared
  `types/index.ts`, `types/client/index.ts`, `plans.ts`, runtime `src/plans.js`,
  `billing.ts`). `/api/features/branding` checked locally: Observer to Signal 403,
  Agency 200. Client copy updated (settings panel badge, brand card, Signal pricing
  blurb, FAQ that said no white label exists).
- **GraphRAG is a separate Alignment+ feature.** Audits no longer build the graph
  (the auditWorker enqueue for Signal/Agency/Score Fix is removed; audits still write
  the Cite Ledger rows the graph is built from). New
  `POST /api/graph/audit/:auditId/index` (one job per audit; waiting/active job is
  reported as `already_queued`, finished/failed job is replaced) and
  `GET /api/graph/audit/:auditId/index-status` (job state, failure reason, node
  count). All `/api/graph/*` routes now require Alignment, Signal, Agency or Score
  Fix; before, any signed-in user, Observer included, could call them. The evidence
  graph view has a "Build evidence graph" button that polls status. Checked locally:
  Observer/Starter 403, Alignment+ allowed, enqueue, duplicate click
  `already_queued`, failed job reported with reason, rebuild re-queues. The graph was
  empty locally only because this container can't reach OpenRouter.
- GraphRAG telemetry service (`entity_nodes`) stays unwired; the on-demand graph
  above is the user-facing feature.
