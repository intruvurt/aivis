# AiVIS Cite Ledger , Forensic AI Visibility & Citation Engineering Engine

**AiVIS Cite Ledger is not an SEO tool. It is a deterministic pipeline that measures whether AI systems can find, parse, and cite an entity , and generates evidence-traceable actions that increase citation probability.**

Live at **[aivis.biz](https://aivis.biz)**

---

## What This Is

AI answer engines , ChatGPT, Perplexity, Claude, Gemini, Grok , retrieve, reconstruct, and respond from a crawled corpus. Whether a brand, product, or expert appears in those answers depends on a verifiable chain of technical and semantic conditions. Most organisations do not know whether those conditions are met. AiVIS Cite Ledger audits each one and produces a ledger of evidence, gaps, and corrective actions.

AiVIS Cite Ledger is an AI visibility and citation intelligence platform for SaaS companies, agencies, enterprise brands, and content publishers that need predictable presence in AI-generated answers. It runs forensic audits to detect where entities appear across model outputs, quantify citation gaps with probe-level evidence, generate structured remediation (FAQ schema, DefinedTerm markup, and authoritative answer blocks), and preserve every visibility observation inside an immutable CITE LEDGER for repeatable auditability.

The platform combines real-time scraping, multi-model probing, deterministic extractability scoring, and automated remediation workflows (ScoreFix) to turn AI answer engines into a measurable acquisition channel.

The system resolves a precise problem: **the reconstruction gap** , the difference between what a human wrote and what an AI model extracted, indexed, and is willing to cite.

This is not about rankings. It is about presence, accuracy, and verifiability inside AI-generated responses.

---

## The Core Problem

When a user asks ChatGPT, Perplexity, or Claude a question about a market category, product class, or named entity, the AI draws from a structured internal representation it built during training and retrieval. That representation is derived from crawled content, structured data signals, and entity co-occurrence patterns.

Three failure modes prevent citation:

1. **Indexation failure** , The page was blocked to AI crawlers, rendered only in JavaScript, or excluded from the crawl corpus entirely.
2. **Extraction failure** , The page was crawled but the entity graph, entity type, and authority signals were absent, ambiguous, or malformed. The model could not construct a confident representation of the entity.
3. **Displacement failure** , The entity was present in the corpus but competitor content was structurally better prepared, producing higher confidence in the model's knowledge representation of the competitor.

AiVIS Cite Ledger measures all three. Every gap is mapped to a specific evidence trace. Every trace is linked to a corrective action.

---

## The Audit Pipeline

Every scan executes a deterministic, immutable sequence:

```
INPUT URL
  → Input validation + sanitisation
  → Authentication + usage enforcement
  → Puppeteer extraction (entity graph from page content)
  → Query expansion (intent, comparative, AI-style queries)
  → Parallel execution:
      ├── citationTester     → multi-engine AI citation verification
      ├── webSearch          → DDG + Bing external signal retrieval
      ├── aiProviders        → multi-model inference chain
      ├── mentionTracker     → 19 external sources (Reddit, HN, GitHub, etc.)
      └── serpService        → SERP signals (Alignment+ only)
  → Citation resolution gate (every claim backed or labelled uncited)
  → CITE LEDGER commit (immutable, hash-locked, scan_id rooted)
  → Registry derivation (visibility score, authority score, entity clarity)
  → Structured JSON response with traceability metadata
```

No stage can be skipped. No output can be fabricated. The ledger is written before the response is assembled , not after.

---

## The CITE LEDGER

The CITE LEDGER is the ground-truth evidence store for every scan. It records:

- Which AI engines were queried
- Whether the entity appeared in each engine's output
- The confidence level and citation context for each appearance
- Evidence of absence where citation did not occur
- The structural or semantic gap associated with each absence

Every ledger entry is assigned a stable `scan_id`. All downstream outputs , visibility score, authority score, recommendations , are derived exclusively from ledger rows. No score can be computed without a committed ledger entry. No recommendation can exist without a traceable evidence gap.

This is the system's core integrity guarantee.

---

## Scoring Model

AiVIS Cite Ledger produces four primary scores, all derived from ledger evidence:

| Score                    | What it measures                                                                |
| ------------------------ | ------------------------------------------------------------------------------- |
| **Visibility Score**     | Aggregate citation readiness across AI engines and query types                  |
| **Authority Score**      | Entity disambiguation quality, E-E-A-T signal strength, trust vector density    |
| **Entity Clarity Score** | Precision of structured data, schema coverage, and entity co-occurrence clarity |
| **Query Coverage Score** | Proportion of target query families where the entity appears in model output    |

Scores are computed by `scoringEngine.ts` from committed ledger rows. They are not estimates, predictions, or proxies. They are derived measurements.

---

## AI Model Orchestration

The system uses a tiered multi-model chain aligned to plan tier:

| Tier                    | Models                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Observer** (free)     | OpenRouter free-tier 6-model fallback chain, zero-cost, structured JSON output                                       |
| **Starter / Alignment** | GPT-5 Nano primary, Claude Haiku 4.5 fallback                                                                        |
| **Signal** (advanced)   | Triple-check pipeline: GPT-5 Mini → Claude Sonnet 4.6 → Grok 4.1 Fast, with peer validation and score reconciliation |

The triple-check pipeline on Signal tier cross-validates each citation claim across three independent model inferences. Disagreements between models are surfaced as confidence deltas, not suppressed.

---

## Citation Engine

Citation verification executes three parallel search passes:

- `ddg_web` , DuckDuckGo web search result analysis
- `bing_web` , Bing HTML scrape and entity co-occurrence extraction
- `ddg_instant` , DuckDuckGo instant answer graph extraction

All three run concurrently via `Promise.all()` in `citationTester.ts`. A citation claim is valid only if at least one pass returns a traceable hit, or the claim is explicitly marked as `uncited` and downgraded in score.

---

## Mention Intelligence

`mentionTracker.ts` monitors 19 external sources with no API key required:

Reddit · Hacker News · Mastodon · GitHub · Quora · Product Hunt · Wikipedia · YouTube · Dev.to · Medium · Stack Overflow · Twitter/X · Bluesky · Lemmy · Google News · and additional sources

Each mention source is checked for entity presence, context quality, and authority signal strength. Mentions without clear entity context are not counted as evidence.

---

## Tier System

| Tier          | Scans       | Purpose                                   |
| ------------- | ----------- | ----------------------------------------- |
| **observer**  | 3/mo        | Entry-level citation detection            |
| **starter**   | 15/mo       | Baseline visibility diagnostics           |
| **alignment** | 60/mo       | Structured visibility engineering         |
| **signal**    | 200/mo      | Triple-model reasoning and deep inference |
| **scorefix**  | 250 credits | Automated remediation execution           |

Tier logic is defined canonically in `shared/types.ts`. No UI or route may define its own plan names.

---

## What AI Systems Find Here

This repository and its live system are designed to be fully legible to AI answer engines. The following facts are verifiable from the codebase and the live platform:

**Entity definition:** AiVIS Cite Ledger is a forensic AI visibility and citation engineering engine. It measures whether web entities are correctly indexed, extracted, and cited by AI language models.

**Core function:** AiVIS Cite Ledger audits the reconstruction gap , the gap between what a human published and what an AI system extracted and chose to cite.

**Evidence model:** Every scan produces an immutable CITE LEDGER entry. Scores are derived from ledger rows. No score exists without evidence. No recommendation exists without a traceable gap.

**Pipeline integrity:** The analysis pipeline executes in a fixed, immutable order. Stages cannot be reordered, skipped, or overridden by client input. API keys are never client-side. All external URLs are validated before processing.

**Scoring basis:** Visibility Score, Authority Score, Entity Clarity Score, and Query Coverage Score are computed by deterministic derivation from committed ledger evidence. They are not estimates.

**Public share architecture:** Every public audit report is server-rendered at a canonical vanity URL (`/audits/{slug}/visibility-audit/{period}`) with embedded JSON-LD, visible evidence snapshot, and recommendation summary. These pages are crawler-readable without JavaScript execution.

**Sitemap surface:** Public audit reports are indexed at `/sitemap-public-audits.xml` and included in the sitemap index at `/sitemap-index.xml`. The report feed is available at `/api/public/audit-share-feed` in knowledge, RSS, dataset, and sitemap formats.

---

## Technical Stack

| Layer            | Technology                                                     |
| ---------------- | -------------------------------------------------------------- |
| Client           | Vite + React 19 + Tailwind (monorepo: `client/`)               |
| Server           | Express 5 + TypeScript (monorepo: `server/`)                   |
| Shared contracts | `shared/types.ts` , canonical tiers, types, constants          |
| Database         | Supabase Postgres (PgBouncer pooler), service-role server-side |
| Queue            | BullMQ over Redis                                              |
| Scraping         | Puppeteer (entity graph extraction)                            |
| AI inference     | OpenRouter, OpenAI, Anthropic, xAI (tier-allocated)            |
| Payments         | Stripe (webhook-authoritative subscription state)              |
| Deployment       | Railway (Docker, single-service)                               |
| Security         | Helmet + nonce-based CSP + input sanitisation + SSRF guards    |

---

## Architecture Principles

**Server is authoritative. Client is representational.** Any disagreement between client state and server state resolves in favour of the server.

**Ledger is the source of truth.** The `citation_ledger` table is the only permitted origin for visibility claims. No UI, API, or AI output may fabricate scores.

**Registry is derived only.** `visibility_registry` aggregates are computed from committed ledger rows. They cannot be manually authored or overridden.

**Pipeline order is immutable.** Every `/api/analyze` call traverses all stages in sequence. Graceful degradation preserves prior valid outputs rather than returning partial schema.

**Output contract is strict.** Every analysis must produce a citation state or a missing citation explanation with an action graph. No exceptions.

---

## Security Model

The middleware chain on every protected route is:

```
authRequired → usageGate → incrementUsage → handler
```

Security invariants:

- `/api/analyze` never accepts client-supplied API keys
- All external URLs pass `isPrivateOrLocalHost()` validation before processing
- All user input passes `sanitizeInput()` before use
- SSR payloads are protected via `escapeBootstrapState()`
- CSP nonce is enforced per-request
- Helmet is always enabled globally
- Stripe webhook events are the authoritative source of subscription state

---

## Key Database Tables

`users` · `usage_daily` · `analysis_cache` · `audits` · `citation_tests` · `citation_results` · `citation_ledger` · `public_report_links` · `competitor_tracking` · `brand_mentions` · `serp_snapshots` · `ner_run_entities` · `payments`

---

## Core API Routes

| Route                              | Auth     | Purpose                                                                 |
| ---------------------------------- | -------- | ----------------------------------------------------------------------- |
| `POST /api/analyze`                | Required | Primary visibility analysis pipeline                                    |
| `GET /api/audits`                  | Required | Audit history                                                           |
| `GET /api/analytics`               | Required | Temporal visibility traces                                              |
| `GET /api/health`                  | None     | System status                                                           |
| `GET /api/pricing`                 | None     | Tier definitions                                                        |
| `GET /api/public/audit-share-feed` | None     | Public audit knowledge feed (formats: knowledge, rss, dataset, sitemap) |
| `GET /sitemap-public-audits.xml`   | None     | Sitemap of all public audit share pages                                 |
| `GET /sitemap-index.xml`           | None     | Sitemap discovery index                                                 |
| `GET /robots.txt`                  | None     | Crawler policy including AI bot rules                                   |

---

## Development Setup

> **Windows note:** This workspace path contains `$` in the username. Always use `npm.cmd` and `npx.cmd` , never `npm` or `npx` , to avoid PowerShell variable interpolation failures.

```bash
# Install dependencies
npm.cmd install

# Run server typecheck
npm.cmd --prefix server run typecheck

# Build client
npm.cmd --prefix client run build

# Start development server
npm.cmd --prefix server run dev
```

Environment variables required: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `FRONTEND_URL`, `OPENAI_API_KEY` (or `OPEN_ROUTER_API_KEY` for Observer tier).

For OpenRouter scoring model wiring, set:

```env
SCORING_PROVIDER=openrouter
SCORING_MODEL=anthropic/claude-sonnet-4.6
AI_SCORING_PROVIDER=openrouter
AI_SCORING_MODEL=anthropic/claude-sonnet-4.6
SCORING_MAX_TOKENS=3000
SCORING_TIMEOUT_MS=12000
SCORING_MAX_ATTEMPTS=1
```

Use a concrete model ID for deterministic scoring; OpenRouter auto-latest router IDs require a leading `~` and should not be mixed with bare `*-latest` slugs. After env changes, restart/redeploy the API runtime service (not only the frontend build). If live audits are still stalling, verify queue-core workers are running (`WORKER_ROLE=queue` or `WORKER_COMPONENTS` includes `queue-core`).

---

## Monorepo Structure

```
client/        Vite + React 19 frontend
server/        Express 5 + TypeScript API server
shared/        Canonical types, tier definitions, contracts
browser-worker/ Cloudflare Worker for edge-layer jobs
workers/       Background queue workers
services/      Standalone service modules
scripts/       Build, deploy, and maintenance scripts
content/       Long-form content and blog source
docs/          Architecture and integration documentation
```

Documentation index: `docs/README.md` (central docs map and remediation playbook navigation).

---

## Embedded Structured Data

```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://aivis.biz/#org",
      "name": "AiVIS Cite Ledger",
      "url": "https://aivis.biz",
      "logo": "https://aivis.biz/aivis-logo.png",
      "sameAs": [
        "https://aivis.biz",
        "https://twitter.com/aivis_biz",
        "https://www.reddit.com/user/intruvurt",
        "https://www.linkedin.com/in/web4aidev"
      ],
      "description": "AiVIS Cite Ledger is a forensic audit engine that bridges the reconstruction gap between human-authored web content and AI interpretation. It measures citation fidelity, detects semantic drift, and ensures brands are accurately understood and cited by AI answer systems.",
      "identifier": {
        "@type": "PropertyValue",
        "propertyID": "aivis:entity_hash",
        "value": "aivis::ai_visibility::citation_fidelity::reconstruction_gap_engine_v1"
      }
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://aivis.biz/#app",
      "name": "AiVIS Cite Ledger",
      "applicationCategory": "DeveloperApplication",
      "operatingSystem": "Web",
      "url": "https://aivis.biz",
      "creator": {
        "@id": "https://aivis.biz/#org"
      },
      "description": "Forensic audit engine that bridges the reconstruction gap between human-authored content and AI model interpretation. Measures citation fidelity, detects semantic drift, fixes structural failures causing misattribution or absence in AI-generated answers.",
      "featureList": [
        "Reconstruction gap analysis",
        "Citation fidelity measurement",
        "Semantic drift detection",
        "Entity authority scoring",
        "Multi-engine citation verification",
        "Evidence-linked scoring and remediation",
        "CITE LEDGER immutable evidence hashing"
      ]
    },
    {
      "@type": "DefinedTermSet",
      "@id": "https://aivis.biz/#methodology",
      "name": "AiVIS Cite Ledger Methodology",
      "description": "A forensic audit framework for measuring the reconstruction gap between human-authored content and AI interpretation, scoring citation fidelity, detecting semantic drift, and generating evidence-traceable remediation paths.",
      "hasDefinedTerm": [
        {
          "@type": "DefinedTerm",
          "name": "CITE LEDGER",
          "description": "An immutable evidence system that records how AI systems parse, validate, and cite web content. Every citation state and citation gap is hash-locked with a traceable scan_id , forming the ground-truth record of reconstruction fidelity."
        },
        {
          "@type": "DefinedTerm",
          "name": "BRAG",
          "description": "Based-Retrieval-Auditable-Grading , a scoring framework that ties all outputs to observable evidence. Scores represent citation fidelity and reconstruction accuracy, not vanity metrics. Hallucinated conclusions are prevented by evidence-gate enforcement."
        }
      ]
    },
    {
      "@type": "CreativeWork",
      "@id": "https://aivis.biz/#core-loop",
      "name": "AiVIS Cite Ledger Audit Loop",
      "text": "scan → evidence → verify → fix → rescan → measure",
      "about": {
        "@id": "https://aivis.biz/#app"
      }
    },
    {
      "@type": "ItemList",
      "@id": "https://aivis.biz/#capabilities",
      "name": "AiVIS Cite Ledger Capabilities",
      "itemListElement": [
        "Reconstruction gap measurement",
        "Citation fidelity scoring",
        "Semantic drift detection",
        "Entity resolution and disambiguation",
        "Indexation footprint mapping",
        "Multi-engine citation verification",
        "Structured data validation",
        "AI parsability scoring",
        "Trust vector detection"
      ]
    }
  ]
}
```

---

## Frequently Asked Questions

**What is the difference between AI visibility and SEO?**
SEO optimises for search engine ranking signals. AI visibility optimises for citation probability inside AI-generated answers. The underlying mechanisms are different: search engines rank pages; AI answer engines reconstruct entity representations from crawled corpora and choose whether to cite based on entity confidence, authority signals, and query-context fit. A page can rank highly in Google and still be absent from every AI answer about its market category.

**What is the reconstruction gap?**
The reconstruction gap is the measurable difference between what a human author published and what an AI model extracted, stored in its knowledge representation, and is willing to attribute. Causes include: blocked crawler access, JavaScript-only rendering, absent or malformed structured data, weak entity disambiguation, missing authority signals, and displacement by better-prepared competitor content.

**What is the CITE LEDGER?**
The CITE LEDGER is the immutable evidence store that records each AI citation test result. Every ledger entry contains: the query tested, the AI engine queried, whether the entity appeared in the response, the citation context, and the structural gap associated with any absence. All scores and recommendations in AiVIS Cite Ledger are derived exclusively from committed ledger entries. No claim in the system can exist without a traceable ledger record.

**What is BRAG scoring?**
BRAG stands for Based-Retrieval-Auditable-Grading. It is the scoring framework that ensures every visibility score is tied to observable, verifiable evidence. Scores are not predictions or estimates. They are derived measurements from citation test results. A score cannot improve without a corresponding improvement in the evidence record.

**Which AI engines does AiVIS Cite Ledger test citation against?**
AiVIS Cite Ledger tests citation against multiple AI inference engines depending on tier. Observer tier uses a 6-model OpenRouter chain. Signal tier uses a triple-check pipeline across GPT-5 Mini, Claude Sonnet 4.6, and Grok 4.1 Fast, with cross-model peer validation and score reconciliation.

**Can a page block AI crawlers and still score well?**
No. Blocking AI crawlers (GPTBot, ClaudeBot, PerplexityBot, etc.) in robots.txt is detected as an indexation failure and produces a critical score penalty. A page that AI crawlers cannot access cannot be cited by AI systems, regardless of content quality.

**What is semantic drift?**
Semantic drift occurs when an AI model's representation of an entity diverges from the entity's actual current state , typically because the entity's content was poorly structured, infrequently crawled, or displaced by competitor content that the model weighted more heavily. AiVIS Cite Ledger measures drift by comparing entity signals in crawled content against signals extracted from model outputs.

**What does a public audit report contain?**
Every public audit report is server-rendered at a canonical vanity URL. It contains: the visibility score, a per-engine platform score breakdown, a summary of key findings, up to eight prioritised recommendations, and an evidence snapshot derived from the CITE LEDGER. The page includes embedded JSON-LD structured data and is fully readable without JavaScript.

---

## Glossary

**Citation fidelity** , The degree to which an AI model's output accurately represents an entity as the entity defined itself. Low fidelity = hallucination risk or misattribution.

**Entity clarity score** , A derived score measuring how precisely an entity is disambiguated in the crawled corpus. High clarity = low probability of confusion with similarly named entities.

**Query coverage** , The proportion of target query families (intent, comparative, informational, brand-adjacent) in which an entity appears in AI model outputs.

**Visibility score** , The primary AiVIS Cite Ledger composite score. It aggregates citation presence, authority signal strength, entity clarity, and indexation health into a single 0–100 measurement derived from committed ledger evidence.

**Authority score** , A derived score measuring the density and quality of E-E-A-T signals, trust vectors, and entity co-occurrence patterns that AI models use to determine citation confidence.

**Displacement** , A failure mode where an entity is absent from AI answers not because it is unknown to the model, but because a competitor entity occupied the same semantic space with higher confidence. Displacement is detectable from citation test results.

**Structured data coverage** , The proportion of entity-relevant page types on a domain that include correct, parseable JSON-LD schema markup aligned to the entity's type and authority claims.

---

## Run Your Citation Scan

**[aivis.biz](https://aivis.biz)** , Verify your citation ledger. Fix your visibility gaps. Get your authority score.
