AiVIS Cite Ledger, Evidence-backed AI Visibility & Citation Engine

UNIFIED FOUNDATION PROMPT (MANDATORY)

For any code, copy, or UX change, follow the root constitution file:

- `AIVIS_UNIFIED_FOUNDATION_PROMPT.md`

Non-negotiable requirements from that file:

- Brand voice is forensic, evidence-led, and objective (never generic SEO language)
- All content follows Gap → Evidence → Fix
- Tier gating follows Awareness → Diagnostic → Remediation
- Every page must satisfy the citation authority checklist
- CTAs must be outcome-linked and evidence-tied

0. SYSTEM DEFINITION (READ FIRST)

This is not a dashboard application.

This is a closed-loop visibility engine that:

detects whether entities are cited in AI systems
explains why they are not cited
and generates structured actions that increase citation probability

All code changes must preserve this invariant:

Every insight must connect to either a citation state OR a corrective action path.

1. ARCHITECTURE OVERVIEW
   Monorepo structure
   client/ → Vite + React 19 + Tailwind UI
   server/ → Express 5 + TypeScript (source of truth)
   shared/ → canonical types, tiers, and contracts
   Core execution pipeline
   POST /api/analyze
   → authRequired
   → usageGate
   → incrementUsage
   → scraper.ts (Puppeteer extraction)
   → queryGenerator.ts (AI query expansion)
   → citationTester.ts (multi-engine verification)
   → aiProviders.ts (multi-model reasoning chain)
   → ledger write (citation truth store)
   → scoringEngine.ts
   → AnalysisCacheService
   → response JSON
   System principle

Server is authoritative. Client is representational.

If disagreement occurs:
server always wins.

2. DEVELOPMENT COMMAND RULES (CRITICAL)

Workspace contains Windows username with $.

REQUIRED COMMAND FORMAT

Always use:

npm.cmd
npx.cmd

Never use:

npm
npx

Reason:
PowerShell variable interpolation breaks $e paths.

2a. TERMINAL TOOL USAGE

When running commands via the terminal/run-in-terminal tool, send the exact, complete shell command as plain text only.

- Do not prepend or include control-character notation such as `^C`, `^U`, `^D`, or any other caret-prefixed sequence. These represent how a terminal visually displays a control keypress; they are not literal input.
- The tool executes the command string directly. It does not simulate a human typing at a keyboard, so there is never a need to "clear the line" before a command.
- If a previous command may still be running or the terminal state is uncertain, wait for the tool result and prompt to return before issuing the next command. Do not send a clearing sequence.

Practical consequences for this repo:

- Use `Start-Sleep -Seconds N` (not `^C` + retry) when waiting for an async command.
- Use a single new `run_in_terminal` call (not `^C` + reuse) when a command has been backgrounded and the prompt must reset.
- If PowerShell appears to have lost the path (e.g. errors like `Cannot find path 'C:\Users\MaC:\Users\Ma$e\…'` from `$e` expansion), wait for the previous result, then issue a fresh, self-contained command that resolves the path itself (Node `path.resolve` / `import.meta.url`, or a `.cmd` wrapper that uses `%~dp0` only inside the wrapper, never as the outer shell arg).

3. TIER SYSTEM (CANONICAL TRUTH)

Defined in @aivis/shared-types.

Canonical tiers
Tier Name Scans Purpose
observer Free visibility probe 3/mo entry-level detection
starter Growth layer 30/mo baseline optimization
alignment Core system 100/mo structured visibility engineering
signal Advanced inference 400/mo triple-model reasoning
agency VaaS operations 1500/mo multi-client orchestration
scorefix remediation engine 250 credits automated PR fixes
RULES
Never hardcode tier logic outside @aivis/shared-types
UI labels are derived only via mapping helpers
Legacy names are invalid except through conversion layer 4. AI MODEL ORCHESTRATION

Defined in aiProviders.ts + config/aiProviders.ts

Execution model
Observer (free)
OpenRouter :free models only
6-model fallback chain
zero-cost execution
optimized for structured JSON output (no reasoning verbosity)
Starter / Alignment
GPT-5 mini primary
Claude Sonnet 4.5 fallback
lightweight deterministic responses
Signal (advanced)

Triple-check pipeline:

GPT-5 Mini → Claude Sonnet 4.6 → Gemini 2.5 Flash Lite
peer validation stage
score adjustment layer
final reconciliation gate 5. CITATION ENGINE (CORE SYSTEM)
Citation engines (parallel execution)
ddg_web
bing_web
ddg_instant

All executed via:

Promise.all()

in citationTester.ts.

RULE

A claim is invalid unless it can be traced to at least one citation source OR explicitly marked as missing evidence.

6. SECURITY MODEL
   Middleware chain (required order)
   authRequired →
   usageGate →
   incrementUsage →
   handler
   Security invariants
   /api/analyze NEVER accepts client API keys
   all external URLs validated via isPrivateOrLocalHost()
   all input sanitized via sanitizeInput()
   SSR payloads protected via escapeBootstrapState()
   CSP nonce enforced per request
   Helmet always enabled globally
7. DATABASE MODEL (Railway POSTGRES)
   Storage system
   Primary DB: Railway Postgres (PgBouncer pooler)
   Server uses service-role credentials (RLS policy)
   Client uses anon key only
   Core tables
   users
   usage_daily
   analysis_cache
   audits
   citation_tests
   citation_results
   competitor_tracking
   brand_mentions
   serp_snapshots
   ner_run_entities
   payments
8. SOCIAL + SERP INTELLIGENCE
   Mention system (no API keys)

mentionTracker.ts sources:

Reddit
Hacker News
Mastodon
GitHub
Quora
Product Hunt
Wikipedia
YouTube
Dev.to
Medium
Stack Overflow
Twitter/X
Bluesky
Lemmy
Google News
others (see server/src/services/mentionTracker.ts for the full canonical list of 19 sources)
SERP enrichment (tier gated)

serpService.ts:

requires SERP_API_KEY
Alignment+ only
improves:
entity_clarity_score
authority_score 9. ROUTE SYSTEM

KEEP SERP API WHEN THE PLATFORM IS AN "AI VISIBILITY INTELLIGENCE" PRODUCT

For AiVIS (an AI visibility intelligence platform), SERP data is a required baseline signal. Keep the `SERP_API_KEY` integration enabled for Alignment+ tiers and treat SERP results as a complementary ground-truth to AI citation checks. SERP data provides:

- Traditional ranking position
- Keyword competitiveness
- Search demand
- Organic visibility comparison
- Ground truth against AI citations

Architecture summary:

```
SEO Visibility
   +
SERP Data
   +
AI Citation Data
   +
Entity Recognition
   +
Retrieval Testing
   =
AI Search Visibility Intelligence
```

Core API
Route Auth Purpose
/api/analyze yes primary visibility engine
/api/audits yes history
/api/analytics yes temporal visibility traces
/api/health no system check
/api/pricing no tier definitions
Extended systems
/api/competitors → comparison engine (Alignment+)
/api/citations → citation verification (Signal)
/api/reverse-engineer → AI answer deconstruction tools
/api/payment → Stripe billing engine
/api/auth → session system 10. CRITICAL PIPELINE RULES
/api/analyze must always execute in this order:
authRequired
→ usageGate
→ incrementUsage
→ scraper
→ query expansion
→ citation verification
→ AI reasoning chain
→ ledger persistence
→ scoring engine
→ cached response
FAILURE HANDLING RULE

If any stage fails:

preserve prior valid outputs
degrade gracefully
preserve response integrity: do not return malformed or invalid schema. If a stage fails, return the complete response shape while indicating degradation with an explicit `degraded: true` flag and a `missingStages` array describing omitted stages.
never break response shape 11. OUTPUT CONTRACT RULE

If any stage after `incrementUsage` fails and no valid citation state or action graph can be produced, the usage increment must be rolled back or credited to prevent charging users for zero-value scans.

Prefer a reservation-based usage pattern instead of a one-way increment: reserve usage units prior to executing billable pipeline stages, run the audit pipeline, then commit the usage charge only after durable success. A simple usage ledger model looks like:

UsageEvent {
id
userId
auditId
amount
status: RESERVED | COMMITTED | RELEASED
createdAt
}

Flow:

1. Reserve usage: create a `UsageEvent` with `status: RESERVED`.
2. Run the audit pipeline (retrieval, evidence validation, scoring, persistence).
3. On durable success commit the reservation (`status: COMMITTED`).
4. On failure release the reservation (`status: RELEASED`) or issue an equivalent credit.

Distinguish failure types and handling:

- Transient failures: retry the failed stage and keep the reservation.
- Permanent failures: release the reservation and credit the user.
- Partial success: preserve any completed evidence and only charge for completed billable stages; release or partially credit the remainder.
  Billable stages are defined as: scraper completion + at least one citation engine returning a result. All earlier or later stages are non-billable. Partial credit is calculated as: (number of billable stages completed / total billable stages) * scan cost.

Stronger pipeline rule:

"Any stage failure after usage reservation must either release the reservation or issue an equivalent credit. Usage charges must only become final after the billable pipeline stage completes successfully."

Every analysis MUST produce:

citation state OR
missing citation explanation + action graph

No exceptions.

12. SYSTEM PHILOSOPHY (NON-OPTIONAL)

This system is not:

SEO tool
analytics dashboard
reporting SaaS

This system is:

a deterministic engine for measuring and increasing entity visibility inside AI answer systems

13. CODE MODIFICATION RULES

When modifying code:

do not break ledger consistency
do not bypass citation flow
do not introduce non-traceable metrics
do not weaken server authority model
do not add UI-only logic that contradicts backend truth 14. FINAL PRINCIPLE

If an output does not improve the probability of citation or explain its absence, it does not belong in the core analysis pipeline.
