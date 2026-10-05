# API Origin Evidence — 2026-10-03

**Environment:** Production
**Observed time:** 2026-10-03 11:13 UTC (from response `Date` headers)
**Native Railway deployed commit:** `0cae22777d4004f96d44390ee0010b6ce4005527`

## Custom domain: `api.aivis.biz`

**Gate status:** `BLOCKED`
**Command:** `curl.exe -i https://api.aivis.biz/api/health`
**curl exit code:** `0` (HTTP errors do not cause curl to exit nonzero without `--fail`)
**Observed response:** `HTTP/1.1 502 Bad Gateway`, `Server: cloudflare`, body:

```json
{ "error": "Gateway misconfigured: RAILWAY_BACKEND_URL not set" }
```

**Classification:** Deployment/gateway configuration. This does not indicate an AiVIS application regression. The Cloudflare-facing HTTPS request receives an HTTP response, but the configured backend route is missing.

**Required remediation:** Configure `RAILWAY_BACKEND_URL` on the gateway/deployment service responsible for `api.aivis.biz`, pointing at the healthy Railway API origin (currently `https://aivis.up.railway.app`, unless the gateway configuration requires its internal Railway service URL). Then redeploy/restart the gateway and rerun this check. No application code change is indicated.

## Native Railway origin: `aivis.up.railway.app`

**Gate status:** `PASS` for native API health only
**Command:** `curl.exe -i https://aivis.up.railway.app/api/health`
**curl exit code:** `0`
**Observed response:** `HTTP/1.1 200 OK`, `Server: railway-hikari`, request ID `F5xFctbARcaKf212FFmdQQ`.

The body reports `status: ready`, deployed commit `0cae22777d4004f96d44390ee0010b6ce4005527`, `requiredFailures: []`, and health-check capabilities database `ready` (`query=ok`), Redis `ready` (`ping=PONG`), OpenRouter `ready`, workers `auditWorkersStatus: ok`, and queue depth `0`. It reports `degraded: true` because optional Perplexity is unavailable (`missingOptional: ["perplexity"]`).

**Scope limitation:** This is the API health endpoint's readiness report. It does not prove migration correctness, audit persistence, enqueue/consume processing, graceful worker shutdown, authorization isolation, Resend delivery, Stripe checkout/webhooks, URLScan, Prompt Intelligence's complete browser flow, or browser E2E.

## Release impact

The custom production API origin remains `BLOCKED`. Do not proceed with browser/API runtime gates through `api.aivis.biz` until its health endpoint returns HTTP 200 with AiVIS health JSON. Overall release verdict remains **NOT READY — runtime release gates have not been satisfied**.
