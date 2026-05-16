# Deployment Topology

## Overview

AiVIS Cite Ledger runs as a **single Railway service** in production, with local multi-process development via Docker Compose.

---

## Production: Railway

```
railway.json → startCommand: "npm --prefix server run start:prod"
```

**What runs in production:**

- `server/` — Express 5 monolith: API routes, auth, Stripe, scan pipeline, MCP
- **Workers**: BIX bot, stream workers, and publish-worker run as in-process loops
  started by the server startup sequence. They do not exist as separate Railway services.

**Why single-process:**
Railway free/hobby plans have a single-process constraint. Worker loops are bootstrapped
inside the server via `setInterval` / event-driven queues, not as separate OS processes.

---

## Local / CI: Docker Compose

```
docker-compose.yml → multiple named services
```

| Service          | Purpose                                  |
| ---------------- | ---------------------------------------- |
| `server`         | Express API + scan pipeline              |
| `bix-worker`     | BIX citation bot (port 3010)             |
| `publish-worker` | Remediation artifact publisher           |
| `browser-worker` | Cloudflare Worker dev proxy              |
| `postgres`       | Local Postgres (mirrors Supabase schema) |
| `redis`          | Session cache                            |

In Docker Compose, workers run as **separate containers** with their own processes.
This means local behaviour more closely mirrors a horizontally-scaled deployment than
the Railway single-process model does.

**⚠ Divergence risk:** Any logic that assumes separate-process workers (e.g. independent
crash recovery, worker-specific env vars) may behave differently in production unless
matched by the server-side loop startup code.

---

## Internal Worker → Server Communication

Workers call `server` via `POST /api/internal/worker/*` with the `X-Worker-Secret` header.

```
INTERNAL_API_SECRET=<shared secret>   # set in both worker and server env
```

If `INTERNAL_API_SECRET` is unset or mismatched, all worker publish calls return `403`.

---

## Agent Crew Routes

`/api/agent-crew/*` routes are **mounted but intentionally hard-disabled** (returns 503
`closed_beta` for all requests). This surface is not operational. Any architecture
documentation describing agent crew as active is aspirational, not current.

---

## Browser-Worker Disambiguation

| Path                      | What it is                                                                   |
| ------------------------- | ---------------------------------------------------------------------------- |
| `browser-worker/`         | Cloudflare Worker (backend edge proxy / bot). Deploy with `wrangler deploy`. |
| `workers/browser-worker/` | React admin UI for configuring the Cloudflare Worker. Built with Vite.       |

These are **not duplicates**. They are different layers of the same system: one is the
edge runtime, the other is its configuration interface.

