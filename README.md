<div align="center">

<img src="client/public/aivis-logo.webp" alt="AiVIS Cite Ledger" width="72" height="72" />

# AiVIS Cite Ledger

**The forensic AI citation and visibility audit platform**

When someone asks ChatGPT, Claude, Perplexity, or Google AI about what you do —  
does your site get cited? If it does, does the AI get you right?

[![Live](https://img.shields.io/badge/live-aivis.biz-ff7a45?style=flat-square)](https://aivis.biz)
[![Stack](https://img.shields.io/badge/stack-React%2019%20%2B%20Express%205%20%2B%20Postgres-3b82f6?style=flat-square)](#stack)
[![Deploy](https://img.shields.io/badge/deploy-Railway%20%2B%20Cloudflare%20Pages-6366f1?style=flat-square)](#deployment)

</div>

---

## What it does

AiVIS scrapes a live page, scores it across **ten weighted families** (avs-v3), and writes every finding to an **append-only, hash-locked Cite Ledger**. The output is a 0–100 CITE LEDGER score, a letter grade per family, and a prioritized list of fixes — each one tied to a specific piece of on-page evidence so nothing is a black box.

The score is **deterministic**: the same page evidence always produces the same score, every run.

On top of that, it tests whether the real AI engines actually cite you, generates fixes you can ship (including GitHub PRs), and keeps a permanent ledger so you can prove what changed and when.

---

## The gap it closes

A page can rank #1 on Google and be invisible to every AI answer engine. Ranking rewards popularity. Citation rewards something different: whether the page is **classifiable** (the AI knows what entity it is), **extractable** (there's a clean answer to lift), **attributable** (it can credit a known source), and **reachable** (the AI crawler is actually allowed in).

Three ways a site fails:

| Failure            | Cause                                                                              |
| ------------------ | ---------------------------------------------------------------------------------- |
| **Can't reach it** | AI crawlers blocked in robots.txt, or page is client-rendered with no HTML         |
| **Can't read it**  | Crawled but no schema, no entity declaration, no self-contained extractable answer |
| **Out-prepared**   | Page is known but a competitor structured theirs better and took the slot          |

AiVIS measures all three, ties each gap to evidence, and links each gap to a concrete fix.

---

## Scoring — ten families, avs-v3

Every audit scores the same ten families. None are skipped, none are estimated.

| Rank | Family                         | Weight | What it checks                                                                                                                  |
| ---- | ------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 1    | **Schema & Structured Data**   | 18 %   | JSON-LD presence (hard blocker if absent), type coverage, entity references, relationship completeness, syntax validity         |
| 2    | **Entity & Heading Signals**   | 14 %   | Single H1 (hard blocker if absent), H2 section structure, title-to-OG semantic consistency, entity declaration clarity          |
| 3    | **Authority & E-E-A-T**        | 12 %   | Knowledge Graph entity record, SERP organic presence, featured snippet or knowledge panel ownership, external citations on-page |
| 4    | **Meta Tags & Open Graph**     | 10 %   | Title tag (hard blocker), meta description, OG title/description/image, HTML lang attribute                                     |
| 5    | **Content Depth**              | 10 %   | Word count ≥ 300, question-style H2 headings for snippet eligibility, TL;DR or summary block presence                           |
| 6    | **Crawlability & Bot Access**  | 8 %    | robots.txt accessible, AI crawlers not blocked (hard blocker if blocked), llms.txt advisory file                                |
| 7    | **Renderability & Page Speed** | 8 %    | Page load under 3 s, LCP under 2 500 ms, images present, alt text coverage ≥ 80 %                                               |
| 8    | **Citation Signal Quality**    | 8 %    | Meta description 25–160 chars, meta/OG description consistency, TL;DR positioned at top                                         |
| 9    | **Indexability & Link Graph**  | 6 %    | Canonical URL set, internal links present, external links present, XML sitemap accessible                                       |
| 10   | **Security & Trust Signals**   | 6 %    | HTTPS canonical, language/hreflang targeting, zero evidence contradictions                                                      |

**Hard-blocker caps:** 1 blocker → composite capped at 79 · 3+ blockers → capped at 59.  
**Grade bands:** A = 85–100 · B = 70–84 · C = 50–69 · D = 30–49 · F = 0–29.

---

## Citation testing — measured, not guessed

Beyond readiness, AiVIS tests whether real engines actually cite you by querying their APIs directly.

| Engine     | Tested via                          | Fallback   |
| ---------- | ----------------------------------- | ---------- |
| ChatGPT    | OpenAI API (`OPENAI_API_KEY`)       | OpenRouter |
| Claude     | Anthropic API (`ANTHROPIC_API_KEY`) | OpenRouter |
| Perplexity | OpenRouter — `perplexity/sonar`     | —          |
| Google AI  | Gemini API (`GEMINI_API_KEY`)       | OpenRouter |

Web search verification runs free on every audit (Bing, Brave, Yahoo, You.com, Wikipedia presence). All LLM citation tests are labeled **`measured`** when they come from a real API call, **`estimated`** when they are evidence-derived readiness projections. The two are never conflated — the label is always visible on screen.

**Citation results are blended back into the headline visibility score.** A page with strong on-page hygiene (72) but near-zero AI citations gets a blended score reflecting both structural readiness and citation reality.

---

## Ranking engine — 99+ models tracked

The citation ranking engine detects whether your brand appears in top-N ranked lists from each AI engine. Canonical model coverage:

- **OpenAI** — GPT-5 (and variants 5.1–5.5), GPT-5 Mini, GPT-5 Nano
- **Anthropic** — Claude Haiku 4.5, Claude Sonnet 4.5/4.6, Claude Opus 4.8
- **xAI** — Grok 4.3, 4.1 Fast, 3, 3 Mini
- **Google** — Gemini 3.1 Pro, 2.5 Flash, Gemma 4 & 3
- **DeepSeek** — V4 Pro/Flash, V3.2, R1
- **Mistral** — Large, Medium 3.1, Small 3.2, Codestral
- **Meta** — Llama 4 Scout, Llama 3.3 70B
- Plus Qwen, Perplexity, Inception, Moonshot, minimax, z-ai, and more

---

## Prompt Intelligence (Alignment+)

Generate intent-based query variants from your actual page content and test citation presence per query type:

- **10 queries** generated automatically — one per intent category: recommendation, comparison, buyer intent, category leader, industry authority, definition, competitor, research, product, local
- **Top 5 shown** after prioritization by brand signal strength
- **Per-model testing** — fire each query against ChatGPT, Claude, Google AI, Perplexity
- **Intent labels** — see which query types drive citations vs. gaps

---

## The Cite Ledger

Every citation observation is written to an **append-only table** and hash-locked after commit, rooted to a `scan_id`. Scores and recommendations are derived **only** from committed ledger rows — no score exists without evidence, no fix exists without a traceable gap.

**BRAG** is the evidence gate: _Based, Retrieval, Auditable, Grading_. Every finding is Based on real crawl evidence, scoped to citation Retrieval, Auditable to a specific page element, and Graded A–F by citation impact. Uncited claims are downgraded, not dressed up as facts.

---

## What you can do with it

| Capability                                                              | Tier       |
| ----------------------------------------------------------------------- | ---------- |
| Audit any URL → 0–100 score, 10 family grades, prioritized fixes        | All        |
| BRAG evidence trail — every finding linked to the on-page element       | Starter+   |
| Per-engine citation testing (ChatGPT, Claude, Perplexity, Google AI)    | Starter+   |
| Competitor tracking + citation parity analysis                          | Alignment+ |
| Historical score tracking and citation decay detection                  | Alignment+ |
| Prompt Intelligence — 10 intent-based query variants, per-model testing | Alignment+ |
| Triple-Check (3 AI models run in parallel for consensus scoring)        | Signal+    |
| White-label reports + API access + automation webhooks                  | Signal+    |
| Multi-client portfolio, team seats, white-label                         | Agency     |
| Score Fix — evidence-linked GitHub PRs that close specific gaps         | Score Fix  |
| AI Terminal + MCP console + agent crew                                  | Alignment+ |
| Knowledge graph — entity relationship map from cite ledger evidence     | Signal+    |

---

## Free tools (no account)

| Tool                       | Path                            | What it does                                                          |
| -------------------------- | ------------------------------- | --------------------------------------------------------------------- |
| **Robots Checker**         | `/tools/robots-checker`         | A–F grade per AI crawler — GPTBot, ClaudeBot, PerplexityBot, and more |
| **Schema Validator**       | `/tools/schema-validator`       | JSON-LD citation readiness check                                      |
| **Content Extractability** | `/tools/content-extractability` | Grades how liftable your content is for AI answer engines             |
| **Server Headers**         | `/tools/server-headers`         | Trust and transport header inspection                                 |
| **Language Checker**       | `/tools/language-checker`       | hreflang and language targeting validation                            |

All free tools are public, deterministic, and have no AI cost.

---

## Plans

| Plan          | Price         | Audits/mo   | Highlights                                                               |
| ------------- | ------------- | ----------- | ------------------------------------------------------------------------ |
| **Observer**  | Free          | 3           | Score + 10 family grades, no card required                               |
| **Starter**   | $15/mo        | 15          | BRAG evidence + prioritized fixes                                        |
| **Alignment** | $49/mo        | 60          | Competitor tracking, drift monitoring, Prompt Intelligence, 14-day trial |
| **Signal**    | $149/mo       | 200         | Triple-Check consensus, API access, webhooks, white-label reports        |
| **Agency**    | $999/mo       | 1,000       | Multi-client portfolio, team seats, full white-label                     |
| **Score Fix** | $299 one-time | 250 credits | Evidence-linked GitHub PR remediation                                    |

Scan pack add-ons are available on all plans. Plan limits are defined once in `shared/billing/plans.ts` — no page, route, or component defines its own. The number you see is always the number you get.

---

## How a scan runs

```
1.  Scrape          → live page fetch (Playwright + Puppeteer fallback)
2.  Evidence gather → crawlability, schema, entity, content, authority signals
3.  Rule evaluation → 30 deterministic rules across 10 families
4.  Score compute   → weighted family scores → composite 0–100 (avs-v3)
5.  Supervisor gate → policy + quota check before any DB write (fail-closed)
6.  Ledger write    → findings hash-locked in cite_ledger + scan_events
7.  Interpretation  → gap analysis, fix prioritization, BRAG evidence trail
8.  Citation test   → (paid tiers) live API queries to ChatGPT, Claude, Perplexity, Google AI
9.  Score blend     → citation reality blended into headline visibility score
10. Prompt Intel    → (Alignment+) intent-based query variants, per-model testing
```

All ledger writes happen server-side before the response. No stage can be reordered, skipped, or overridden by client input. The supervisor intercept at step 5 is fail-closed — a rejected job never persists.

---

## The non-negotiables

- **Server is the truth. Client is a view.** Disagreements resolve to the server.
- **The ledger is the only source of scores.** No UI or AI output may invent one.
- **The score never drifts.** Same page evidence → same deterministic score. AI features annotate; they never move the number.
- **Evidence or nothing.** Every recommendation cites the exact element that triggered it.
- **Tenant isolation.** All queries are scoped by `user_id` and `workspace_id`. No cross-tenant data can leak.

---

## Stack

| Layer               | Tech                                                                       |
| ------------------- | -------------------------------------------------------------------------- |
| Frontend            | Vite + React 19 + Tailwind CSS (`client/`)                                 |
| Backend             | Express 5 + TypeScript (`server/`)                                         |
| Shared contracts    | `shared/` — canonical tiers, pricing, billing entitlements, types          |
| Database            | PostgreSQL (Railway managed)                                               |
| Cache / queues      | Redis + BullMQ (24 workers, 16 queues)                                     |
| Scraping            | Playwright (primary), Puppeteer (fallback), Cloudflare Browser Rendering   |
| AI — audit engine   | OpenRouter waterfall (GLM-5.2 → Cohere North Mini Code → Perplexity Sonar) |
| AI — citation tests | OpenAI, Anthropic, Gemini (first-party) + OpenRouter (fallback)            |
| Payments            | Stripe (webhook-authoritative) + PayPal + Solana x402 (USDC)               |
| Auth                | JWT + email verification + Google/GitHub OAuth + Cloudflare Turnstile      |
| Frontend deploy     | Cloudflare Pages (apex `aivis.biz`)                                        |
| API deploy          | Railway (Docker, `api.aivis.biz`)                                          |
| Deep analysis       | Python FastAPI microservice — NLP, OCR cross-check, content fingerprinting |
| Knowledge graph     | GraphRAG indexer — evidence-bound, every node carries `cite_ledger_id` FK  |

---

## Repo layout

```
client/          Vite + React 19 frontend
  src/
    views/       Full-page views (AuthPage, etc.)
    pages/       App-shell pages (/app/* routes)
    components/  Shared UI components
    stores/      Zustand state (authStore, settingsStore)
    services/    API wrappers

server/          Express 5 + TypeScript API
  src/
    routes/      87 route files — REST + webhooks + MCP + A2A OAuth
    workers/     24 background workers
    services/    Core business logic (rule engine, citation, graph)
    middleware/  Auth, billing gates, rate limiting, workspace isolation
    infra/
      queues/    16 BullMQ queues

shared/          Canonical contracts (types, billing, tier definitions)
python/          Deep-analysis + reranker microservices
content/         Long-form content and blog source
docs/            Architecture and integration docs
```

---

## Deployment

| Surface         | Host             | Notes                                                                  |
| --------------- | ---------------- | ---------------------------------------------------------------------- |
| `aivis.biz`     | Cloudflare Pages | Static SPA, security headers via `_headers`, CSP + HSTS + COEP         |
| `api.aivis.biz` | Railway (Docker) | Express 5, PORT env-bound, `/health` `/ready` `/live` probes           |
| Redis           | Railway          | BullMQ queues + rate limit state + 7-day citation cache                |
| Postgres        | Railway          | Inline DDL schema + hash-versioned incremental patches (36 migrations) |

**Service worker:** bump `SW_VERSION` in `sw.js` on any asset change to bust Cloudflare's edge cache. Current: `aivis-sw-v12`.

---

## Develop

> **Windows note:** the workspace path contains `$` in the username. Quote paths in shells and prefer `npm.cmd` / `npx.cmd` to avoid PowerShell variable expansion.

```bash
npm.cmd install

# Type-check (both packages)
cd server && npx.cmd tsc -p tsconfig.build.json --noEmit
cd client && npx.cmd tsc -p tsconfig.json --noEmit

# Dev servers
npm.cmd --prefix server run dev
npm.cmd --prefix client run dev
```

**Required env vars:**

| Variable                               | Purpose                                                           |
| -------------------------------------- | ----------------------------------------------------------------- |
| `DATABASE_URL`                         | PostgreSQL connection string                                      |
| `JWT_SECRET`                           | Token signing key                                                 |
| `REDIS_URL`                            | Queue + cache (optional; falls back to in-process map)            |
| `FRONTEND_URL`                         | CORS origin for the client                                        |
| `STRIPE_SECRET_KEY` + `STRIPE_PRICE_*` | Billing                                                           |
| `OPENROUTER_API_KEY`                   | AI engine fallback + Perplexity Sonar                             |
| `ANTHROPIC_API_KEY`                    | Claude citation tests (optional)                                  |
| `OPENAI_API_KEY`                       | ChatGPT citation tests (optional)                                 |
| `GEMINI_API_KEY`                       | Google AI citation tests (optional)                               |
| `AUDIT_AUTO_CITATION_TEST`             | Set `false` to disable live citation probing                      |
| `TENANT_RLS_ENFORCE`                   | Set `true` to activate Postgres RLS on top of app-level isolation |

Per-engine citation testing runs automatically on every paid-tier audit. Tests use first-party keys when set and fall back to `OPENROUTER_API_KEY`. Cost is bounded: max 3 queries per audit, deduped over a 7-day rolling window.

---

## FAQ

**Is this SEO?**  
No. SEO optimizes for ranking. AiVIS optimizes for being quoted inside an AI answer. A page can rank #1 and never appear in a single AI answer about its own category. A large share of the score is still traditional technical SEO because being reachable and parseable is the prerequisite for being quotable — but ranking position plays no role in the score.

**What is the Cite Ledger?**  
A permanent, append-only, hash-locked record of every citation observation. Each entry holds the query, the engine, whether you were cited, the context, and the gap behind any absence. Every score and fix is derived only from these rows.

**Is the score subjective?**  
No. It is deterministic: the same page and evidence always produce the same score. Every finding links to an evidence ID you can open, verify, and re-check after a fix.

**Can I block AI crawlers and still score well?**  
No. A blocked critical crawler (GPTBot, ClaudeBot, etc.) is a hard blocker — the AI cannot cite what it cannot read. The composite score is capped at 79 with one hard blocker and at 59 with three or more. Check yours free at `/tools/robots-checker`.

**Does AiVIS query the real engines?**  
Yes, on every paid-tier audit. Citation tests hit OpenAI, Anthropic, and Gemini directly (Perplexity via OpenRouter's Sonar model). Results are labeled `measured`. On Observer (free), per-engine numbers are `estimated` — an evidence-derived readiness projection, never conflated with a real measurement.

**What is citation decay?**  
Your readiness score holds steady on an unchanged page — it is deterministic. What decays is your citation rate: how often AI answers actually quote you. That slips as rivals improve their structure. A steady score with a falling citation rate is the classic decay signature, which is why ongoing monitoring beats a one-time audit.

**What is Score Fix?**  
The remediation tier. It takes the evidence trail from your audit and generates GitHub pull requests that close specific gaps: JSON-LD schema patches, robots.txt corrections, structured content blocks, and more. Each PR is evidence-linked — you can see exactly which finding it addresses before you merge it.

---

## Vocabulary

| Term                      | Definition                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| **CITE LEDGER score**     | Your page's deterministic citation readiness, 0–100, across ten scoring families (avs-v3)           |
| **BRAG**                  | Based, Retrieval, Auditable, Grading — the evidence gate tying every finding to a real page element |
| **Reconstruction gap**    | The distance between what you published and what an AI reconstructs and is willing to cite          |
| **Citation rate**         | How often an AI answer actually quotes you (measured per engine), distinct from the readiness score |
| **Citation decay**        | A falling citation rate on a page whose readiness score hasn't changed                              |
| **Answer-shaped content** | A self-contained block an AI can lift and attribute without surrounding context                     |
| **Score Fix**             | Evidence-linked remediation shipped as GitHub pull requests                                         |
| **Hard blocker**          | A finding so critical it caps the composite score regardless of everything else                     |
| **Triple-Check**          | Three AI models run in parallel and compared for consensus scoring (Signal+)                        |

---

<div align="center">

**[aivis.biz](https://aivis.biz)** — paste a URL, get your CITE LEDGER score and all ten family grades in about a minute. Free, no card.

</div>
