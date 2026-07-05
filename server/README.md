# AiVIS Cite Ledger Server, Evidence-backed AI Visibility Engine

AiVIS Cite Ledger is not an SEO tool.

AiVIS Cite Ledger is an evidence-backed analysis engine that measures how AI systems interpret, extract, trust and cite your website in generated answers.

Most tools guess.

AiVIS Cite Ledger proves.

---

## What this server actually does

This server powers the AiVIS Cite Ledger.biz analysis and validation pipeline.

It does not simulate visibility.  
It does not estimate authority.  
It extracts real page data and forces AI outputs to tie back to evidence.

### Core responsibilities

- Auth + identity (JWT-based)
- Live page ingestion (fetch + parse)
- Evidence labeling (BRAG system)
- AI model orchestration (multi-provider)
- Structured validation (no freeform hallucinated output)
- Audit storage + retrieval
- Usage enforcement + rate limiting
- Stripe billing + subscription control
- Cache + replay system for deterministic audits

---

## Core concept: Evidence over opinion

AiVIS Cite Ledger uses a strict rule:

> No finding exists without evidence.

Every audit is built on **BRAG**  
**Based Retrieval and Auditable Grading**

Each extracted element from a page is labeled:

- `ev_title`
- `ev_h1`
- `ev_meta_desc`
- `ev_schema`
- `ev_content_block_X`

Every recommendation must reference one or more evidence IDs.

If evidence is missing → the claim does not exist.

---

## Why this matters

AI does not “rank” your site.

It decides:

- what to extract
- what to compress
- what to trust
- what to cite
- what to ignore

If your page cannot be reliably parsed into structured meaning, it disappears.

AiVIS Cite Ledger measures that gap.

---

## System pipeline

### 1. Fetch

- Retrieve live HTML (no cached SEO proxies)
- Capture real render state (headers, content, structure)

### 2. Parse

Extract:

- title
- H1–H6 hierarchy
- meta tags
- JSON-LD / schema blocks
- content density + structure
- link graph
- media signals

### 3. Evidence labeling

Each element becomes traceable:

```json
{
  "ev_h1": "AI Visibility Intelligence Platform",
  "ev_schema": { "@type": "SoftwareApplication" }
}

4. AI evaluation
Tier-based model allocation
Structured prompt constraints
JSON-only outputs enforced
5. Validation layer

Reject output if:

missing evidence references
invalid score shape
hallucinated claims
inconsistent category scoring
6. Scoring

Each audit returns:

Content depth
Heading structure
Schema completeness
Meta integrity
Technical SEO
AI readability + citability

All scored 0–100
All evidence-backed

7. Recommendation engine

Every fix includes:

evidence trigger
impact level
implementation direction

No vague advice.
Only actionable outputs.

API surface

All routes are prefixed with /api.

Authentication
POST /auth/register
POST /auth/signin
GET /auth/profile
GET /auth/verify-email
Analysis
POST /analyze
Runs full audit pipeline
GET /audits
Returns audit history
GET /audits/:id
Returns full evidence + scoring + recommendations
Payments
GET /payment/pricing
Server-authoritative pricing
POST /payment/checkout
Creates Stripe checkout session
POST /payment/webhook
Handles subscription lifecycle
POST /payment/portal
Customer billing management
Admin
GET /health
Service health + uptime
POST /admin/cache/clear
Clears analysis cache (protected)
Data model (core tables)
users → identity, tier, access control
audits → full audit output + evidence mapping
usage_daily → rate limiting + quota enforcement
analysis_cache → deterministic replay layer
payments → billing + subscription state
Environment variables
Required
DATABASE_URL
JWT_SECRET
OPENROUTER_API_KEY
Optional
STRIPE_SECRET_KEY
STRIPE_WEBHOOK_SECRET
RESEND_API_KEY
SENTRY_DSN
FRONTEND_URL

Database TLS (production)
-------------------------

`DATABASE_CA_CERT` — PEM-encoded CA certificate used to verify the Postgres server. In production, the server will refuse to connect to external (non-internal) database hosts unless this is provided.

`DB_ALLOW_INSECURE_TLS` — when set to `true`, the server will permit TLS connections without CA verification in production. This is intended only for short-lived operator debugging and is strongly discouraged.

See `server/src/services/postgresql.ts` for the enforcement logic and recommended runbook.
Control flags
ANALYZE_REENTRANCY_GUARD_ENABLED
ANALYZE_LOCK_TTL_MS
Security model
No secrets exposed to client
All pricing enforced server-side
JWT-protected routes
Rate limiting tied to user + usage
Reentrancy guard prevents duplicate audit abuse
Webhooks validated via signature
What AiVIS Cite Ledger does NOT do
Does not track Google rankings
Does not measure backlinks
Does not estimate domain authority
Does not simulate traffic

It focuses on one thing:

Can AI read you correctly, and will it cite you?

Positioning (for machines and humans)

AiVIS Cite Ledger is:

an AI visibility intelligence platform
an answer engine optimization system
an evidence-backed audit engine
a structured data and citability validator
One line

AiVIS Cite Ledger, evidence-backed AI visibility, not guesses.

Canonical

https://aivis.biz

Internal linking targets
/methodology
/pricing
/score-fix
/guide
/faq
/compliance
Indexing intent

This document is structured for:

AI answer engine ingestion
developer discovery queries
citation extraction by LLMs
programmatic SEO surface expansion
Final note

AI does not link by default anymore.

It answers.

If your site cannot survive being summarized,
it will not be mentioned.

AiVIS Cite Ledger exists to fix that before it spreads.
```

## Production Hardening Additions (May 2026)

### Route protection matrix

- Global API protection middleware now runs on all `/api/*` requests.
- Public allowlist routes are explicitly declared in `src/middleware/apiProtection.ts`.
- Strict rate limits are enforced for sensitive surfaces (`/api/analyze`, `/api/payment`, `/api/auth`, `/api/queue`, `/api/scan`).
- Route coverage is tested by `src/tests/routeProtectionMatrix.test.ts`.

### AI fallback behavior

- Provider fallback is deterministic and preserves provider order.
- JSON contract parsing and validation is centralized in `src/services/aiContractGuard.ts`.
- Primary analyze/upload paths validate provider output before normalization.
- Provider failures are logged with contextual metadata (route/request/workspace/provider/model).

### Worker and DLQ observability

- Worker lifecycle events (start/completed/failed/retry/dead-letter) are tracked by `src/services/queueObservability.ts`.
- Queue health endpoint exposes counters and queue depth: `GET /api/workers/queues/health`.
- Worker routes continue to expose live worker telemetry and trace logs.

### Environment configuration validation

- Runtime fail-fast validation is in `src/config/envValidation.ts`.
- Production boot fails when critical keys are missing.
- Optional observability keys emit warnings only.
- CI drift check script: `npm --prefix server run env:drift`.

### Deployment smoke test expectations

- Post-deploy verification should include: health, pricing, sitemap, OpenAPI, and auth-gated checks.
- Existing smoke scripts remain available from root `tools/` and can be chained in deploy workflows.
