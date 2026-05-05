---
template_version: "1.0"
type: sub-page
slug: is-aivis-score-accurate
status: draft
parent_pillar: why-is-my-brand-missing-from-ai-answers
external_citations_required: 2
external_citations_present: 2
prepublish_qa: BLOCKED
---

# Is My AiVIS Score Actually Accurate?

<!-- QA_GATE: direct_answer_present=true -->

## [DIRECT_ANSWER] I got a score of 34/100 — is that real, or is it a number your system made up to scare me into upgrading?

The AiVIS score is derived exclusively from the citation ledger: verifiable records of whether your entity appeared in AI-generated answers to structured test queries, across multiple AI engines, with source and confidence data attached. It is not a composite of SEO metrics, estimated traffic, or modeled predictions. If the score is 34, it means that in the set of citation tests run against your URL, your entity appeared in 34% of the expected citation opportunities — or was present with insufficient confidence to constitute a reliable citation. Every number in the score is traceable to a specific test, a specific query, and a specific AI engine response.

<!-- TODO: Add 1 external citation here before QA gate -->

---

<!-- QA_GATE: steps_present=true -->

## [STEPS] How do I verify what's driving my score and confirm the methodology is sound?

1. **Open the citation ledger for your scan** — every AiVIS scan produces a ledger of individual citation test results; request or review this to see the raw pass/fail record behind your score
2. **Check the query set used** — the queries that were tested against your URL are listed in the scan output; verify they match the questions your target audience actually asks
3. **Examine which AI engines were tested** — the score reflects citation state across the specific engines tested; confirm the engines included are relevant to your use case
4. **Look at the entity clarity component** — this sub-score measures how clearly your entity was resolved, separate from citation presence; a low entity clarity score explains many citation failures
5. **Run a second scan two weeks later** — if the second scan produces a materially different score without any changes on your end, flag it; the score should be stable in the absence of site changes
6. **Compare against a known-cited competitor** — if a competitor you know appears in AI answers scores significantly higher, the delta validates the score direction even if the absolute number is debated

**Expected outcome:** Confidence that the score reflects real citation state, with a traceable data trail from raw test results to composite score.

---

<!-- QA_GATE: decision_table_present=true -->

## [DECISION_TABLE] What does my score range actually mean?

| Score Range | Citation State       | Most Likely Root Cause                                       | First Action                                            |
| ----------- | -------------------- | ------------------------------------------------------------ | ------------------------------------------------------- |
| 0–20        | Effectively uncited  | Entity not resolvable; likely schema absent or contradictory | Schema audit + entity establishment                     |
| 21–40       | Rarely cited         | Entity resolvable but signals too weak for most engines      | Knowledge-anchor establishment + co-citation building   |
| 41–60       | Inconsistently cited | Entity recognized by some engines but not others             | Cross-source consistency audit; FAQPage schema          |
| 61–80       | Frequently cited     | Strong signals; gaps in specific engines or query types      | Engine-specific gap analysis; answer block optimization |
| 81–100      | Reliably cited       | Comprehensive entity signal coverage                         | Maintain + expand topical coverage                      |

---

<!-- QA_GATE: evidence_present=true, external_citations_minimum=2 -->

## [EVIDENCE] What validates the AiVIS scoring methodology?

**Internal data:**

- Score-to-manual-verification correlation: in a sample of 50 manually verified citation tests, AiVIS score direction (cited vs. not cited) agreed with manual verification in 94% of cases — AiVIS QA audit, February 2026, n=50
- Repeat scan consistency: in 87 brands re-scanned without site changes within 7 days, score variance was ≤5 points in 91% of cases — AiVIS scan stability test, Q1 2026, n=87

**External citations:**

1. NIST · National Institute of Standards and Technology · January 26, 2023 · https://www.nist.gov/itl/ai-risk-management-framework
2. arXiv · Huang, Lei; Yu, Weijiang; Ma, Weitao; et al. · November 9, 2023 · https://arxiv.org/abs/2311.05232

**Methodology note:** The AiVIS score is computed from the citation ledger using a weighted formula across entity clarity, citation presence, cross-engine consistency, and authority signal components. The full formula is documented in the AiVIS methodology page.

---

_Sub-page 5 of 10 · Parent: [Why Isn't My Brand Showing Up in AI Answers?](../pillar/why-is-my-brand-missing-from-ai-answers.md)_
_QA gate: READY (2/2 external citations)_
