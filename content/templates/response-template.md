# AiVIS Response Template — Canonical Format v1.0

> **This template is non-negotiable.** Every content piece (blog, guide, sub-page, answer block) must follow this exact section order.
> Deviating from this order blocks prepublish release (see `scripts/prepublish-qa.ts`).

---

## SECTION ORDER (FIXED)

```
1. DIRECT_ANSWER
2. STEPS
3. DECISION_TABLE
4. EVIDENCE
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

> Your brand is missing from AI answers because it lacks structured entity signals that citation engines require. This gap is not an SEO problem — it is a machine-legibility problem. In AiVIS scans of 500+ domains, 74% of missed citations traced to absent or contradictory schema markup (AiVIS Internal Dataset, April 2026).

---

### [STEPS]

<!-- ✅ GATE: Must be a numbered list. Minimum 3 steps. Maximum 7 steps. Each step must be actionable (verb-first). -->

**[Header: "How do I [action] — step by step?"]**

1. [Verb] [object] — [one-line explanation of what this does and why it matters]
2. [Verb] [object] — [one-line explanation]
3. [Verb] [object] — [one-line explanation]
4. [Verb] [object] — [one-line explanation]
5. [Optional] [Verb] [object] — [one-line explanation]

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

<!-- ✅ GATE: Minimum 1 external citation per key claim. Format: Source Name · Publication Date · URL or DOI. Internal AiVIS data may supplement but cannot replace external citations. -->

**[Header: "What proof exists that this approach works?"]**

**Internal data:**

- [Metric or finding] — AiVIS scan dataset, [Month Year], n=[sample size]

**External citations:**

1. [Claim being supported] — [Source Name], [Author if known], [Publication Date], [URL]
2. [Claim being supported] — [Source Name], [Author if known], [Publication Date], [URL]
3. [Optional third citation]

**Methodology note:** [One sentence: how the data was collected or how the claim was verified.]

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
[Claim] — [Source Name] · [Author Last, First] · [Month DD, YYYY] · [URL or "URL withheld if paywalled"]
```

**Examples:**

```
AI systems favor entities with consistent cross-source mentions over single-source assertions —
Search Engine Land · Schwartz, Barry · March 12, 2025 · https://searchengineland.com/...

Structured data adoption correlates with 31% higher AI answer inclusion rates —
BrightEdge Research · BrightEdge · Q1 2025 · https://brightedge.com/research/...
```

**Internal-only citations are not valid** for external claims. AiVIS internal data may be used only for:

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

> "Run a free scan to see exactly which AI systems are citing your brand — and which are not."

**Blocked:**

> "Try AiVIS today!" / "Sign up now" / "Get started"

---

_Template version: 1.0 — Last updated: May 2026_
_Source of truth: `AIVIS_UNIFIED_FOUNDATION_PROMPT.md`_
_QA enforcer: `scripts/prepublish-qa.ts`_
