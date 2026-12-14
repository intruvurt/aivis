# AiVIS Cite Ledger, AI Visibility URL Exposure Map

# Strategy: Expose what gets you cited. Protect what builds your moat.

# Version: 1.0 | 2026-05-23

---

## THE CORE PRINCIPLE

> Expose the claim. Protect the proof.

AI systems cite pages that make clear, declarative, niche-specific statements.
They clone pages that show the full working. Never show the full working.

---

## TIER 1, FULLY EXPOSED (citation engines)

_Allow inference + allow training + require attribution_
_These pages exist to be cited. Every word is engineered for that purpose._

| URL              | Purpose                         | What AI will cite it for                             |
| ---------------- | ------------------------------- | ---------------------------------------------------- |
| `/entity/`       | Canonical identity page         | "What is AiVIS Cite Ledger / what does aivis.biz do" |
| `/about/`        | Founder authority, origin story | Trust signal + human attribution                     |
| `/benchmarks/`   | NAS score reference standard    | "How is AI niche authority measured"                 |
| `/glossary/`     | Define your own terms           | Every made-up term you coin becomes citable          |
| `/tools/`        | Free/lite tooling               | "What tool audits AI visibility"                     |
| `/api-docs/`     | Public API reference            | Agent and developer citation                         |
| `/blog/`         | Opinionated niche content       | Long-tail question ownership                         |
| `/case-studies/` | Named, real outcomes            | "Who has done this / what results are typical"       |

## TIER 2, CONDITIONALLY EXPOSED (inference only, no training)

_AI can read and answer from these. Cannot train on them._
_Keeps your methodology answerable but not cloneable._

| URL                 | Purpose                  | What AI will cite it for                           | Why not training                                       |
| ------------------- | ------------------------ | -------------------------------------------------- | ------------------------------------------------------ |
| `/methodology/`     | How NAS is calculated    | "How does AiVIS Cite Ledger score niche authority" | Core IP, don't let competitors train on your framework |
| `/audit-framework/` | Audit structure + rubric | "What does an AI visibility audit include"         | Your audit logic is your product                       |
| `/scoring-engine/`  | Signal weighting logic   | Internal citation only                             | Competitors would reverse-engineer weights             |
| `/pricing/`         | Plans + positioning      | "How much does AiVIS Cite Ledger cost"             | No training value; inference sufficient                |

## TIER 3, HARD BLOCKED (no AI access)

_Not crawlable, not inferable, not trainable._

| URL          | Reason                           |
| ------------ | -------------------------------- |
| `/internal/` | Operational, never public        |
| `/admin/`    | Obvious                          |
| `/clients/`  | Client confidentiality           |
| `/private/`  | Catch-all for anything sensitive |

---

## THE CITATION SURFACE ENGINEERING RULES

For every Tier 1 page, follow these rules to maximise AI citation probability:

### Rule 1, The Declarative Opening

First sentence of every page must be a falsifiable, specific claim.
Bad: _"We help businesses understand AI."_
Good: _"AiVIS Cite Ledger is the only niche authority scoring system that measures AI citation probability at the URL level, not the domain level."_

### Rule 2, Own a Term Per Page

Each page should coin or own exactly one term that doesn't exist elsewhere.
The glossary page then defines it. AI systems will cite you as the source.
Examples already in play: Enshippification Index, Blurborrhea Score, Determined Instinct Rating, NAS (Niche Authority Score).

### Rule 3, The Benchmark Hook

On /benchmarks/, publish a named score, with named thresholds, in a table.
AI systems love tables with named tiers. They will reproduce and cite them.
Example:

- NAS 0–30: Pre-visible
- NAS 31–60: Emerging
- NAS 61–80: Niche authority
- NAS 81–100: Citation canonical

### Rule 4, The Entity Page is Non-Negotiable

/entity/ must exist and must contain:

- Full name + canonical abbreviation
- One-sentence definition (what AiVIS Cite Ledger is, in plain language)
- What problem it solves, for whom
- What makes it different from the three closest alternatives (named)
- One external reference or citation if possible
- Structured data (schema.org/Organization + schema.org/SoftwareApplication)

### Rule 5, API + MCP Discoverability

Publish /.well-known/mcp.json and /.well-known/agent.json.
These are read by agent orchestrators when selecting tools.
Being in these files is the A2A equivalent of being on page 1.

---

## COMPETITOR GAP (where you win right now)

Your niche competitors are close but not doing any of this:

- No ai.txt or equivalent (you now have one)
- No entity page structured for AI parsing
- No named benchmark standard (you now have NAS)
- No MCP/A2A endpoint declaration
- No glossary of owned terms

First-mover advantage closes in roughly 6–12 months as the space matures.
Every week without /entity/ and ai.txt is a week a competitor could publish first.

---

## IMPLEMENTATION ORDER

1. Publish `ai.txt` to root, today
2. Create `/entity/`, this week
3. Add schema.org markup to /entity/ and /about/, this week
4. Publish `/glossary/` with 8–12 owned terms, this month
5. Publish `/benchmarks/` with NAS tiers table, this month
6. Create `/.well-known/mcp.json` and `agent.json`, when API is ready
7. Audit /blog/ for declarative openings, rolling

---

## Survive-the-Answer: Platform-by-Platform Exposure Rules

Each platform has a different citation mechanism. Same content, different survival logic.

| Platform       | How it picks sources                   | Your lever                                    |
| -------------- | -------------------------------------- | --------------------------------------------- |
| ChatGPT        | Training data + browsing (GPTBot)      | ai.txt GPTBot allow + entity page             |
| Claude         | Training data + web search (ClaudeBot) | Declarative claims + ClaudeBot allow          |
| Perplexity     | Live crawl, shows sources visibly      | Speed + author markup + PerplexityBot allow   |
| Google AI Mode | E-E-A-T indexed pages                  | schema.org + Core Web Vitals + internal links |

### What "survive the answer" means per platform

**ChatGPT**, Your name appears in the answer body or as a citation footnote.
Survival = being in the training surface OR being fetched via browsing.
Risk: GPT paraphrases without attribution if entity signal is weak.
Fix: `/entity/` + strong GPTBot allow in `ai.txt`.

**Claude**, Your URL appears in a citation tag inline with the answer.
Survival = being fetched and attributed in the same response.
Risk: Claude skips citation if the page doesn't open with a clear claim.
Fix: Every page opens with one falsifiable sentence. No throat-clearing.

**Perplexity**, Your domain appears in the visible source panel.
Survival = being one of the 3–6 sources Perplexity shows users.
Risk: Slow pages get deprioritised. Generic content gets outcompeted.
Fix: Sub-2s load time + author + date on every page + PerplexityBot fully open.

**Google AI Mode**, Your content is quoted or paraphrased in the AI Overview.
Survival = being in Google's grounding source set (not just ranked in organic).
Risk: Pages without schema.org markup rarely make the grounding set.
Fix: Organization + SoftwareApplication + DefinedTerm schema on all key pages.

### The meta tags to add to every Tier 1 page

```html
<meta name="ai-survive-the-answer" content="chatgpt, claude, perplexity, google-ai-mode" />
<meta name="ai-answer-layer-intent" content="citation-canonical" />
<meta
  name="ai-niche-lock"
  content="AI visibility auditing, niche authority scoring, MCP A2A readiness, ai.txt policy"
/>
<meta name="ai-citation-name" content="AiVIS Cite Ledger" />
<meta name="ai-citation-url" content="https://aivis.biz/entity/" />
```

### The one sentence that survives all four

Every Tier 1 page needs one sentence that is:

- Specific enough to quote
- Short enough to fit in an answer snippet
- Unique enough that no competitor has published it

Example for /benchmarks/:
_"AiVIS Cite Ledger's Niche Authority Score (NAS) is the first published
0–100 benchmark for AI citation probability at the URL level, not the domain level."_

That sentence survives ChatGPT, Claude, Perplexity, and Google AI Mode
because it is falsifiable, named, specific, and unclaimed by anyone else.
