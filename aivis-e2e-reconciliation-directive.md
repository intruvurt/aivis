# AiVIS Cite Ledger — Full-Stack E2E Reconciliation & Real-Output Verification Directive
### For the coding agent with repo access at `C:\dev\aivis.git\aivis`

---

## 0. The tradeoff you must not pretend doesn't exist

"No mocks, ever, on every run" and "fast, cheap CI" are in tension. OpenRouter bills per call; LLM outputs are non-deterministic; a full real-model citation test takes seconds to minutes per URL. Don't build a suite that either (a) bankrupts CI by hitting real models on every commit, or (b) quietly mocks the thing that actually matters to make the tradeoff disappear. Resolve it explicitly:

- **Tier 1 — every commit, fast, real infra, real DB, real auth, no LLM calls:** exercises every button/route/API contract against the real backend and real Postgres (a disposable test DB, not a mock DB layer). This catches everything found in this thread that had nothing to do with LLM output — the tier-recovery bug, the login 500, the polling storm, the TypeScript contract drift.
- **Tier 2 — every merge to main, slower, real OpenRouter calls, small fixed model set:** runs actual citation tests against 3–5 canary URLs with real API calls to confirm the deep-audit pipeline itself produces real, non-empty, non-hardcoded results end to end.
- **Tier 3 — nightly/pre-release, full real-model matrix:** the full multi-model Triple-Check sweep (ChatGPT, Perplexity, Claude, Google AI per the product's own claims) at production scale.

Never let Tier 1's speed requirement quietly become "so we mocked the citation engine." If a test needs to assert something about citation scoring, it belongs in Tier 2 or 3, running for real, or it doesn't get written at all — a fake-green test on the core product feature is worse than no test.

**Hard rule across all tiers:** no test may assert success by catching an exception and treating the catch as pass. No test may assert a score, count, or status against a hardcoded expected literal unless that literal is independently re-derived from a real query in the same test run. If a test can't tell the difference between "the feature worked" and "the feature silently no-op'd," it isn't a test — delete it or fix it.

---

## 1. Phase 1 — Full click-through E2E harness (Tier 1)

Build with Playwright against a real running instance (local docker-compose or a disposable Railway review app) — real Postgres, real Redis, real auth, mocked only at the network egress boundary for genuinely external paid services in Tier 1 (Stripe, OpenRouter), never for anything internal.

**Coverage requirement, driven by what this thread already found broken — each of these needs an assertion, not just a click:**

- **Auth cycle end to end:** signup → login → session refresh → forced session expiry → verify the app redirects to `/login?returnTo=...` (this was just added in `authStore.ts`'s `refreshUser` — confirm it fires, confirm the returnTo param round-trips correctly back to the original page post-login).
- **Tier resolution, all four paths, not just the happy one:** a user whose `users.tier` is correctly `observer` → confirm the dashboard shows Observer-appropriate gating, no false 403 messaging. A user whose `users.tier` reads `observer` but has a valid `payments` row → confirm `recoverTierFromPayments` actually returns the paid tier and the UI reflects it, not a 403 on `/api/citations/generate-queries`. A user where the payments query fails (simulate by breaking the query intentionally in a test fixture, not by mocking the function) → confirm `recoverTierFromSubscriptions` fallback fires and resolves correctly, not silently to Observer. A user where **both** sources fail → confirm this produces a loud, logged, visible-in-telemetry event, not a silent downgrade.
- **The 403/401 UI-state gap flagged early in this thread:** click "Run your citation scan" as an Observer-tier account, confirm the UI shows an explicit upgrade prompt — not nothing, which is what the original console trace showed.
- **The polling storm:** simulate a dead session mid-dashboard-use (revoke the token server-side under the test), then assert the client makes **at most 2** requests to any auth-gated endpoint before either succeeding or redirecting — not the ~38 seen in the original bug. If `OutletErrorBoundary`'s `key={location.pathname}` remount theory from this thread is the real mechanism, this test will either prove or disprove it directly — replacing "still unconfirmed" with an actual answer.
- **Every button on every route** that fires a network call: use Playwright's route interception in observe-only mode to log every request/response, and fail the test if any button click produces zero network activity where the UI implies one should happen (the exact "silent 403, nothing happens" failure class from this thread).
- **Every async view's full state machine:** loading → success, loading → error, loading → empty, success → stale-while-revalidate. A view that only has a happy-path test is an unfinished test.

**Output requirement:** every Tier 1 run produces a HAR file and a screenshot-per-state artifact set, stored and linked in CI — not just a pass/fail badge.

---

## 2. Phase 2 — Dead code, duplication, and "10–15% unwired" reconciliation

This needs a methodology, not a vibe. Do it in this order:

**2a. Build the real reachability graph.** Starting from the three actual entrypoints already confirmed in this thread — `server/startup/entry.mjs` (web), `dist/workers/queueEntry.js` (queue-worker), `dist/workers/automationEntry.js` (automation-worker) — and the client's `index-*.js` bundle entry, run a static import-graph trace (`madge` or `ts-prune` for the TS side, a bundler stats/treemap for the client bundle) to produce the actual set of files that are reachable from a real running process. Diff that against the full repo file listing. **Everything in the diff is a candidate**, not a conclusion — some of it will be legitimately dead, some will be dynamically imported (invisible to static analysis) and needs a runtime confirmation pass, not just a grep.

**2b. Duplicate/near-duplicate detection.** Hash-compare function bodies (not just filenames) across the repo — near-identical logic under different names in different folders is the specific pattern flagged as suspected. `jscpd` or a simple AST-normalized hash comparison catches this better than grep. Pay particular attention to the `api/*.ts` client modules already touched in this thread (`analysis.ts`, `citations.ts`, `crawl.ts`, `evidence.ts`, `queryPacks.ts`, `tools.ts`) — they all shared the same `ApiFetchOptions` contract-drift bug, which is exactly the signature of copy-pasted-then-diverged code.

**2c. Decision matrix per orphaned/duplicate file — every entry needs all four fields, no exceptions:**

| File/Function | Last meaningful commit (git log, not guess) | Evidence it's unreached (which trace step proved it) | Decision: wire / merge / delete | If wire: what it needs to actually connect |
|---|---|---|---|---|
| | | | | |

**Wire, don't delete, by default** per the standing instruction — but "wire" only counts once there's a Tier 1 E2E test exercising the newly-connected path with a real assertion. Code that gets wired but has no test covering it just moves from "silently dead" to "silently untested," which is not the win condition.

---

## 3. Phase 3 — Fix the actual core-product gap: OpenRouter citation tests not completing

This is the highest-priority item in this message and needs its own root-cause trace, following the same discipline as the rest of this thread — no guessing, every claim gets an artifact.

**Trace in this order:**
1. Confirm the OpenRouter API key is actually present and valid in the environment the deep-audit worker runs in (`queue-worker`, per the Railway config already confirmed in this thread) — `curl` a real OpenRouter endpoint with the configured key directly from that service's runtime, not from a local shell, since env var scoping was already flagged as a possible drift point between services.
2. Find the actual call site making the citation-probe requests and read it directly — check for a silent `catch` that swallows a timeout or API error and returns an empty/default result instead of propagating failure. This is the single most likely explanation for "thin or empty audit results": a caught exception producing `{}` instead of a raised, logged, retried failure.
3. Check the timeout budget. The Railway config already confirmed `JOB_TIMEOUT_MS = "120000"` and `MAX_PAGES_PER_JOB = "500"` on the queue-worker — if a citation test needs multiple sequential LLM calls per page (the product claims a "Multi-model Triple-Check consensus" across ChatGPT, Perplexity, Claude, and Google AI), confirm the actual per-call and per-job time budget arithmetic works out, the same way the earlier Playwright-rendering math didn't obviously work out at 500 pages in 120 seconds. If it doesn't, jobs are timing out mid-run and reporting whatever partial/empty state was accumulated, not failing loudly.
4. Confirm request/response logging exists with a correlation ID per citation probe, so a specific "why did this URL return an empty result" question can be answered from logs rather than re-run and hoped-into-reproducing.
5. Once the root cause is found and fixed, the Tier 2 test from Section 0 is the regression test — a real call against a real, small, fixed set of URLs, asserting the CITE LEDGER score is non-zero, the family breakdown sums correctly, and at least one BRAG evidence ID is present and dereferenceable. No hardcoded expected score — assert structural completeness and internal consistency, not a magic number.

---

## 4. Phase 4 — Known-issue regression matrix (already-found bugs from this thread, each needs its own permanent test)

| # | Bug | Where confirmed in this thread | Test that would catch a regression |
|---|---|---|---|
| 1 | Silent tier downgrade on payments-query failure | `entitlementGuard.ts`, `recoverTierFromPayments` | Simulate query failure → assert subscriptions fallback fires, assert loud log, assert no silent Observer downgrade |
| 2 | Login 500 from missing `payments.tier` column | `recoverTierFromPayments` pre-fix | Schema-drift test: assert `payments` table has `tier`, `completed_at` columns in CI against a fresh migrated DB |
| 3 | Polling storm / possible error-boundary remount loop | `AppShell.tsx` `OutletErrorBoundary key={location.pathname}` | Section 1's forced-session-expiry test; assert request count ceiling |
| 4 | `refreshUser` cleared session but never redirected | `authStore.ts` | Assert redirect to `/login?returnTo=` fires on refresh 401 |
| 5 | Advisory lock likely broken under PgBouncer transaction pooling | `postgresql.ts` `runMigrations` | Integration test: run two migration processes concurrently against the pooled connection string, assert no double-DDL error and assert the lock is actually released after (query `pg_locks` directly, don't infer) |
| 6 | `ApiFetchOptions` missing `method`/`headers`/`body`, `core.ts` importing `RequestInit` from `express` | `client/src/api/core.ts` | `npm run typecheck` as a hard CI gate, not just a local check — the fact this shipped 121 errors deep suggests it wasn't gating anything |
| 7 | `PlaybookPage`/`usePlaybookProgress`/`usePageMeta` shape mismatch | `client/src/views/PlaybookPage.tsx` | Tier 1 E2E: actually load `/playbook` as a logged-in user and assert it renders without a runtime error, not just a typecheck pass |
| 8 | `ENABLE_MCP`/`ENABLE_X402` dead flags vs. what's actually enforced | `server.ts:4166`, `x402Gate.ts` | Integration test: boot the automation-worker role, assert `/api/mcp` is NOT reachable if the isolation principle is real; boot with `X402_ENABLED=false`, assert payment gate actually blocks |
| 9 | Railway config format validity / Config-as-Code deprecation (cutoff 2026-12-01) | Railway multi-service TOML review | `railway config plan` (or equivalent for whatever config format is current at execution time) run in CI against the actual config, not eyeballed |
| 10 | Canonical tag hardcoded to homepage in shared `index.html` shell | `index.html` `<link rel="canonical">` | Crawl every route in the sitemap, assert canonical/title/OG differ per route and none point back to `/` incorrectly |
| 11 | Cloudflare challenge-platform script vs. declared AI-crawler allowlist | `index.html` Cloudflare beacon | `curl -A "GPTBot"` (and ClaudeBot, PerplexityBot) against production, assert 200 + real content, not a challenge page — this needs to run against live prod periodically, not just CI |
| 12 | Unverified Wikidata `sameAs` entity IDs | JSON-LD in `index.html` | One-time manual verification, then a link-check test that the URLs at least resolve to a 200 (doesn't confirm correctness, but catches link rot) |
| 13 | GA4 `gtag('config', ...)` firing without a confirmed consent-update wiring | `index.html` head script | Confirm and document where consent update actually happens; if nowhere, that's Phase 2 dead-code territory — a CMP banner that either doesn't exist or doesn't call `gtag('consent','update',...)` |

Every row above stays open until it has a named test file and a green CI run to point to — "confirmed" in this thread's conversation history is not the same as "regression-protected."

---

## 5. Phase 5 — Persistent findings ledger (context retention across runs)

Create `REPO_RECONCILIATION_LEDGER.md` at repo root. Every Phase 2/3 finding gets appended, never overwritten, in this format:

```
## [ID] Short title
- **Found:** date, phase, method (import-graph trace / duplicate hash / manual read)
- **Location:** exact file path(s)
- **Status quo:** what it currently does, or confirms it does nothing
- **Evidence:** command run + output, or diff, or trace — not a description of evidence
- **Decision:** wire / merge / delete / defer, with one-sentence reasoning
- **If wired:** linked PR/commit + linked test file that now covers it
- **Priority:** blocks core product output / degrades UX / cosmetic / unknown-needs-more-evidence
```

This file is the running record for the "hold context on anything found out of place" requirement — it must survive across agent sessions, unlike a chat transcript. Update it in the same commit as any related code change, not after the fact.

---

## 6. Definition of done

This directive is not complete when tests are written — it's complete when:
1. Every row in Section 4's matrix has a green, named regression test.
2. Section 3's OpenRouter citation pipeline produces a real, structurally-valid, non-empty result against a real canary URL in a Tier 2 run, with the root cause of the prior emptiness documented in the ledger, not just patched around.
3. Section 2's reconciliation ledger has zero rows left in "unknown-needs-more-evidence."
4. `npm run typecheck` (both workspaces, not short-circuited) is a required, currently-passing CI gate — not aspirational.
5. A fresh clone + fresh deploy + Tier 1 E2E run, done by someone who wasn't in this conversation, reproduces every "confirmed" claim in Section 4 independently. If it doesn't reproduce cleanly, the claim wasn't actually confirmed — it was asserted.
