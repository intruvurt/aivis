# End-to-end wiring check (2026-12-15)

**What was run:** the real server (`node server/startup/entry.mjs`, `WORKER_ROLE=all`) against an empty
Postgres 16 database and a local Redis, driven over HTTP. Five real accounts were used: owner (Agency), admin,
member, viewer and an outsider in another tenant, each with a completed payment row so paid tiers are
honored. Two real audits of `https://github.com` ran through the queue and audit worker.

**What this container cannot reach:** AI providers (`openrouter.ai` is blocked here), so every AI probe
failed. That is useful for testing the degraded path, but it means **AI scoring, citation probes and model
answers were not exercised live**. The live checks from 14–15 Dec (see `production-readiness` notes) cover the
working-provider path.

## Results

Scripted checks: **33/33 pass after the fixes** (30/33 before). An audit runs from POST to stored row to API,
and the stored row is readable at the id the API now returns.

| Area | Check | Result |
|---|---|---|
| Accounts | Paid tiers survive login only with a completed payment | Pass (entitlement guard downgrades otherwise, by design) |
| Teams | Agency owner creates a team workspace; adds admin, member and viewer | Pass |
| Teams | Viewer or member invites; admin demotes or removes the owner | Refused (403), pass |
| Teams | Viewer edits the workspace site profile | **Was 200, fixed → 403** |
| Teams | Viewer deletes a teammate's audit | **Was 200 (audit deleted), fixed → 403** |
| Teams | Removed member loses the workspace and its audits | Pass |
| Tenants | Outsider lists, reads or deletes the team's audits | Refused (403/404), pass |
| Admin | `/api/admin/*` without the admin key | 403, pass. All 30 inline admin routes check `requireAdminKey` |
| Admin | Workspace owner publishes a platform notification to every user | **Was 201, fixed → 403** (platform admin only) |
| Pipeline | `POST /api/analyze` → queue → worker → `audits` row → `GET /api/audits/:id` | Pass |
| Pipeline | `auditId` and `nextUrl` in the 202 response | **Pointed at the session id; the row is saved under the job id (404). Fixed** |

## Result vs reality (the audit pipeline)

With every AI provider unreachable, the stored audit still claimed:
- `answer_presence.citation_coverage_score = 100` and `answer_presence_score = 60`. All 15 probes had failed
  (`retrieval_failures = 15`). Failed probes were dropped from the misses but kept in the denominator.
  **Fixed:** only probes whose retrieval succeeded count. The block now carries
  `measurement_status: measured | partial | not_measured` and `measured_query_count`. With nothing measured,
  the scores are 0 and the report UI hides them and says so, instead of showing zeros as a finding.
- QTE summary "Moderate confidence: no meaningful AI answer visibility detected", which reads as a finding.
  **Fixed:** it now says "Not measured: every AI answer probe failed…".
- Entity name "GitHub · Change is constant. GitHub keeps you ahead. · GitHub". `og:title` beat `og:site_name`,
  against the entity priority in `server/AGENTS.md`. **Fixed:** JSON-LD Organization, then `og:site_name`, then
  the first title segment. Hyphenated names such as "Coca-Cola" are kept whole.

## Copy vs actual

- The report labeled `citation_coverage_score` as "Audit completeness" and "Citation Readiness". The type
  defines it as the share of tested queries where the entity is cited. A note explained a high score with zero
  mentions as "your page has enough structure to analyze". **Fixed:** the label is now "Citation coverage" and
  the note was reworded.

## Wiring: client calls vs server routes

Every literal `/api/...` path in `client/src` (341) was called against the running server.
- **Analytics page (`VisibilityIntelligencePage`) never loaded data.** The router is mounted at
  `/api/visibility-intelligence`, but its routes repeat that prefix, so the real paths were doubled.
  **Fixed** for the six read routes the page and API use. The pipeline, probe and stream routes in the same
  file have the same doubled prefix and stay unreachable on purpose: they have no tier or tenant guards.
- **Settings → Site profile called `/api/v1/workspaces/...`**, which answers 401 (API-key surface).
  **Fixed** to `/api/workspaces/...`.
- `/api/mcp/*` and `/api/webmcp/*` (MCP console and the `agent-tools` page) exist only when
  `ENABLE_MCP=true`. That is unset in production, so those pages are dead there. Not changed.
- `client/src/services/authService.ts` (magic link, OAuth, reset-token verify) and
  `lib/queryScanIntegration.ts` call routes that do not exist, but nothing imports them. Dead code.
- Creating a second organization with the same name returned 500 (slug collision). **Fixed** → 409.

## Still open (found, not fixed here)

- ~~With providers down the audit finished as `completed` / `ready` with `citation_basis = openrouter_probe`.~~
  Fixed in the follow-up PR: such audits are stored as `unavailable` with `citation_basis: unavailable` and
  `missing_stages: [citation_evidence]`. A later live probe still makes them `ready`.
- ~~Template fallback queries for github.com were about "email marketing platform".~~ Fixed: category hits
  are counted, not capped at one per pattern, and a "software development platform" category exists.
  The answer-presence name for short software brands still gets a category word ("GitHub software").
- ~~Export worker logged `audit_export_jobs does not exist` on new databases~~ (the table is created by the
  first export; the reconcile pass now treats it as empty). ~~A malformed workspace id returned 500~~ (now 403).
- PR-P3-07: two incompatible `entity_nodes` schemas share one name (bootstrap: UUID id with `job_id`;
  telemetry patches 049/050: TEXT id). On a new database patch 050's foreign key fails and its patch never
  records. Fixing it means renaming a table, which needs the production schema checked first.
- ~~A workspace admin can add any existing account by email without an invite ("User not found" also
  confirms whether an email has an account). Viewers can create public share links.~~ Owner decided
  (15 Dec): invites only, viewers can't share. `POST /api/workspaces/:id/members` now answers 410
  `DIRECT_MEMBER_ADD_REMOVED` for every email (the client already used invites), and
  `POST /api/audits/share-link` requires `audit:run` (member or above). Tests in
  `teamRoleEnforcement.test.ts`.
- On a brand-new database `audit_export_jobs` is missing, so the export worker logs errors (PR-P3-07).
