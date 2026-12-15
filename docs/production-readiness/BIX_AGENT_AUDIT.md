# BIX, Agent Crew, TAM, content generator and internal links audit (15 Dec 2026)

## BIX chat assistant (`POST /api/assistant`, `assistantController.ts`)

| Problem | Effect | Fix |
|---|---|---|
| 8 s per-model cap and 20 s total budget, ~8k-token system prompt | Sonnet 4.5 answers were cut off; grok-4.3 then burned the rest; users saw "Provider Failure" | 20 s per call, 38 s budget (client aborts at 45 s), 12 s reserved for the next model |
| grok-4.3 in the chat chain | Known to time out / 404 under strict OpenRouter data policy | Removed from the chat chain only |
| Fast model last in the chain | Never reached | gemini-2.5-flash-lite now tried right after the primary |
| All models failed returned HTTP 502 | Raw error in the widget | Deterministic fallback reply (`fallback_mode: true`), message refunded |
| Hard-coded plan table | Alignment 60 / Signal 200 audits, Signal white-label, wrong free models | Generated from `PRICING` / `TIER_LIMITS`; white-label Agency-only |
| Live pricing fetched over HTTP from our own public host per message | Up to 3.5 s through Cloudflare before the model call | Built in-process from the same constants |
| Score bands in the canned "what does my score mean" reply | Contradicted the A-F bands in the knowledge base | Uses the A-F bands |
| Daily message not refunded on server errors | Task/ticket failures and exceptions used up a message | Refunded on every server-side failure |

## BIX task actions (`agentTaskService.ts`)

| Action | Before | After |
|---|---|---|
| add competitor | Read `target_url`/`competitor_url` while BIX sent `url`; inserted a non-existent `target_url` column without the NOT NULL `nickname`. Always failed. | Inserts like the Competitors page, enforces the plan's competitor limit, default workspace |
| test citations | Inserted without the NOT NULL `url` and `queries` columns. Always failed. | Uses the URL in the message or the latest audited URL, checks the monthly allowance |
| schedule rescan | Gated Signal; any frequency allowed; `workspace_id` NULL so it never appeared in the UI list | Gated Starter; frequency checked against the plan (answered in chat before queuing); plan rescan count enforced; default workspace |
| schedule audits | Gated Observer, but Observer's daily task allowance is 0, so it always errored; URLs lower-cased whole (broke paths) | Gated Starter; URLs normalised safely; default workspace |

Tests: `server/src/tests/bixAssistant.test.ts`, `server/src/tests/bixAgentTasks.test.ts`.

## Not changed, needs a product decision

- **Agent Crew** (`/api/agent-crew/*`, `agentCrewService.ts`): backend for Reddit/Quora discovery, draft generation (the "content generator"), compliance review, publishing and citation-hit checks exists, but it is closed beta by default (`AGENT_CREW_CLOSED_BETA` unset = closed) and `/app/agent-crew` is a static page with no controls that call it.
- **AgentCrewOrchestrator** (`server/src/agents/crewOrchestrator.ts`): polls Redis every 5 s, but `supervisor/index.ts` exports no `registerSupervisorAgent`, so zero agents ever register, and nothing enqueues tasks. It is idle infrastructure.
- **TAM** (`/api/growth/tam/*`, `growthEngineService.ts`): no client UI calls it. It only re-scores rows already in `brand_mentions` for the user's own brand, so it finds no new market, only mentions you already have.
- `server/src/routes/bixRoutes.ts` (`/api/bix/*`) is never registered and no client calls it.

## Internal links (Screaming Frog style crawl of the built site)

Crawled the prerendered build with the `_redirects` rules and Cloudflare Pages trailing-slash behaviour applied.

| | Before | After |
|---|---|---|
| Pages crawled | 547 | 468 (redirected URLs no longer in sitemaps) |
| Links to a redirect | 763 | 0 |
| Links to a 404 | 2 | 0 |

Main causes:
1. `/methodology/ /methodology/index.html 200` in `_redirects`: Pages 308s any `/index.html` rewrite target back to `/methodology/`, a redirect loop on a URL linked from every page footer and both sitemaps (526 links). Removed, plus the stale `/methodology/:page /methodology/ 301` rule that sent the four live methodology sub-pages back to the hub.
2. Prerender templates linked `https://aivis.biz/blog`, `/guide`, `/pricing`, `/faq` etc. without the trailing slash (308 each). Fixed.
3. The white paper PDF was listed in the sitemaps as `.../AiVIS_WhitePaper_2026%20(May).pdf/` (404). `normalizeCanonicalUrl` no longer adds a slash to file paths.
4. Sitemaps listed ~50 URLs that `_redirects` 301s away (audience audit pages, `/evidence/*`, old aliases). Prerender now drops any path matched by a 3xx `_redirects` rule.

Not verified against live aivis.biz from here (this container cannot reach it); re-run the Screaming Frog crawl after deploy.

## Agent Crew UI (follow-up, closed beta kept)

`/app/agent-crew` is now a working screen: workflows, Reddit discovery, draft writing with an optional audit as evidence, compliance result and evidence IDs, approve / reject, publish, connected accounts, and a citation check on published posts.

Backend fixes that came with it:
- Closed beta blocked everyone, including the owner. `AGENT_CREW_BETA_USERS` (ids or emails) now lets listed testers in; `GET /api/agent-crew/access` drives the UI gate.
- `GET /workflows/:id/threads` added (discovery results could not be listed again).
- Discovery inserted duplicates on every run (no unique key, `ON CONFLICT DO NOTHING` never fired); `minAgeHours` was ignored.
- Draft writer used grok-4.3 and saved placeholder text on failure; now Sonnet then Gemini Flash Lite, and no draft is saved if both fail.
- Any audit id could be attached as draft evidence, leaking another user's ledger IDs; ownership is now checked.
- The citation check asked the model to print `CITATION_FOUND=yes/no` without saying which post or brand to look for. It now requires a published post, limits models to an allowlist (Perplexity Sonar, Sonnet, Gemini Flash Lite), and decides "cited" by finding the post URL in the answer.
- Invalid draft transitions returned 500; now 409 / 400 with a readable message. Non-UUID ids return 400.
