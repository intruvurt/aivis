# Security and Multitenant Isolation Audit

Commit `95f749af`. Targeted code review plus runtime HTTP probes against the built server
(`NODE_ENV=development`, `WORKER_ROLE=all`, real Postgres + Redis, two real user accounts A and B).

## PR-P1-04: cross-tenant knowledge-graph access (fixed, HTTP-proven)

**Where:** `server/src/routes/graphRoutes.ts` — `GET /resolutions/:scanId`, `POST /resolve/:scanId`,
`GET /export/:scanId`, `GET /conflicts/:scanId`, `POST /feedback/:scanId`, `GET /search`.
All required `authRequired` but none checked that the scan belonged to the caller. `/resolve` *deletes and
rewrites* resolution rows; `/feedback` writes into another tenant's graph; `/search` ran vector search over
every tenant's `graph_nodes` when no `auditId` was given and did not check the `auditId` when one was.

Runtime evidence, user B (owns nothing) against user A's scan `4444…`:

```
BASELINE (HEAD 95f749af)
B GET  /api/graph/export/4444…      -> 200 {"@context":"https://schema.org","@type":"Dataset",...
B GET  /api/graph/resolutions/4444… -> 200 {"scanId":"4444…","resolutions":[],"count":0}
B POST /api/graph/resolve/4444…     -> 200 {"scanId":"4444…","clustersProcessed":0,...

AFTER FIX
A GET  /api/graph/export/4444…      -> 200        B -> 404 {"error":"Scan not found"}
A GET  /api/graph/resolutions/4444… -> 200        B -> 404
A POST /api/graph/resolve/4444…     -> 200        B -> 404
A GET  /api/graph/conflicts/4444…   -> 200        B -> 404
  GET  /api/graph/search?q=…        -> 400 "auditId required" (both)
```

Fix: `userCanAccessScan(scanId, userId)` accepts an audit id or a `scans.id`, resolves it to the audit, and
reuses `userCanAccessAudit` (owner or workspace member). Non-owners get 404 (no existence oracle). Regression
test with real Postgres in `productionAuditRemediation.test.ts`. `/search` had no client caller, so requiring
`auditId` breaks no UI.

**Still open (P2):** `/api/graph/subject-resolution/:subjectId`, `/relationships/:entity`,
`/visibility-events/:entity`, `/content-pages/:entity` read global tables by subject or entity name. If those
rows are derived from private audits, they leak across tenants. Needs a data-ownership decision.

## PR-P1-03: SSRF in the citation verifier (fixed)

`citationVerifier.ts` fetched model-supplied `cited_url` with `redirect: 'follow'` and no host check, then
stored the HTTP status, up to 500 chars of the best matching chunk, and an LLM-extracted quote. A model or a
poisoned search result citing `http://169.254.169.254/…` or a `*.railway.internal` host would be fetched from
inside Railway. Fix: `fetchPublicUrl` DNS-resolves every hop (manual redirects, max 5) with
`normalizeAndResolvePublicHttpUrl` and refuses private, loopback and link-local targets. Tests cover
127.0.0.1, 169.254.169.254, 10/8, localhost, ::1.

**Still open (P2):** `scraper.ts` applies its private-host check only when `NODE_ENV === 'production'`, and only
by hostname (no DNS resolution), so a public name resolving to a private IP passes; DNS rebinding between check
and fetch is not prevented anywhere.

## Other findings

| Sev | Finding | Evidence |
|---|---|---|
| P2 | PayPal webhook has no event-id de-duplication; a replayed `PAYMENT.CAPTURE.COMPLETED` re-calls `capturePayPalOrder`, which PayPal rejects for already-captured orders → 500 → PayPal retries indefinitely | `routes/paypalRoutes.ts` L162-225 |
| P2 | PayPal webhook verification returns `true` without `PAYPAL_WEBHOOK_ID` whenever `NODE_ENV !== 'production'` (staging accepting forged events) | `paypalService.ts` `verifyPayPalWebhook` |
| P2 | JWT in `localStorage` | `client/src/stores/authStore.ts` |
| P3 | `VITE_AUTOSCOREFIX_SIMULATE_FAILURE=0` still enables simulated failures (`Boolean("0")`) | `AutoScoreFixModal.tsx` L426 |
| Info (good) | Stripe webhook: signature verified with `constructEvent`, SERIALIZABLE transaction, event reservation before handling | `paymentController.ts` L1110-1150 |
| Info (good) | Staging webhook replay route is not mounted when `NODE_ENV=production` | `paymentRoutes.ts` L227 |
| Info (good) | Production boot refuses mock-scan flags and fails fast on missing `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `APP_ENCRYPTION_KEY`, `INDEXNOW_KEY`; refuses non-CA TLS to external DB hosts | observed at boot |
| Info (good) | `/api/audits/:id/live-checks` is owner-scoped: B → 404 on A's audit | runtime probe |
| Info | `/api/health` exposes capability names, worker role, queue depth and build time; no secrets or hostnames observed | runtime response |
| Known (project notes) | Real Railway Postgres URL and JWT/SESSION secrets exist in git history (removed in #281). Rotation status UNVERIFIED | memory note 14 Dec |

## Tenant isolation test coverage

`tenantIsolationAdversarial.db.test.ts` and `auditAccess.db.test.ts` exist but are skipped without
`DATABASE_URL`. Run against real Postgres, both fail before reaching their assertions (fixture uses tier
`agency`, which the DB rejected — see PR-P0-02 — and a `workspaces.org_id` column that no longer exists).
So **tenant isolation has no passing automated proof in this repository today** apart from the new graph
test. PR-P1-07.

## Not covered

Full route-by-route IDOR review of 108 route modules and 159 inline routes; CSRF posture (Bearer tokens plus
cookie refresh); CORS config; rate limits under load; file upload paths; public report redaction (PR #294
changed it); Cloudflare and Railway boundaries; source maps in the deployed bundle.
