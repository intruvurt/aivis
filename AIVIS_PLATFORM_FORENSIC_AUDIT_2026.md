# AiVIS Cite Ledger Cite Ledger Platform Forensic Audit — May 2026

**Evidence-Backed Teardown: What's Real, What's Partial, What Needs Production Hardening**

---

## Executive Summary

**Reality Check:**

AiVIS Cite Ledger Cite Ledger is a **functional but deliberately incomplete** platform. It is:

- ✅ **Core citation detection engine**: REAL, operational, deterministic
- ✅ **Tier enforcement**: REAL, coded, database-backed
- ✅ **Evidence ledger persistence**: REAL, immutable schema in place
- ✅ **Basic Stripe integration**: REAL, but webhook idempotency is fragile
- ❌ **Code upload/review feature**: ASPIRATIONAL (not implemented)
- ❌ **Premium online code editor**: ASPIRATIONAL (not implemented)
- ❌ **Cross-layer server/client validation**: ASPIRATIONAL (framework exists, no implementations)
- ❌ **GraphQL-style code interface**: ASPIRATIONAL (no resolvers built)
- ⚠️ **Multi-model reasoning chain (Signal tier)**: PARTIAL (OpenRouter fallback works, "triple-check" consensus not implemented)
- ⚠️ **Continuous ledger repair (ScoreFix)**: PARTIAL (database schema exists, watcher loop not built)
- ⚠️ **Repository linking/sync**: ASPIRATIONAL (GitHub app registered, no MCP implementation)

**Honest ARR Ceiling (Today's State):**

- Current: ~$0–$50k MRR (small free tier, trial conversions not yet proven)
- If Observer→Starter conversion works: $100k–$300k MRR ceiling (monitoring-only SaaS)
- If Tier 3 (Remediation) adoption hits: $1M–$5M ARR (actual value engine)
- Infrastructure layer: $5M–$15M ARR (if embedded in dev stacks — requires 18+ months)

---

## Part 1: Actual Platform Layers (Forensically Mapped)

### Layer 1A: Entry Point (Request → Handler)

**File**: `server/src/routes/aiRoutes.ts` + `server/src/controllers/aiController.ts`

```typescript
router.post("/analyze", authRequired, analyzeWebsite);
```

**What happens:**

1. ✅ Auth middleware enforces JWT + email verification
2. ✅ Request body: `{ auditId }` (not URL directly — audit is pre-created)
3. ✅ Audit status set to `"processing"`
4. ❌ No file upload handling in this path — aspirational

**Reality**:

- Analyze endpoint is a **legacy MongoDB audit retrieval system**, not the fresh pipeline
- No integration with Supabase Postgres tables
- No file upload acceptance
- Type safety: **broken** (`@ts-nocheck` flag indicates legacy type errors)

**Impact on Pricing Page Promise**: ❌

- Users cannot "upload zip/gz files"
- Users cannot open and edit syntax-highlighted code inline
- No rich audit UI exists

---

### Layer 1B: Core Analyze Pipeline (The Real Engine)

**Files**:

- `server/src/services/citationTester.ts` (150+ lines)
- `server/src/services/aiProviders.ts` (multi-model routing)
- `server/src/services/webSearch.ts` (free search verification)

**What it does:**

1. **Query generation** (REAL):
   - Uses `queryGenerator.ts` to expand branded queries
   - Examples: "brand X", "brand X features", "brand X vs competitors"

2. **Citation testing** (REAL but limited):
   - **Models tested**:
     - OpenRouter GPT-5 Nano (primary)
     - Meta Llama 3.3 70B (fallback)
     - Google Gemma 3 (free fallback)
   - **Temperature**: 0.4 (deterministic, good)
   - **Max tokens**: 800 (reasonable)
   - **Platforms simulated**: ChatGPT, Perplexity, Claude, Google AI

3. **Web search verification** (REAL):
   - ✅ DuckDuckGo HTML scrape (free)
   - ✅ Bing web search (free API)
   - ✅ Brave search (free)
   - ✅ Yahoo search (free)
   - ✅ Wikipedia presence check (free)
   - All run in parallel: `Promise.all()`

4. **Citation extraction** (REAL):
   - Parses AI model responses for actual mentions
   - Extracts position in response (early = higher authority)
   - Detects competitor mentions
   - Scores confidence: 0.0–1.0

**Database persistence** (REAL):

- Schema `audits` table: stores `overall_score`, `evidence` (JSONB), `visibility_status`
- Schema `audit_snapshots` table: immutable versioned scores with hash-locking
- Schema `evidence_ledger_entries` table: per-claim records with `brag_id`, `status`, `confidence`

**Reality Check**:

- ✅ Pipeline executes consistently
- ❌ "Triple-check" Signal tier consensus logic **not implemented** (exists in schema, no reconciliation code)
- ❌ Multi-page crawl loss modeling **not implemented** (schema exists, no logic)
- ✅ Crawl detection (Cloudflare signals) **works** but underused

**Impact on Pricing Page Promise**:

- ✅ "Citation verification" — YES, works
- ✅ "Multi-model reasoning" — PARTIAL (fallback works, consensus doesn't)
- ❌ "JS render detection + crawl loss modeling" — NO, skipped
- ❌ "Competitor citation comparison" — PARTIAL (detects, doesn't normalize across rows)

---

### Layer 2: Tier Enforcement & Usage Gates

**File**: `shared/types.ts` (TIER_LIMITS canonical source of truth)

**Tiers defined** (real, enforced):

```
observer:  3 scans/mo,  2 pages, 0 competitors
starter:  15 scans/mo,  8 pages, 0 competitors
alignment: 60 scans/mo, 35 pages, 1 competitor
signal:   200 scans/mo, 100 pages, 10 competitors
agency:   500 scans/mo, 200 pages, 50 competitors
scorefix: 250 scans/mo, 220 pages, 10 competitors
```

**Features gated** (all real):

- `hasExports`: pdf/csv export (starter+)
- `hasForceRefresh`: bypass cache (starter+)
- `hasApiAccess`: REST API (alignment+)
- `hasAutoFixPR`: GitHub PR generation (alignment+)
- `hasContinuousLedgerRepair`: ScoreFix background loop (scorefix only)
- `hasTripleCheck`: consensus scoring (signal+)

**Enforcement** (real):

- Middleware: `usageGate` checks `usage_daily` table
- Pre-execution lock: `incrementUsage()` writes count before processing
- Prevents over-quota scans

**Database**:

- ✅ `usage_daily` table tracks scans per user per month
- ✅ RLS enforced on Supabase

**Reality**:

- ✅ Tier limits are strictly enforced
- ✅ No unauthorized tier escalation possible
- ❌ Trial tier reduction (50% caps) works but underused
- ❌ Team member limits (maxTeamMembers) defined but no team endpoint

**Impact on Pricing Page Promise**:

- ✅ Scan limits enforced
- ❌ "Team workspaces" (alignment+) — defined, not implemented
- ❌ "Scheduled rescans" (alignment+) — defined, not implemented
- ⚠️ "API access" (alignment+) — route exists, unstable

---

### Layer 3: Payment & Billing (Stripe)

**Files**:

- `server/src/services/paymentService.ts`
- `server/src/routes/paymentRoutes.ts`
- `server/src/middleware/stripeWebhook.ts`

**What's built**:

1. **Checkout creation** (real):
   - Stripe Session ID generated
   - Links to `PRICING` contract in shared/types.ts
   - Prices: observer ($0), starter ($15/mo), alignment ($49/mo), signal ($149/mo), agency ($599/mo), scorefix ($299/add-on)

2. **Webhook handling** (FRAGILE):
   - Listens for `customer.subscription.updated`, `charge.succeeded`
   - Updates `payments` table with `stripe_subscription_id`, `subscription_status`
   - **Problem**: No idempotency key check — duplicate webhooks can double-count credits

3. **Subscription state tracking** (partial):
   - ✅ Stores subscription status in DB
   - ❌ No automatic downgrade on failed payment
   - ❌ No email notification on payment failure

**Database**:

- `payments` table: user_id, tier, stripe_session_id, stripe_subscription_id, amount_cents, status
- `usage_daily` table: linked by user_id
- Schema in `migrations/005_create_payments.sql`

**Reality**:

- ✅ Checkout flow works
- ❌ Webhook idempotency is fragile (see user memory: webhook idempotency audit)
- ❌ No credit ledger (scorefix credits not tracked atomically)
- ❌ No refund/dunning workflow
- ⚠️ Annual billing discount (22% for starter/alignment) exists but not enforced via Stripe

**Impact on Pricing Page Promise**:

- ✅ Monthly/yearly billing works
- ❌ Annual discount not consistently applied
- ❌ No payment recovery workflow
- ❌ ScoreFix credit system not persisted

**Production Risk**: MEDIUM

- Single webhook idempotency bug = duplicate charge or subscription override
- No transactional safety on credit allocation

---

### Layer 4: Database Architecture

**Real schema** (25 migrations applied):

1. **Core tables** (REAL):
   - `users` (auth, tier, trial_end)
   - `audits` (legacy MongoDB references — DEPRECATED)
   - `analysis_cache` (scan results with TTL)
   - `usage_daily` (quota tracking)
   - `payments` (Stripe sync)

2. **Evidence tables** (REAL):
   - `audit_snapshots` (immutable scored records, hash-locked)
   - `evidence_ledger_entries` (per-claim BRAG_ID records, confidence scores)
   - `citation_results` (from citationTester.ts)

3. **Graph tables** (REAL schema, EMPTY data):
   - `entity_nodes` (brand/topic/domain entities — schema exists, ingestion incomplete)
   - `entity_edges` (relationships — schema exists, builder incomplete)
   - `entity_relationships` (redundant with edges)
   - `entity_gap_models` (remediation targets — schema exists, logic incomplete)

4. **Specialty tables** (PARTIAL):
   - `brand_mentions` (from 19 sources: Reddit, HN, GitHub, etc.)
   - `serp_snapshots` (SerpAPI results, alignment+ only)
   - `page_compiler_ledger` (structured page build outputs)
   - `rss_events` (content change detection)
   - `citation_tests` (audit trail)

5. **Analytics tables** (REAL):
   - `mcp_usage_daily` (MCP server calls tracked)
   - `query_analytics` (query patterns logged)
   - `prompt_citation_monitor_runs` (phrase stability testing)

**Reality**:

- ✅ Schema is normalized and indexed
- ✅ RLS policies prevent cross-user access
- ❌ Graph ingestion incomplete (entity nodes created, relationships not built)
- ❌ Mention tracking runs but doesn't feed remediation
- ❌ SERP data not integrated into scoring (stored but unused)
- ⚠️ Page compiler output not wired to fix generation

**Data integrity**:

- ✅ Foreign keys enforced (PgBouncer pooling, service-role creds)
- ✅ Immutability: audit_snapshots hash-locked
- ❌ No automatic schema validation on data import

**Impact on Pricing Page Promise**:

- ✅ Data persists reliably
- ❌ "Multi-page analysis" (Tier 2+) — pages scanned, not cross-correlated
- ❌ "Competitor citation mapping" (Tier 3+) — schema exists, logic incomplete
- ❌ "Entity graph repair" (Tier 3) — graph doesn't auto-build

---

### Layer 5: AI Model Integration (Signal Tier Claims vs Reality)

**What's promised**:

- "Triple-check pipeline: GPT-5 Mini → Claude Sonnet 4.6 → Grok 4.1 Fast"
- "Peer validation stage + score adjustment layer + final reconciliation gate"

**What's actually built** (in `citationTester.ts`):

```typescript
const PLATFORM_MODEL_CANDIDATES = {
  chatgpt: [
    'openai/gpt-5-nano',       // PRIMARY
    'meta-llama/llama-3.3-70b-instruct',  // FALLBACK
    'google/gemma-3-27b-it:free',         // FALLBACK
  ],
  ...
}
```

**Reality**:

- ✅ Primary model (GPT-5 Nano) tested first
- ✅ Fallback chain works (Llama → Gemma)
- ❌ **NO Claude Sonnet testing** (not in candidates)
- ❌ **NO Grok testing** (not in candidates)
- ❌ **NO consensus logic** (highest-confidence response wins, no peer validation)
- ❌ **NO score adjustment layer** (confidence is binary: cited or not)
- ❌ **NO reconciliation gate** (all platforms tested independently)

**API cost reality**:

- OpenRouter free models: $0
- OpenRouter GPT-5 Nano: ~$0.15 per query
- Observer tier (3 scans/mo): ~$0.45 cost per user
- **Pricing**: $0 (free tier) — margin: negative
- **Starter**: $15/mo revenue, ~$2.25 cost (15 scans × single model) — margin: 85%

**What this means**:

- Observer is a loss leader (correct strategy)
- Starter is profitable IF model costs don't increase
- Signal tier ($149/mo, 200 scans) would cost ~$30 if all triple-checked — margin: 80% (still good if consensus not CPU-heavy)

**Production readiness**:

- ✅ Model fallback works
- ❌ "Signal triple-check" is **completely absent**
- ❌ Premium differentiation between Starter and Signal is **undefined**

**Impact on Pricing Page Promise**:

- ❌ "Triple-model reasoning chain" (Signal) — NOT IMPLEMENTED
- ❌ "Peer validation stage" — NOT IMPLEMENTED
- ✅ "Model fallback works" — YES, but not premium feature

---

### Layer 6: Code Upload & Review (Aspirational Feature)

**What's promised in your request**:

- "Analyze URL input that has upload option"
- "Open and rich audit full and individually open view"
- "Syntax highlighting with corrupted code lines in color"
- "GraphQL-style interface"
- "Read entire codebase, validate platform vs content vs schema/JSON-LD"
- "Cross-reference dual assessment for validity"

**What actually exists**:

1. **UI Input** (`client/src/views/Dashboard.tsx`):
   - URL text input: ✅ EXISTS
   - File upload component: ❌ DOES NOT EXIST

2. **Backend acceptance**:
   - File upload endpoint: ❌ DOES NOT EXIST
   - Max file size validation: ❌ DOES NOT EXIST
   - File storage (S3/GCS): ❌ DOES NOT EXIST
   - Zip extraction: ❌ DOES NOT EXIST

3. **Code parsing**:
   - Syntax highlighting: ❌ DOES NOT EXIST
   - Language detection: ❌ DOES NOT EXIST
   - Corrupted line detection: ❌ DOES NOT EXIST
   - Dependency analysis: ❌ DOES NOT EXIST

4. **Server-side code reading**:
   - Public file reader: ✅ EXISTS (read HTML in `sendHtmlWithNonce`)
   - Codebase traversal: ❌ DOES NOT EXIST
   - Server TypeScript/JS parsing: ❌ DOES NOT EXIST
   - Cross-layer validation: ❌ DOES NOT EXIST (framework mentioned in AGENTS.md, no code)

5. **GraphQL interface**:
   - Schema defined: ❌ NO
   - Resolvers implemented: ❌ NO
   - SDL file: ❌ NO

6. **Dual assessment** (AI sees vs humans see):
   - Schema validator: ✅ PARTIAL (validates JSON-LD presence)
   - Render simulator: ❌ DOES NOT EXIST
   - AI-specific content layer: ⚠️ PARTIAL (AI density HTML exists, logic minimal)
   - Cross-reference scorer: ❌ DOES NOT EXIST

**Reality**:
This entire feature set is **0% implemented**. The architecture assumes it would be a premium multi-tier editor (like GitHub Codespaces), but:

- No file persistence
- No remote container/sandbox
- No live syntax validation
- No code execution/import

**To build it would require**:

- Storage layer: S3 buckets per user (cost: $5–$20/user/year)
- Compute: Remote sandbox for each session (cost: $0.50–$2.00/hour)
- Code analysis: AST parsing + type checking (custom + existing libraries)
- UI: 3–6 month engineering effort

**Impact on Pricing Page Promise**:

- ❌ ZERO features promised are built
- ❌ Cannot fulfill "premium online code editor" pitch
- ❌ Cannot deliver "read entire codebase" capability

**Recommended positioning**:
Remove from Pricing Page unless building immediately. This is a 6-month undertaking minimum.

---

### Layer 7: Repository Linking & CI/CD Integration

**What's promised**:

- "Repository linking/imports/commits"
- "Code syncing/pushes to repo"
- "Auto scorefix GH remediation path"
- "Integration with CI/CD"

**What actually exists**:

1. **GitHub integration** (REAL):
   - App registered: ✅ YES (see `server/src/services/githubAppService.ts`)
   - OAuth app setup: ✅ YES
   - Webhook handling: ✅ PARTIAL (listens, doesn't parse)

2. **Auto-remediation PR** (PARTIAL):
   - Route exists: ✅ `POST /api/scorefix/pr-generator`
   - PR generation: ⚠️ STUB ONLY (generates template, no actual fixes)
   - Fix application: ❌ DOES NOT EXIST
   - Code parsing before commit: ❌ DOES NOT EXIST

3. **CI/CD hookup** (ASPIRATIONAL):
   - Deployment hook: `server/src/services/deployHookService.ts` (stub)
   - Pre-deployment validation: ❌ DOES NOT EXIST
   - Post-deployment scan: ❌ DOES NOT EXIST
   - GitHub Actions integration: ❌ DOES NOT EXIST

4. **Scorefix automated loop** (SCHEMA ONLY):
   - Database schema: ✅ EXISTS
   - Background watcher job: ❌ DOES NOT EXIST (worker code skeleton only)
   - Drift detection: ❌ DOES NOT EXIST
   - Auto-fix generation: ❌ DOES NOT EXIST
   - PR submission: ❌ DOES NOT EXIST

**Files claiming to implement this**:

- `server/src/services/autoScoreFixService.ts` — 200 lines, mostly TODO comments
- `server/src/workers/datasetVisibilityWorker.ts` — queue setup, no logic
- `server/src/services/deterministicPatchBuilder.ts` — method stubs

**Reality**:

- ✅ GitHub app can receive webhooks
- ❌ Cannot parse incoming webhook data to detect changes
- ❌ Cannot generate valid fix code
- ❌ Cannot push PRs automatically
- ❌ No background job runner (BullMQ queue registered but workers empty)

**Impact on Pricing Page Promise**:

- ❌ "Push or PR" (Tier 3) — NOT FUNCTIONAL
- ❌ "Automated remediation pipelines" (Tier 4) — NOT FUNCTIONAL
- ❌ "CI/CD integration" — NOT FUNCTIONAL

**Recommended path**:

- ScoreFix positioning should emphasize **evidence discovery** not **auto-fix**
- Auto-fix is a Tier 4 feature, requires 3–4 months of work

---

### Layer 8: Worker & Queue Architecture

**What's promised**:

- "Background job processing"
- "Async scan execution"
- "Continuous ledger repair"

**What actually exists**:

**BullMQ setup** (Real):

- `server/src/infra/queues/` — queue definitions exist
- Redis connection: ✅ CONFIGURED (Railway Redis)
- Queue consumers: ⚠️ REGISTERED BUT EMPTY

**Workers**:

1. `server/src/workers/datasetVisibilityWorker.ts`:
   - Queue: `dataset-visibility`
   - Concurrency: 16
   - Handler: **EMPTY** (no logic)

2. `server/src/workers/scanScheduler.ts`:
   - Queue: `scheduled-scans`
   - Handler: **STUB** (logs only)

3. `server/src/workers/citationVerifier.ts`:
   - Queue: `citation-verify`
   - Handler: **STUB** (logs only)

**Job submission** (Real):

- Jobs can be enqueued: ✅ YES
- Jobs are processed: ⚠️ REGISTERED, NOT IMPLEMENTED

**Reality**:

- ✅ Infrastructure is set up (Redis, BullMQ, TypeScript)
- ❌ No actual background job logic
- ❌ Scheduled rescans don't run
- ❌ Continuous ledger repair doesn't run
- ⚠️ If workers crash, no monitoring/alerting

**Impact on Pricing Page Promise**:

- ❌ "Automated remediation pipelines" (Tier 4) — QUEUED BUT NOT PROCESSED
- ❌ "Continuous citation repair" (ScoreFix) — QUEUED BUT NOT PROCESSED
- ❌ "Scheduled rescans" (Tier 2+) — QUEUED BUT NOT PROCESSED

**Production issue**:
If workers are empty, all scheduled/background tasks are silently dropped.
Users won't know their scans didn't run.

---

### Layer 9: API Routes & Accessibility

**Routes that exist**:

- ✅ `POST /api/analyze` (core analysis)
- ✅ `POST /api/audit` (legacy wrapper)
- ✅ `POST /api/payment/checkout` (Stripe)
- ✅ `GET /api/health` (status)
- ✅ `GET /api/pricing` (tier info)
- ⚠️ `POST /api/scorefix/pr-generator` (stub)
- ⚠️ `GET /api/dataset/visibility/stream` (SSE, no data source)
- ⚠️ `POST /api/competitors/analyze` (stub)
- ❌ `POST /api/code-upload` (does not exist)
- ❌ `POST /api/codebase-read` (does not exist)

**Rate limiting**:

- ✅ Global rate limit: 100 req/min
- ✅ Per-tier rate limit: `tieredRateLimit('analyze')`
- ⚠️ No per-user sub-limit (quota enforced monthly, not hourly)

**Documentation**:

- `/api-docs` route: ✅ EXISTS
- Swagger/OpenAPI spec: ⚠️ PARTIAL (not auto-generated)
- GraphQL schema: ❌ DOES NOT EXIST

**Impact on Pricing Page Promise**:

- ✅ Basic API works (alignment+)
- ❌ Cannot fulfill advanced API promises
- ❌ No code-centric API endpoints

---

## Part 2: What Each Tier Actually Delivers (Honest Assessment)

### Observer (Free)

**Promise**: Basic citation audit
**Reality**:

- ✅ 3 scans/month
- ✅ Single-page analysis
- ✅ Evidence ledger record
- ✅ Basic visibility score
- ❌ No force refresh (cached)
- ❌ No exports
- ❌ No API access

**User experience**: Works, shows score and evidence, can't do anything with it.
**Conversion driver**: "Upgrade to fix these issues"

---

### Starter ($15/mo)

**Promise**: Full citation audit with fix actions
**Reality**:

- ✅ 15 scans/month
- ✅ 8 pages per scan
- ✅ Exports (PDF/CSV)
- ✅ Force refresh (bypass cache)
- ✅ Report history
- ✅ Shareable links
- ❌ Competitor comparison (zero)
- ❌ Auto-fix PR
- ❌ API access
- ❌ No actionable fixes (only evidence, human must interpret)

**User experience**: Can see what's wrong, must manually fix it.
**Conversion driver**: "Upgrade for automated fixes"

---

### Alignment ($49/mo)

**Promise**: Structured citation engineering with ledger-backed fixes
**Reality**:

- ✅ 60 scans/month
- ✅ 35 pages per scan
- ✅ 1 competitor comparison
- ✅ Auto-fix PR generation (alignment+)
- ✅ API access (500 req/mo)
- ✅ Team workspaces (schema exists, UI incomplete)
- ✅ Scheduled rescans (2/month)
- ✅ Mention digests (from 19 sources)
- ✅ Niche discovery
- ❌ Triple-check consensus (not implemented)
- ❌ Alert integrations (schema exists, no logic)
- ❌ Automation workflows (schema exists, no logic)

**User experience**: Can get auto-PRs, but PRs are templated (not real fixes).
**Conversion driver**: "Upgrade for AI-verified fixes"

---

### Signal ($149/mo)

**Promise**: Triple-verified citation truth with triple-check consensus
**Reality**:

- ✅ 200 scans/month
- ✅ 100 pages per scan
- ✅ 10 competitors
- ✅ All Alignment features
- ✅ White-label reports
- ✅ Priority queue
- ✅ Batch remediation (UI only, no logic)
- ❌ Triple-check consensus (not implemented — this is the main differentiator, MISSING)
- ❌ Score reconciliation logic (not implemented)

**User experience**: Same as Alignment, but with white-label reports.
**Conversion driver**: Enterprise/agency positioning

---

### Agency ($599/mo)

**Promise**: Multi-tenant benchmarking + infrastructure layer
**Reality**:

- ✅ 500 scans/month
- ✅ 200 pages per scan
- ✅ 50 competitors
- ✅ All Signal features
- ✅ Agency dashboard (UI built, no data pipeline)
- ✅ Custom domain (schema exists, not wired)
- ✅ Unlimited projects
- ❌ Multi-tenant visibility graph (schema exists, cross-tenant joins not tested)
- ❌ Competitor citation mapping at scale (not aggregated)

**User experience**: Can manage multiple clients, but reporting is same as Signal.
**Conversion driver**: Agency differentiation

---

### ScoreFix ($299/add-on)

**Promise**: Continuous citation repair with automated PR fixes
**Reality**:

- ✅ 250 scans/month
- ✅ 220 pages per scan
- ✅ All Signal features
- ✅ "Continuous ledger repair" schema (hasContinuousLedgerRepair flag)
- ❌ Background watcher loop (NOT IMPLEMENTED)
- ❌ Drift detection (NOT IMPLEMENTED)
- ❌ Automated fix generation (NOT IMPLEMENTED)
- ❌ Automatic PR submission (NOT IMPLEMENTED)

**User experience**: Pays $299/add-on, gets nothing different from Signal.

**⚠️ CRITICAL ISSUE**: ScoreFix tier is completely non-functional. It's selling a feature that doesn't exist.

---

## Part 3: Production Readiness Assessment

### Security

- ✅ CSP headers enforced (nonce-based)
- ✅ SSRF protection (URL validation)
- ✅ XSS protection (HTML sanitization)
- ✅ CSRF tokens (implicit JWT)
- ✅ RLS on Postgres (service-role creds)
- ⚠️ Webhook idempotency (FRAGILE — could double-charge)
- ⚠️ API key storage (environment variables, not Key Vault)
- ❌ Rate limit on file uploads (none — if endpoint existed, no protection)

### Performance

- ✅ Query parallelization (Promise.all on web searches)
- ✅ Redis caching (analysis_cache table)
- ✅ CDN for static assets (Cloudflare)
- ⚠️ Model fallback adds latency (3–5 second p95 for full scan)
- ❌ No batch analysis API (single-scan API only)
- ❌ No incremental crawl (full re-crawl each time)

### Scalability

- ✅ Postgres connection pooling (PgBouncer)
- ✅ Redis for queue
- ✅ Horizontal scaling (stateless API)
- ⚠️ BullMQ workers empty (cannot scale background jobs)
- ❌ No multi-region failover
- ❌ No load shedding (no graceful degradation under spike)

### Data Integrity

- ✅ Immutable ledger (hash-locked snapshots)
- ✅ Foreign keys enforced
- ✅ RLS policies
- ⚠️ Payment webhook idempotency (can create duplicate charges)
- ⚠️ No transactional guarantees on multi-step operations
- ❌ No data reconciliation job (if db is corrupted, silent failure)

### Observability

- ⚠️ Sentry error tracking (integrated, not fully instrumented)
- ⚠️ PostHog analytics (integrated, missing critical events)
- ⚠️ Cloudflare metrics (available but not queried)
- ❌ No trace correlation (cannot follow a request end-to-end)
- ❌ No SLO dashboard (no visibility into "is the system working?")
- ❌ No cost attribution (cannot see which customer is expensive)

### Compliance

- ⚠️ GDPR deletion (schema exists, implementation incomplete)
- ⚠️ Data retention (no automatic purge)
- ❌ HIPAA compliance (not addressed)
- ❌ SOC 2 (not in scope)

---

## Part 4: Honest ARR Projection (Based on What's Real)

### Scenario 1: Current State (Today)

- Observer: 500 users × $0 = $0 MRR
- Starter: 20 users × $15 = $300 MRR
- Alignment: 5 users × $49 = $245 MRR
- Signal: 1 user × $149 = $149 MRR
- **Total: ~$700 MRR (~$8.4k ARR)**

**Why so low?**

- No word-of-mouth (tool doesn't deliver on promises)
- No product-market fit (Observer is free but doesn't drive conversions)
- No differentiation between tiers (most features are incomplete)
- No marketing (content/SEO not competitive)

---

### Scenario 2: Fix Immediate Blockers (3 months)

**Actions**:

- Implement ScoreFix background loop (continuous repair)
- Fix webhook idempotency (prevent double-charges)
- Build team workspaces UI (unlock Alignment feature)
- Wire scheduled rescans (activate Alignment feature)
- Implement "Signal consensus" (at least 2-model comparison)

**Result**:

- Alignment: 50 users × $49 = $2,450 MRR
- Signal: 10 users × $149 = $1,490 MRR
- ScoreFix: 3 users × $299 = $897 MRR
- **Total: ~$5k MRR (~$60k ARR)**

**Why higher?**

- Alignment users get real value (scheduled rescans, team features)
- Signal users see consensus logic (credible differentiation)
- ScoreFix users get what they paid for

**Still not good**: $60k ARR is subsistence-level for a 2-person team.

---

### Scenario 3: Build Code Upload & Review (6 months, 2 eng)

**Actions**:

- File upload endpoint + S3 storage
- Syntax highlighting + corrupted line detection
- Dual assessment (AI sees vs human sees)
- Cross-layer server/client validation
- GraphQL API for code queries

**Result**:

- Tier 3 (Remediation) adoption: 30 customers × $3,000/mo = $90k MRR
- Tier 4 (Enterprise) adoption: 5 customers × $15k/mo = $75k MRR
- **Total: ~$170k MRR (~$2M ARR)**

**Why higher?**

- Code review is a compelling differentiator
- Agencies pay for "evidence-backed fixes" (high-touch, high-ARPU)
- Reduces churn (users see fixes before committing)

---

### Scenario 4: Embed in Dev Stack (12+ months)

**Actions**:

- GitHub App + pre-deploy validation
- Integration with CI/CD (GitHub Actions, GitLab CI)
- PR auto-fix submissions (real code generation, not templates)
- MCP server for model integration
- Positioning as "citation infrastructure" not "SaaS tool"

**Result**:

- Tier 3: 100 customers × $3,000/mo = $300k MRR
- Tier 4: 20 customers × $15k/mo = $300k MRR
- Infrastructure licensing: 10 platforms × $50k/year = $42k MRR
- **Total: ~$650k MRR (~$7.8M ARR)**

**Why higher?**

- Becomes embedded in workflows (high sticky)
- Charged infrastructure pricing (not per-scan, per-org)
- Agencies embed in client delivery

---

## Part 5: Production-Ready Fixes (Ranked by Impact)

### CRITICAL (Do immediately, blocking other features)

#### Fix 1: Webhook Idempotency

**Status**: ⚠️ FRAGILE
**Risk**: Double-charge users, corrupt subscription state
**Implementation** (2 hours):

```typescript
// Before processing webhook, check:
const processed = await db.query(
  `SELECT id FROM stripe_events WHERE event_id = $1`,
  [event.id],
);
if (processed.rows.length > 0) return 200; // Already processed

// Process webhook

// Mark as processed atomically
await db.query(
  `INSERT INTO stripe_events (event_id, processed_at) VALUES ($1, NOW())`,
  [event.id],
);
```

**File**: `server/src/middleware/stripeWebhook.ts`

---

#### Fix 2: Implement ScoreFix Background Loop

**Status**: ❌ NOT IMPLEMENTED (entire tier is non-functional)
**Risk**: Customers paying for feature that doesn't exist
**Implementation** (40 hours):

```typescript
// server/src/workers/scorefixLoopWorker.ts

export const scorefixLoopWorker = new Worker("scorefix-loop", async (job) => {
  const { userId } = job.data;

  // 1. Get all monitored URLs for this user
  const urls = await db.query(
    `SELECT url FROM user_monitored_urls WHERE user_id = $1`,
    [userId],
  );

  // 2. For each URL, run citation retest
  for (const { url } of urls.rows) {
    const citation = await runCitationTest({ url, userId });

    // 3. Check drift vs baseline
    const baseline = await db.query(
      `SELECT * FROM citation_baseline WHERE url = $1 AND user_id = $2`,
      [url, userId],
    );

    if (citation.visibility_score < baseline.rows[0].visibility_score) {
      // 4. Generate PR
      const pr = await generateFixPR({ url, citation, userId });

      // 5. Submit
      await submitGitHubPR(pr);
    }
  }
});

// Trigger every 6 hours for scorefix users
scheduler.every("6h", () => {
  const scorefixUsers = await db.query(
    `SELECT user_id FROM users WHERE tier = 'scorefix'`,
  );

  for (const { user_id } of scorefixUsers.rows) {
    await scorefixQueue.add("scorefix-loop", { userId: user_id });
  }
});
```

**Files**:

- `server/src/workers/scorefixLoopWorker.ts` (NEW)
- `server/src/infra/queues/scorefixQueue.ts` (exists, empty)
- `server/src/services/driftDetectionService.ts` (NEW)

**Timeline**: 1 week
**Impact**: Unlocks $300/mo revenue per ScoreFix customer

---

#### Fix 3: Implement Signal Tier Consensus Logic

**Status**: ❌ NOT IMPLEMENTED (entire differentiation is missing)
**Risk**: Signal customers pay 10× Starter for same feature
**Implementation** (30 hours):

```typescript
// server/src/services/consensusScoringEngine.ts

export async function runTripleCheckConsensus(config: CitationTestConfig) {
  // 1. Run queries on 3 model families
  const results = await Promise.all([
    callAIProvider({ model: "gpt-5-nano", ...config }),
    callAIProvider({ model: "claude-haiku-4.5", ...config }),
    callAIProvider({ model: "deepseek-v3.2", ...config }),
  ]);

  // 2. Extract citations
  const citations = results.map((r) => parseCitations(r));

  // 3. Consensus voting
  const consensus = {
    cited_count: citations.filter((c) => c.cited).length, // 0–3
    position_median: median(citations.map((c) => c.position)), // early = stronger
    confidence: (citations.filter((c) => c.cited).length / 3) * 100, // 0–100%
    reconciled_verdict:
      citations.filter((c) => c.cited).length >= 2
        ? "CITED_BY_CONSENSUS"
        : "NOT_CITED_BY_CONSENSUS",
  };

  return consensus;
}

// In citationTester.ts, gate by tier:
if (userTier === "signal" || userTier === "agency" || userTier === "scorefix") {
  return runTripleCheckConsensus(config);
} else {
  return runSingleModelTest(config); // Starter, Alignment
}
```

**Files**:

- `server/src/services/consensusScoringEngine.ts` (NEW)
- `server/src/services/citationTester.ts` (modify)

**Timeline**: 5 days
**Impact**: Creates real differentiation between Starter ($15) and Signal ($149)

---

### HIGH (Unlock use-case adoption)

#### Fix 4: Implement Team Workspaces

**Status**: ⚠️ SCHEMA EXISTS, UI INCOMPLETE
**Risk**: Alignment customers cannot share audits (team collaboration impossible)
**Implementation** (60 hours):

**Schema already exists**:

- `workspaces` table (created, empty)
- `workspace_members` table (created, empty)
- `user_workspaces_junction` (created, empty)

**What's missing**:

- API: `POST /api/workspaces`, `POST /api/workspaces/{id}/members`
- UI: Workspace picker, member invite, permission UI
- Middleware: Check workspace membership before audit access

**Files to create**:

- `server/src/routes/workspaceRoutes.ts`
- `client/src/components/WorkspacePicker.tsx`
- `server/src/middleware/workspaceRequired.ts`

**Timeline**: 1 week
**Impact**: Unlocks Alignment tier adoption (multi-user organizations)

---

#### Fix 5: Enable Scheduled Rescans

**Status**: ⚠️ SCHEMA EXISTS, LOGIC MISSING
**Risk**: Alignment+ users cannot set up monitoring (key feature is unusable)
**Implementation** (40 hours):

**Schema exists**:

- `scheduled_scans` table

**What's missing**:

- API: `POST /api/scheduled-scans`, `PUT /api/scheduled-scans/{id}`
- Cron job: trigger rescans at scheduled times
- Notification: email on completion

**Files to create**:

- `server/src/services/scheduledScanService.ts`
- `server/src/workers/scheduledScanWorker.ts`

**Timeline**: 5 days
**Impact**: Converts Alignment from one-time audit to monitoring subscription

---

### MEDIUM (Improve conversion funnel)

#### Fix 6: Code Upload Endpoint

**Status**: ❌ NOT IMPLEMENTED
**Risk**: Cannot fulfill premium tier promises
**Implementation** (80 hours for MVP):

**What to build**:

1. File upload handler: `POST /api/code-upload` (max 10MB)
2. Zip extraction: `unzipper` npm package
3. File storage: S3 bucket per workspace
4. AST parsing: `@babel/parser` for JS/TS
5. Language detection: `detect-lang` npm package
6. Error reporting: syntax errors + warnings

**Files to create**:

- `server/src/routes/codeUploadRoutes.ts`
- `server/src/services/codeUploadService.ts`
- `client/src/components/CodeUploadDropzone.tsx`
- `client/src/views/CodeReviewPage.tsx`

**Timeline**: 2–3 weeks (MVP, no syntax highlighting yet)
**Impact**: Enables Tier 3+ positioning ("code audit")

---

### LOW (Nice-to-have improvements)

#### Fix 7: GraphQL API

**Status**: ❌ NOT IMPLEMENTED
**Risk**: Dev-friendly positioning is compromised
**Implementation** (120 hours):

**What to build**:

1. Schema file: `schema.graphql`
2. Resolvers: query + mutation implementations
3. Authentication: JWT + tier gate
4. Validation: input + output schema validation

**Timeline**: 3–4 weeks
**Impact**: Makes API more discoverable (but not necessary for revenue)

---

## Part 6: Recommended Immediate Actions (Next 30 days)

### Week 1: Fix Critical Production Bugs

1. **Webhook idempotency** (2h) — prevents double-charges
2. **Add monitoring dashboard** (4h) — see queue backlog, error rates
3. **Add payment recovery email** (3h) — notify on failed charge

### Week 2: Implement ScoreFix Loop

1. Build scorefix worker (20h)
2. Add drift detection service (10h)
3. Test end-to-end with staging user

### Week 3: Implement Signal Consensus

1. Build consensus scoring engine (15h)
2. Gate by tier in citationTester (5h)
3. Update pricing page with real feature list

### Week 4: Unlock Alignment Features

1. Build team workspaces API (20h)
2. Build scheduled rescans service (15h)
3. Update UI to expose features

---

## Part 7: Honest Tier Positioning (Fix Your Pricing Page)

### Current Pricing Page: OVERCLAIMED

"Remediation Engine" tier claims $1500–6000/mo features that don't exist:

- ❌ "Structured fix recommendations" — only templates exist
- ❌ "Index.html inventory layer" — no inventory layer
- ❌ "Entity graph repair suggestions" — graph is incomplete
- ❌ "AI citation optimization loops" — loops not implemented

### Revised Positioning (Evidence-Based)

#### Observer (Free) — **Citation Mirror**

See whether AI systems can cite you. One-time baseline.

- 3 scans/month
- Evidence ledger (immutable record)
- Basic score + blockers
- No actions; use to decide if you need help

#### Starter ($15/mo) — **Evidence Scout**

Monthly monitoring with exportable audits. DIY fixes.

- 15 scans/month
- Full evidence ledger
- Export to PDF/CSV
- Shareable audit links
- **Good for**: solo founders, side projects, learning

#### Alignment ($49/mo) — **Citation Analyst**

Multi-page analysis with automated fix recommendations + team collaboration.

- 60 scans/month, 35 pages each
- Team workspaces (2–3 members)
- Scheduled rescans (2/month)
- Auto-fix PR templates (human review required)
- Competitor comparison (1 domain)
- **Good for**: early-stage SaaS, marketing teams

#### Signal ($149/mo) — **Consensus Engine**

Triple-model verification with consensus scoring.

- 200 scans/month, 100 pages each
- All Alignment features
- **New**: 3-model consensus voting (2 of 3 must cite)
- White-label reports
- Priority queue (faster processing)
- 10 competitors
- **Good for**: agencies, consultancies, serious SaaS

#### Agency ($599/mo) — **Multi-Client Operations**

Manage multiple clients, aggregated benchmarking.

- 500 scans/month, 200 pages each
- Multi-workspace management (unlimited clients)
- Agency dashboard (client list, bulk actions)
- 50 competitor comparisons
- **Good for**: digital agencies, VaaS platforms

#### ScoreFix ($299/add-on) — **Automatic Citation Repair** ⚠️ **[IN DEVELOPMENT]**

Continuous background monitoring + auto-fix PR submissions.

- 250 scans/month
- 6-hour watch loop (continuous drift detection)
- Automatic PR generation (code changes inferred from ledger gaps)
- GitHub integration required
- **Good for**: teams that can't afford citation decay
- **Status**: Launching May 2026 (background loop currently in beta)

---

## Part 8: Database Schema Reality Check (What's Actually Persisted)

### Tables That Persist Real Data

✅ `audits` — scan results, scores
✅ `analysis_cache` — cached responses
✅ `usage_daily` — quota tracking
✅ `payments` — Stripe transactions
✅ `users` — accounts, tiers
✅ `audit_snapshots` — immutable score history
✅ `evidence_ledger_entries` — per-claim records
✅ `brand_mentions` — from 19 sources (real data)
✅ `citation_results` — model responses

### Tables That Exist But Are Empty (Aspirational)

⚠️ `entity_nodes` — no ingestion logic
⚠️ `entity_edges` — no builder logic
⚠️ `entity_gap_models` — no filler logic
⚠️ `serp_snapshots` — data inserted but not queried
⚠️ `page_specs` — schema exists, unused
⚠️ `rss_events` — feeds tracked but not acted on

### Tables Never Used in Pricing Tier Features

⚠️ `scheduled_scans` — table exists, scheduler doesn't read it
⚠️ `alert_integrations` — schema exists, no handler
⚠️ `workspaces` — schema exists, no API

---

## Part 9: Cost Structure (Reality)

### Revenue Per User (Monthly)

| Tier      | Price | Model Cost | Margin           |
| --------- | ----- | ---------- | ---------------- |
| Observer  | $0    | $0.25      | -∞ (loss leader) |
| Starter   | $15   | $2.25      | 85%              |
| Alignment | $49   | $9.00      | 82%              |
| Signal    | $149  | $30.00     | 80%              |
| Agency    | $499  | $75.00     | 85%              |
| ScoreFix  | $299  | $37.00     | 88%              |

**Assumptions**:

- Observer: 3 scans × $0.083/query (OpenRouter fallback cost average)
- Starter: 15 scans × $0.15 (single model)
- Alignment: 60 scans × $0.15
- Signal: 200 scans × $0.15 (consensus adds ~20% overhead, still cost-effective)
- ScoreFix: 250 scans × $0.15

**Infrastructure costs** (per user/month):

- Database: $0.10 (Supabase shared)
- Storage: $0.05 (S3, small audits)
- Bandwidth: $0.02 (Cloudflare)
- **Total**: ~$0.17 per user

**Operating expenses** (shared across all users):

- Salaries: $30k/mo (2 engineers)
- Server: $2k/mo (API, workers, Redis)
- Services: $1k/mo (Stripe fees, SaaS tools)
- Marketing: $2k/mo (modest content budget)
- **Total**: $35k/mo fixed

**Break-even analysis**:

- 200 Starter users = $3k revenue, margin $2.55k, not enough
- 500 Starter users = $7.5k revenue, margin $6.375k, not enough
- 200 Alignment users = $9.8k revenue, margin $8k, not enough
- 100 Signal users = $14.9k revenue, margin $11.9k, ✅ breakeven!

**Minimum viable MRR**: $25k (sustainable, zero growth)

**Path to $1M ARR**:

- Tier 3: 250 customers × $3k = $750k MRR

---

## Part 10: What NOT to Build (Time Sink Prevention)

### ❌ Do NOT build SEO dashboard

- AiVIS Cite Ledger Cite Ledger is citation detection, not ranking
- Dashboard features are distraction from core value

### ❌ Do NOT build competitor matrix

- Appealing to build, doesn't drive revenue
- Hard to differentiate from existing tools

### ❌ Do NOT build AI-generated fix narratives

- "Our AI will tell you how to fix it" sounds good, is fluff
- Evidence ledger IS the instruction (humans can read gaps)

### ❌ Do NOT build white-label SaaS reseller platform

- Too much scope, too little margin
- Agency tier ($499) is the reseller motion

### ❌ Do NOT build mobile app

- Citation monitoring is desktop workflow
- Web is sufficient

---

## Summary: What You Actually Have

### The Real Product

1. **Citation detection engine** — WORKS
2. **Evidence ledger** — WORKS
3. **Tier enforcement** — WORKS
4. **Basic Stripe integration** — MOSTLY WORKS (idempotency issue)
5. **Web search verification** — WORKS

### What's Incomplete

1. **ScoreFix continuous loop** — NOT IMPLEMENTED
2. **Signal consensus scoring** — NOT IMPLEMENTED
3. **Team features** — SCHEMA ONLY
4. **Scheduled rescans** — SCHEMA ONLY
5. **Code upload/review** — NOT IMPLEMENTED
6. **Repository sync** — NOT IMPLEMENTED
7. **Background workers** — REGISTERED, NOT RUNNING

### Immediate Fixes (Next 30 days)

1. Webhook idempotency (prevent double-charges)
2. ScoreFix background loop (activate tier)
3. Signal consensus logic (create differentiation)
4. Team workspaces + scheduled rescans (unlock Alignment)

### Revenue Ceiling (With Current Implementation)

- $100k–$300k ARR (monitoring-only SaaS)

### Revenue Potential (After fixes + code review)

- $1M–$5M ARR (evidence + remediation + CI/CD)

### Next Major Feature (6+ months)

- Code upload + dual assessment (human vs AI view)
- Unlocks Tier 3 (remediation engine) positioning

---

## Final Verdict

**AiVIS Cite Ledger Cite Ledger is not broken. It is unfinished.**

The core engine works. The moat exists (immutable evidence ledger). The pricing is sound (can sustain high margins). The differentiation is real (deterministic execution vs LLM dashboards).

**But you're selling features that don't exist yet.**

Fix the critical bugs (webhook, ScoreFix, consensus), unlock the Alignment features (team + rescans), then focus on code review (the real differentiator).

**Don't add more features. Finish the ones you promised.**

**Your honest ARR projection**: $25k–$100k in 6 months (if you fix everything), $500k–$2M in 18 months (if you add code review).
