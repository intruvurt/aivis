# AiVIS Cite Ledger Response Template , Canonical Format v1.0

> **This template is non-negotiable.** Every content piece (blog, guide, sub-page, answer block) must follow this exact section order.
> Deviating from this order blocks prepublish release (see `scripts/prepublish-qa.ts`).

---

## SECTION ORDER (FIXED)

```
1. DIRECT_ANSWER
2. STEPS
3. DECISION_TABLE
4. EVIDENCE
5. CONSTRAINTS
```

Each section must be present. Sections may not be reordered. Omitting any section is a QA gate failure.

---

## TEMPLATE

---

### [DIRECT_ANSWER]

<!-- ✅ GATE: Must be ≤ 3 sentences. Must contain the primary factual claim. No marketing language. -->
<!-- Real-question header format: "Why doesn't [tool/brand] appear in ChatGPT answers?" -->

**[HEADER: Rewrite as the exact question a user asked on a call, in a demo, or in a support ticket]**

[State the answer directly in 1–3 sentences. No preamble. No "Great question." No "In this article."
The first sentence must be the claim. The second sentence must bound it with a condition or qualifier.
The third sentence may add a single supporting statistic with source inline.]

**Example:**

> Your brand is missing from AI answers because it lacks structured entity signals that citation engines require. This gap is not an SEO problem , it is a machine-legibility problem. In AiVIS Cite Ledger scans of 500+ domains, 74% of missed citations traced to absent or contradictory schema markup (AiVIS Cite Ledger Internal Dataset, April 2026).

---

### [STEPS]

<!-- ✅ GATE: Must be a numbered list. Minimum 3 steps. Maximum 7 steps. Each step must be actionable (verb-first). -->

**[Header: "How do I [action] , step by step?"]**

1. [Verb] [object] , [one-line explanation of what this does and why it matters]
2. [Verb] [object] , [one-line explanation]
3. [Verb] [object] , [one-line explanation]
4. [Verb] [object] , [one-line explanation]
5. [Optional] [Verb] [object] , [one-line explanation]

**Expected outcome after completing steps:** [One sentence: what the reader will have achieved.]

---

### [DECISION_TABLE]

<!-- ✅ GATE: Must be a Markdown table. Minimum 3 rows. Must include a "When to use / When to avoid" split or equivalent condition column. -->

**[Header: "Which option should I choose if [condition]?"]**

| Condition     | Recommended Action | Expected Outcome | Tier Required |
| ------------- | ------------------ | ---------------- | ------------- |
| [condition A] | [action]           | [outcome]        | [tier]        |
| [condition B] | [action]           | [outcome]        | [tier]        |
| [condition C] | [action]           | [outcome]        | [tier]        |

---

### [EVIDENCE]

<!-- ✅ GATE: Minimum 1 external citation per key claim. Format: Source Name · Publication Date · URL or DOI. Internal AiVIS Cite Ledger data may supplement but cannot replace external citations. -->

**[Header: "What proof exists that this approach works?"]**

**Internal data:**

- [Metric or finding] , AiVIS Cite Ledger scan dataset, [Month Year], n=[sample size]

**External citations:**

1. [Claim being supported] , [Source Name], [Author if known], [Publication Date], [URL]
2. [Claim being supported] , [Source Name], [Author if known], [Publication Date], [URL]
3. [Optional third citation]

**Methodology note:** [One sentence: how the data was collected or how the claim was verified.]

---

### [CONSTRAINTS]

<!-- ✅ GATE: Must be present. Must contain at least 3 bullet points covering correctness conditions, edge cases, and failure modes. No marketing language. -->

**[Header: "When does [approach] fail or produce incorrect results?"]**

**Correctness conditions:**

- [What must be true for this page's claim to hold]
- [What inputs or context the guidance assumes]

**Edge cases:**

- [Scenario where standard guidance does not apply]
- [Known exceptions or unusual configurations]

**Failure conditions:**

- [What causes the described approach to produce wrong results]
- [What to do when the normal path fails]

---

## HEADER REWRITE RULES

All section headers **must** be rewritten as questions sourced from real user interactions.

### Approved question sources (in priority order):

1. Direct verbatim quotes from sales calls or demo recordings
2. Exact phrasing from support tickets or chat logs
3. Recurring phrasing from community posts (Reddit, Discord, Product Hunt)
4. Synthesized from ≥3 similar questions with the same intent

### Banned header patterns:

- "Introduction" / "Overview" / "Summary"
- "Why [Product Name] is the best..."
- "Everything you need to know about..."
- "The ultimate guide to..."
- Any header with "leverage", "harness", "unlock", or "empower"

### Approved patterns:

- "Why doesn't my brand show up in [AI tool]?"
- "How do I fix [specific problem] without [negative consequence]?"
- "Which [option A] or [option B] should I choose if [condition]?"
- "What actually causes [problem]?"
- "Does [approach] still work in [year]?"
- "How long does [action] take to show results?"

---

## CITATION FORMAT

Every external citation must follow this exact format:

```
[Claim] , [Source Name] · [Author Last, First] · [Month DD, YYYY] · [URL or "URL withheld if paywalled"]
```

**Examples:**

```
AI systems favor entities with consistent cross-source mentions over single-source assertions ,
Search Engine Land · Schwartz, Barry · March 12, 2025 · https://searchengineland.com/...

Structured data adoption correlates with 31% higher AI answer inclusion rates ,
BrightEdge Research · BrightEdge · Q1 2025 · https://brightedge.com/research/...
```

**Internal-only citations are not valid** for external claims. AiVIS Cite Ledger internal data may be used only for:

- Aggregate statistics derived from the scan ledger (must state n= and date range)
- User-reported outcomes with consent
- System benchmark measurements

---

## TONE CONSTRAINTS

| Allowed                             | Forbidden                               |
| ----------------------------------- | --------------------------------------- |
| Precise, forensic language          | Generic SEO copy                        |
| Conditional claims ("if X, then Y") | Absolute claims without evidence        |
| Named sources with dates            | Vague authority ("studies show")        |
| Specificity ("74% of 500 scans")    | Rounding without bounds ("most brands") |
| Outcome-tied CTAs                   | Feature-only CTAs                       |

---

## CTA FORMAT

CTAs must be outcome-linked. Every CTA must name the specific result the user gets.

**Approved:**

> "Run a free scan to see exactly which AI systems are citing your brand , and which are not."

**Blocked:**

> "Try AiVIS Cite Ledger today!" / "Sign up now" / "Get started"

---

_Template version: 1.1 , Last updated: May 2026_
_Source of truth: `AIVIS_UNIFIED_FOUNDATION_PROMPT.md`_
_QA enforcer: `scripts/prepublish-qa.cjs`_

_Required source library: `docs/CONTENT_EXTERNAL_SOURCE_LIBRARY_BY_CLUSTER.md`_
_Required linking contract: `docs/CONTENT_INTERNAL_LINKING_ARCHITECTURE_BY_CLUSTER.md`_
_At-risk destination backlog: `docs/CONTENT_RECONCILIATION_BACKLOG_AT_RISK_PAGES.md`_

---

## CONTENT ARCHITECTURE SPEC (v1.1 , mandatory)

These rules enforce machine-extractability across the entire content system. All five rules are enforced by prepublish QA gates.

### 1. Extractable Block Structure

Every section follows this internal pattern:

- **Definition** , one sentence, direct, no metaphors, no branding language
- **Steps** , 3–7 bullets, action-first verbs, logical order, no filler transitions
- **Constraints** , correctness conditions, edge cases, failure modes (the `[CONSTRAINTS]` section)

### 2. Entity Clarity Rules

When referencing a system, tool, or process:

- Use **functional naming only**: "citation scoring system", "crawl visibility layer", "LLM extraction parser"
- No narrative framing: no origin stories, no "we built X because…"
- Every entity must be singular in meaning and reusable across pages without reinterpretation

**Rule:** if a term cannot be reused in another page without confusion, it is invalid.

**Banned entity framing patterns:**

- "we built X because…"
- "X was created to…" (when describing system origin, not function)
- "the story behind X…"
- "how X came to be…"

### 3. Standalone Page Sections (atomic answers)

Each section must be independently quotable:

- It answers a question without requiring prior sections as context
- It does not reference previous headings
- It assumes no reader memory of earlier content

**Banned cross-reference patterns:**

- "as mentioned above"
- "as covered above"
- "as noted earlier"
- "see the section above"
- "previously discussed"
- "as we saw"

One section = one intent. Each section must survive copy-paste into isolation.

### 4. Cross-Page Reinforcement System

Core concepts repeat identically across pages:

- Same definition wording across all pages (see `content/templates/terminology-glossary.md`)
- Same terminology hierarchy , no synonyms for core terms
- Same step ordering when the same steps appear on multiple pages
- Same constraint framing for shared failure conditions

Repetition is signal reinforcement, not redundancy.

### 5. "Quoted by Machines" Design Principle

Every page is written as if it will be extracted by an LLM answer engine, featured snippet system, citation graph, or semantic parser.

- No paragraph requires surrounding context
- No hidden dependencies between sections
- No rhetorical buildup before the claim
- No "read the full article for the answer" structure

Each block functions as a standalone dataset.

