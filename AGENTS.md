## Repository mission

## Unified Foundation Prompt (Source of Truth)

Before writing copy, implementing user flows, or shipping UX changes, read and follow:

- `AIVIS_UNIFIED_FOUNDATION_PROMPT.md`
- `AIVIS_CONTENT_FRAMEWORK.md`

This file is the platform constitution for:

- voice and brand tone
- gap-evidence-fix content structure
- tier and gating logic
- citation authority checklist
- CTA policy
- seven-section content architecture across ledger, pricing, methodology, monitoring, prompt intelligence, analytics, and guides

If a proposal conflicts with the unified foundation prompt, the prompt wins.

This repository is an **evidence-based AI visibility engine**.

It determines whether entities (brands, domains, topics) appear inside AI-generated answers by producing and storing verifiable citation evidence.

The system is not an analytics dashboard.

It is a **deterministic pipeline that produces and persists visibility truth**.

---

## Core system model

All behavior in this repo must map to this pipeline:

INPUT
→ URL + optional entity seed

EXTRACTION
→ structured entity graph

QUERY GENERATION
→ intent + comparative + AI-style queries

EXECUTION
→ parallel search + AI model evaluation

LEDGER
→ immutable citation records per query result

REGISTRY
→ aggregated visibility + authority + coverage metrics

INSIGHTS
→ gaps, displacement, missing presence

ACTIONS
→ structured remediation outputs tied to evidence

---

## Execution pipeline (canonical order)

Every `/api/analyze` invocation MUST traverse these stages in order.
Stages 5–6 run concurrently (fork/join). Stages 7–8 are strictly sequential and immutable.

### 1. INPUT VALIDATION

- `sanitizeInput()`, strip dangerous characters from all user-supplied fields
- `isSafeExternalUrl()`, block private/localhost IPs, reject non-http(s) schemes
- Zod schema validation, reject malformed payloads before any DB or AI call

### 2. AUTHENTICATION

- `authRequired` middleware, validate JWT, enforce email verification
- Resolve user identity + canonical tier from `users` table

### 3. USAGE ENFORCEMENT

- `usageGate`, check monthly scan count against `TIER_LIMITS[tier].scansPerMonth`
- `incrementUsage`, pre-execution lock written to `usage_daily` before scan begins

### 4. ENTITY EXTRACTION

- `scraper.ts` (Puppeteer), fetch and parse target URL
- `buildEntityProfile()` (`entityProfile.ts`): builds deterministic niche + ranked topic phrases from page content
  - **Tagline filter**: headings are passed through `isMarketingTagline()` before 3x-weighted topic scoring; headings dominated by marketing buzzwords (scale, launch, build, free, etc.) are dropped so they cannot contaminate generated queries
  - **Brand resolution priority**: og:site_name → JSON-LD Organization name → hostname stem (prevents brand = undefined or hostname-as-brand fallback)
  - **Person-name filter**: two-word phrases matching common first names are stripped to prevent bio copy from seeding "who is [person]" queries
- Build structured entity graph from page content (brand, product, topic signals)

### 5. PARALLEL SIGNAL LAYER _(fork, all run concurrently)_

- **citationTester**, CORE TRUTH ENGINE; real-web citation rate measurement pipeline:
  1. `fetchWebSearchResults(query)` — scrapes Bing HTML (via `scrapeBingRaw`) for the query, returns up to 10 real live pages with URL, title, and snippet
  2. `buildCitationPrompt(query, searchResults)` — sends real retrieved pages to the LLM with a scoring rubric (0-100 per page: +30 direct answer clarity, +20 structured content, +15 trust signals, +15 intent match, +10 depth, +10 entity clarity; deductions for thin/ad-heavy/directory pages)
  3. `parseScorePagesFromResponse()` — parses pipe-delimited LLM output (`SCORE | DOMAIN | WHY AI WOULD CITE | FORMAT TYPE | TRUST SIGNALS`)
  4. `buildDirectCitationResult()` — checks if target brand or domain appears in any scored page; falls back to legacy `analyzeMention()` only if no scored pages parsed
  5. All model paths (Perplexity/sonar-pro, Gemini, Claude, GPT-4o-mini, Mistral, Llama) receive the same real search results — this is NOT simulation
- **webSearch**, DDG + Bing HTML scrape for external validation
- **duckDuckGoSearch**, instant answer graph extraction
- **aiProviders**, multi-model inference via `callAIProvider()` (tier-allocated models)
- **mentionTracker**, 19 free external sources (Reddit, HN, GitHub, etc.)
- **serpService**, SerpAPI SERP signals _(Alignment+ only; skipped for observer/starter)_

### 6. CITATION RESOLUTION GATE _(join)_

- Every AI claim MUST be:
  - (a) citation-backed, matched to a real web result or SERP signal, OR
  - (b) labeled `"uncited"`, surfaced as a gap
- Uncited claims are downgraded in score and flagged in the ledger

### 7. LEDGER COMMIT _(immutable)_

- Write citation records to `citation_ledger` with `scan_id` foreign key
- Hash-lock result, no post-write mutation permitted
- Assigns stable `scan_id` used as traceability root for all downstream outputs

### 8. REGISTRY DERIVATION _(read-only)_

- Compute `visibility_registry` aggregates ONLY from committed ledger rows
- No external input may mutate registry values
- Derived metrics: visibility score, authority score, entity clarity, query coverage

### 9. RESPONSE ASSEMBLY

- Assemble structured JSON response from registry + ledger data
- Include traceability metadata: `scan_id`, `model_count`, `triple_check_enabled`, `execution_class`
- Cache result in `analysis_cache` keyed by normalised URL

---

## Architectural truth (non-negotiable)

## Actor Model (Mandatory)

All design, docs, prompts, and APIs must preserve explicit actor boundaries:

1. **PLATFORM OWNER**

- Internal AiVIS Cite Ledger operator managing infrastructure, policy, and orchestration.

2. **WORKSPACE MEMBER**

- External customer using SaaS product features.

3. **AGENT RUNTIME**

- Automated workers, schedulers, and background execution loops.

Rules:

- Never describe platform-owner controls as workspace-member capabilities.
- Never describe runtime internals as customer-facing guarantees.
- Never use ambiguous "you" in requirements, prompts, docs, or UX copy.

---

## Audit Scale Separation (Mandatory)

At 1000+ audits, the system must separate these concerns:

1. **Discovery**

- Broad URL enumeration and topology mapping.

2. **Sampling**

- Deterministic selection of pages for expensive analysis.

3. **Deep Analysis**

- Forensic AI visibility scoring and evidence generation.

Audit telemetry must expose this split explicitly to prevent trust regressions:

- `urls_discovered`
- `pages_sampled`
- `pages_fully_audited`
- sampling strategy + coverage metrics

A hard cap in sampling must never be represented as total site size.

---

### 1. Ledger is the source of truth

All insights must originate from `citation_ledger`.

No UI, API, or AI response may fabricate:

- visibility scores
- authority claims
- presence assertions

---

### 2. Registry is derived only

`visibility_registry` and related aggregates:

- must be computed
- never manually authored
- never overridden by client or API

---

### 3. UI is a projection of system state

There are only 3 UI states:

- scan input
- live execution stream
- evidence/result view

No persistent dashboard exists in scan flow.

---

### 4. MCP / API / OAuth are system interfaces

These are not separate products.

They are access layers to the same engine:

- MCP = tool execution interface
- WebMCP = browser automation interface
- External API = programmatic ledger/registry access
- OAuth = scoped access to evidence system

All routes must resolve to the same underlying truth engine.

---

### 5. Content system is evidence-bound

All generated content (blogs, reports, exports):

MUST:

- reference ledger or registry data
- reflect scan outputs
- remain reproducible

MUST NOT:

- invent visibility claims
- describe system capabilities not backed by code paths
- diverge from pipeline truth

---

### 6. UI architecture rule

There are only two shells:

PUBLIC SHELL
→ marketing + documentation only

SCAN SHELL (PRIMARY SYSTEM)
→ full-screen state machine
→ no sidebar
→ no persistent navigation

Legacy dashboards are deprecated and must not expand.

---

### 7. Security and data integrity rules

- all user inputs must pass sanitization middleware
- external URLs must be validated before processing
- AI keys remain server-side only
- all analysis outputs must be traceable to scan_id + ledger entries

---

### 8. Tiering system (canonical)

Only these canonical tiers exist:

observer
starter
alignment
signal
agency
scorefix (one-time remediation)

All access control must derive from `shared/types.ts`.

No UI or API may define ad-hoc plan names.

---

### 9. Stripe alignment rule

Stripe products MUST map 1:1 to canonical tiers.

Webhook events are authoritative for:

- subscription state
- entitlement changes
- feature access

No local overrides are allowed.

---

### 10. Content generation constraint

Any AI-generated output must be:

- tied to scan_id OR ledger OR registry state
- reproducible from stored inputs
- consistent across re-execution

---

## Hard rule

If a feature, UI element, API route, or AI output cannot be traced to:

- scan lifecycle event OR
- ledger entry OR
- registry computation OR
- entitlement mapping

it is invalid and must be refactored or removed.

---

## Dataset Visibility Distribution Layer (migration 025)

> Added: production multi-tenant dataset traceability system. All dataset pipeline code must honour the contracts in `.github/instructions/dataset-visibility-contract.instructions.md`.

### What this layer adds

The dataset pipeline now tracks **distribution + traceability**, not just storage. Every dataset entry knows:

1. **Visibility score**, fraction of AI probes where it was cited
2. **Drift index**, how much the AI's response to it has changed vs. baseline
3. **Citation probability**, derived at audit time from coverage across query patterns
4. **Retrieval context**, which query + URL + model produced this entry
5. **Observation history**, full timeline in `dataset_visibility` table
6. **Citation records**, deterministic hash-locked entries in `dataset_citations`

### New tables (migration 025)

| Table                | Purpose                                                               |
| -------------------- | --------------------------------------------------------------------- |
| `dataset_visibility` | One row per visibility observation event; linked to `dataset_entries` |
| `dataset_citations`  | Deterministic citation records; `citation_hash` UNIQUE, idempotent   |

### New columns on `dataset_entries` (migration 025)

| Column                   | Type        | Purpose                                                     |
| ------------------------ | ----------- | ----------------------------------------------------------- |
| `visibility_score`       | FLOAT       | Fraction of probes where entity was cited                   |
| `drift_index`            | FLOAT       | 0–1 drift vs. baseline AI response                          |
| `citation_probability`   | FLOAT       | Expected citation probability across query types            |
| `last_visibility_update` | TIMESTAMPTZ | Last time visibility fields were written                    |
| `retrieval_context`      | JSONB       | `{query, url, visibility_score, brag_confidence, model_id}` |

### New pipeline functions

All exported from `server/src/services/datasetPipeline.ts`:

| Function                                             | Purpose                                          |
| ---------------------------------------------------- | ------------------------------------------------ |
| `computeCitationHash(entryId, url, query)`           | Deterministic SHA-256 citation fingerprint       |
| `deriveVisibilityStatus(score, driftIndex)`          | Returns `'alive' \| 'dead' \| 'drifting'`        |
| `recordVisibilityObservation(entryId, userId, opts)` | Writes to `dataset_visibility` + backfills entry |
| `recordCitation(entryId, userId, opts)`              | Inserts into `dataset_citations` (idempotent)    |
| `getVisibilityHeatIndex(userId, vertical?)`          | Returns entries ranked by visibility_score       |

### New BullMQ worker

`server/src/workers/datasetVisibilityWorker.ts`, concurrency 16, consumes `dataset-visibility` queue.

### New API routes

| Method | Route                            | Auth          | Purpose                                        |
| ------ | -------------------------------- | ------------- | ---------------------------------------------- |
| GET    | `/api/dataset/visibility/heat`   | Signal+ JWT   | Snapshot of top-ranked entries by score        |
| GET    | `/api/dataset/visibility/stream` | Signal+ JWT   | SSE live stream, pushes `event: heat` every 8s |
| POST   | `/api/dataset/visibility/record` | X-Service-Key | Internal: Cloudflare worker → server reporting |

### Cloudflare visibility-worker v2.0.0

`workers/visibility-worker/` now supports:

- `PUBLISHED` events, probe + drift + BRAG, optional API post
- `DATASET_VISIBILITY_PROBE` events, always posts to `/api/dataset/visibility/record`
- KV-based drift detection (Jaccard fingerprint comparison)
- `AIVIS_API_URL` + `AIVIS_SERVICE_KEY` env vars for direct server integration

See `browser-worker/AGENTS.md` for full event schema and env var reference.

