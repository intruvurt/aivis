# AiVIS Cite Ledger — the Forensic AI Citation & Reconstruction Gap Engine

> **AiVIS Cite Ledger answers one question: when someone asks ChatGPT, Claude, Perplexity, or Google AI about what you do, does your site get cited — and if it gets reconstructed, does the AI get you right?**

Not an SEO tool. Not a rank tracker. It measures **citation readiness** — the chain of signals that decide whether an AI answer engine can read your page, trust it, and quote it — then hands back evidence and the exact fixes.

Live at **[aivis.biz](https://aivis.biz)**.

---

## In one paragraph

AiVIS Cite Ledger scrapes a live page, scores it across ten weighted scoring families (avs-v3), and records every finding in an append-only, hash-locked **Cite Ledger**. The output is a 0–100 CITE LEDGER score, a letter grade per scoring family, and a prioritized list of fixes — each one tied to a specific piece of on-page evidence (a **BRAG** trail) so nothing is a black box. The score is **deterministic**: the same page evidence always produces the same score, every run. On top of that, it tests whether the real AI engines actually cite you, generates fixes you can ship, and keeps a permanent ledger so you can prove what changed.

---

## The gap it closes

A page can rank #1 on Google and be invisible to every AI answer. Ranking rewards popularity. Citation rewards something different: whether the page is **classifiable** (the AI knows what entity it is), **extractable** (there's a clean answer to lift), **attributable** (it can credit a known source), and **reachable** (the AI crawler is allowed in).

Three ways a site fails to get cited:

1. **Can't reach it.** AI crawlers are blocked in robots.txt, or the page only renders in JavaScript with no real HTML.
2. **Can't read it.** The page was crawled, but there's no schema, no clear entity, no self-contained answer to extract.
3. **Got out-prepared.** The page is known to the model, but a competitor structured their page better and took the citation slot.

AiVIS measures all three, ties each gap to evidence, and links each gap to a fix.

---

## The ten scoring families (avs-v3)

Every audit scores the same ten families. None are skipped.

| Rank | Family | Weight | What it checks |
| ---- | ------ | ------ | -------------- |
| 1 | **Schema & Structured Data** | 18% | JSON-LD presence (hard blocker if absent), schema type coverage, entity references, relationship completeness, syntax validity. |
| 2 | **Entity & Heading Signals** | 14% | Single H1 (hard blocker if absent), H2 section structure, title-to-OG semantic consistency, entity declaration clarity. |
| 3 | **Authority & E-E-A-T** | 12% | Knowledge Graph entity record, SERP organic presence, featured snippet or knowledge panel ownership, external citations on-page. |
| 4 | **Meta Tags & Open Graph** | 10% | Title tag (hard blocker), meta description, OG title, OG description, OG image, HTML lang attribute. |
| 5 | **Content Depth** | 10% | Word count ≥ 300, question-style H2 headings for snippet eligibility, TL;DR or summary block presence. |
| 6 | **Crawlability & Bot Access** | 8% | robots.txt accessible, AI crawlers not blocked (hard blocker if blocked), llms.txt advisory file. |
| 7 | **Renderability & Page Speed** | 8% | Page load under 3 s, LCP under 2500 ms, images present, image alt text coverage ≥ 80%. |
| 8 | **Citation Signal Quality** | 8% | Meta description length 25–160 chars, meta/OG description consistency, TL;DR positioned at top. |
| 9 | **Indexability & Link Graph** | 6% | Canonical URL set, internal links present, external links present, XML sitemap accessible. |
| 10 | **Security & Trust Signals** | 6% | HTTPS canonical URL, language/hreflang targeting, zero evidence contradictions. |

**Hard-blocker caps:** 1 blocker → composite capped at 79 · 3+ blockers → capped at 59. Hard blockers: AI crawlers blocked in robots.txt, missing JSON-LD, missing title tag, missing H1.

**Grade bands:** A = 85–100 · B = 70–84 · C = 50–69 · D = 30–49 · F = 0–29.

---

## Per-engine citation testing — measured, not guessed

Beyond readiness, AiVIS tests whether the real engines actually cite you. It queries the **actual first-party APIs** when keys are present:

| Engine     | Tested via                          |
| ---------- | ----------------------------------- |
| ChatGPT    | OpenAI API (`OPENAI_API_KEY`)       |
| Claude     | Anthropic API (`ANTHROPIC_API_KEY`) |
| Google AI  | Gemini API (`GEMINI_API_KEY`)       |
| Perplexity | OpenRouter proxy                    |

Each call falls back to an OpenRouter proxy if the key is missing. Results are honestly labeled: **`measured`** when they come from a real citation test, **`estimated`** when they're an evidence-derived readiness projection. The two are never conflated — a number on the screen always tells you which it is.

---

## Prompt Intelligence (Alignment+)

Generate intent-based query variants from your actual page content and test citation presence per query type:

- **10 queries** generated automatically (1 per intent category: recommendation, comparison, buyer intent, category leader, industry authority, definition, competitor, research, product, local)
- **Top 5 shown** after prioritization by brand signal strength
- **Per-model testing** — fire each query against ChatGPT, Claude, Google AI, Perplexity to measure citation presence
- **Intent labels** — see which query types drive citations vs. gaps

The goal: close coverage gaps before they cost you citation share.

---

## The Cite Ledger

The **Cite Ledger** is the permanent record. Every citation observation is written to an append-only table and hash-locked after commit, rooted to a `scan_id`. Scores and recommendations are derived **only** from committed ledger rows — no score exists without evidence, no fix exists without a traceable gap. This is the integrity guarantee: you can replay any audit and get the same answer.

**BRAG** is the gate that keeps it honest — _Based, Retrieval, Auditable, Grading_. Every finding is **Based** on real crawl evidence, scoped to citation **Retrieval**, **Auditable** to a specific page element, and **Graded** A–F by citation impact. Uncited claims are downgraded, not dressed up as facts.

---

## What you can do with it

- **Audit** any URL → CITE LEDGER score, ten scoring family grades, BRAG evidence IDs, prioritized fixes.
- **Test citations** → fire 3 real queries at each engine (ChatGPT, Claude, Google AI, Perplexity) to measure citation presence, tracked per engine over time.
- **Prompt Intelligence** (Alignment+) → generate 10 intent-based query variants from your page content, see top 5, test whether AI models cite you per query type.
- **Fix automatically** → **Score Fix** generates evidence-linked GitHub pull requests to close gaps.
- **Monitor** → catch citation decay before it costs you.

---

## Free tools (no account)

Public, deterministic, no AI cost:

- **Robots Checker** — a separate A–F grade for each AI crawler (GPTBot, ClaudeBot, PerplexityBot, and more), plus allowed/blocked status. `/tools/robots-checker`
- **Schema Validator** — checks JSON-LD for citation readiness. `/tools/schema-validator`
- **Content Extractability** — grades how liftable your content is. `/tools/content-extractability`
- **Server Headers** — trust and transport header inspection. `/tools/server-headers`
- **AI Files Generator** — generates llms.txt and AI policy files. `/tools/ai-files-generator`

---

## Plans

| Plan          | Price         | Audits / month | For                                             |
| ------------- | ------------- | -------------- | ----------------------------------------------- |
| **Observer**  | Free          | 3              | See your score and all ten scoring family grades, no card    |
| **Starter**   | $15/mo        | 30             | The evidence behind the score + fixes           |
| **Alignment** | $49/mo        | 100            | Competitor tracking + drift over time           |
| **Signal**    | $149/mo       | 400            | Triple-Check (3 models) + API + automation      |
| **Agency**    | $999/mo       | 1,500          | Multi-client portfolio, white-label, team seats |
| **Score Fix** | $299 one-time | 250 credits    | Evidence-linked GitHub PR remediation           |

Plan limits are defined once, canonically, in `shared/types.ts`. No page, route, or component defines its own. This is enforced so the number you see is always the number you get.

---

## How a scan runs

1. **Readiness audit** — deterministic 10-family score (avs-v3) from page crawl + schema analysis, locked in the Cite Ledger
2. **Citation test** (paid tiers only) — fire 3 queries at ChatGPT, Claude, Google AI, Perplexity via real APIs to measure whether they actually cite you
3. **Prompt Intelligence** (Alignment+) — generate 10 intent-based query variants, show top 5, test per-model citation presence

All ledger writes happen server-side before the response. No stage can be reordered, skipped, or overridden by client input.

---

## The non-negotiables

- **Server is the truth. Client is a view.** Disagreements resolve to the server.
- **The ledger is the only source of scores.** No UI or AI output may invent one.
- **The registry is derived only.** Aggregates come from committed ledger rows, never hand-authored.
- **The score never drifts.** Same page evidence → same deterministic score. Enrichment and AI features annotate; they never move the deterministic number.
- **Evidence or nothing.** Every recommendation cites the exact element that triggered it.

---

## Stack

| Layer            | Tech                                                                |
| ---------------- | ------------------------------------------------------------------- |
| Client           | Vite + React 19 + Tailwind (`client/`)                              |
| Server           | Express 5 + TypeScript (`server/`)                                  |
| Shared contracts | `shared/types.ts` — canonical tiers, pricing, types                 |
| Database         | Postgres (Supabase, service-role server-side)                       |
| Queues           | BullMQ over Redis                                                   |
| Scraping         | Puppeteer                                                           |
| AI engines       | OpenAI, Anthropic, Gemini (first-party), OpenRouter (fallback)      |
| Payments         | Stripe (webhook-authoritative)                                      |
| Deploy           | Railway (Docker)                                                    |
| Reranker         | Optional cross-encoder sidecar (`python/reranker/`), surfacing only |

---

## Repo layout

```
client/    Vite + React 19 frontend
server/    Express 5 + TypeScript API
shared/    Canonical types, tiers, pricing, contracts
workers/   Background queue workers
python/    Deep-analysis + reranker microservices
content/   Long-form content and blog source
docs/      Architecture and integration docs
```

---

## Develop

> **Windows note:** this workspace path contains a `$` in the username. Quote/escape it in shells, and prefer `npm.cmd` / `npx.cmd` to avoid PowerShell variable interpolation.

```bash
npm.cmd install

# Type-check (the real CI build, per project memory)
cd server && npx.cmd tsc -p tsconfig.build.json
cd client && npx.cmd tsc -p tsconfig.typecheck.json

# Run the API in dev
npm.cmd --prefix server run dev
```

Required env: `DATABASE_URL` (or `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`), `JWT_SECRET`, `FRONTEND_URL`, and `STRIPE_SECRET_KEY` + `STRIPE_PRICE_*` for billing.

Per-engine citation testing runs automatically on every paid-tier audit (Starter, Alignment, Signal, Agency, ScoreFix). Tests use first-party keys when set — `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` — and fall back to `OPENROUTER_API_KEY`. Cost is bounded: max 3 queries per audit, deduped over a rolling window. Set `AUDIT_AUTO_CITATION_TEST=false` to disable if needed.

---

## Questions people actually ask

**Is this SEO?**
No. SEO optimizes for ranking. AiVIS optimizes for being quoted inside an AI answer. A page can rank #1 and never appear in a single AI answer about its own category, because AI engines reconstruct an entity from crawled content and decide whether to cite based on schema, clarity, and access — not search position. A large share of the AiVIS score is still traditional technical SEO, analyzed by default, because reachable and parseable is the prerequisite for being quotable.

**What is the Cite Ledger?**
A permanent, append-only, hash-locked record of every citation observation. Each entry holds the query, the engine, whether you were cited, the context, and the gap behind any absence. Every score and fix is derived only from these rows — nothing in the system exists without a traceable record.

**Is the score subjective?**
No. It's deterministic: the same page and evidence always produce the same score, and every finding links to an evidence ID you can open and verify, then re-check after a fix.

**Can I block AI crawlers and still score well?**
No. A blocked critical crawler (GPTBot, ClaudeBot, etc.) is a hard finding — if the AI can't reach the page, it can't cite it, no matter how good the content is. Check yours free at `/tools/robots-checker`.

**Does AiVIS actually query the real engines?**
Yes, by default on every paid-tier audit. Citation tests hit OpenAI, Anthropic, and Gemini directly (Perplexity via OpenRouter proxy). Results are labeled `measured`. On Observer (free), per-engine numbers are `estimated` — an evidence-derived readiness projection, never conflated with a real test.

**What is "score decay"?**
Your readiness score holds steady on an unchanged page — it's deterministic. What decays is your _citation rate_: how often AI answers actually quote you. That's competitive, and it slips as rivals improve. A steady score with a falling citation rate is the classic decay signature, which is why monitoring beats a one-time audit.

---

## Vocabulary (the words this platform uses)

- **CITE LEDGER score** — your page's deterministic citation readiness, 0–100, across ten scoring families (avs-v3).
- **BRAG** — Based, Retrieval, Auditable, Grading: the evidence gate that ties every finding to a real page element.
- **Reconstruction gap** — the distance between what you published and what an AI reconstructs and is willing to cite.
- **Citation rate** — how often an AI answer actually quotes you (measured per engine). Distinct from the readiness score.
- **Citation decay** — a falling citation rate on a page whose readiness score hasn't changed.
- **Answer-shaped content** — a self-contained block an AI can lift and attribute without surrounding context.
- **Score Fix** — evidence-linked remediation shipped as GitHub pull requests.

---

## Run your scan

**[aivis.biz](https://aivis.biz)** — paste a URL, get your CITE LEDGER score and all ten scoring family grades in about a minute. Free, no card.
// Force rebuild: Tue, Jun  9, 2026 13:44:44 PM
