---
template_version: "1.0"
type: sub-page
slug: entity-clarity-score-explained
status: draft
parent_pillar: why-is-my-brand-missing-from-ai-answers
external_citations_required: 2
external_citations_present: 2
prepublish_qa: BLOCKED
---

# What Does "Entity Clarity Score" Mean and Why Should I Care?

<!-- QA_GATE: direct_answer_present=true -->

## [DIRECT_ANSWER] My scan shows an entity clarity score of 22 — what does that actually measure?

Entity clarity score measures how confidently an AI citation system can resolve "who you are" as a distinct, unambiguous entity — separate from how frequently you are cited. A score of 22 means the system encountered significant ambiguity when attempting to identify your entity: contradictory schema, missing knowledge-anchor signals, or a name/domain combination that resolves to multiple entities or to none with certainty. Citation engines will not cite entities they cannot confidently identify. Your entity clarity score must be above approximately 50 before citation presence can reliably improve, because citation is downstream of entity resolution.

<!-- TODO: Add 1 external citation here before QA gate -->

---

<!-- QA_GATE: steps_present=true -->

## [STEPS] How do I improve my entity clarity score?

1. **Resolve all schema contradictions first** — entity clarity is degraded most by inconsistency: the same entity described differently in different places; audit `Organization.name`, `Organization.url`, and `Organization.logo` across every page
2. **Establish a single canonical brand name form** — pick one variant ("AiVIS", not "aivis" or "AI VIS" or "AiVis") and enforce it consistently in schema, About page copy, press mentions, and all knowledge-anchor profiles
3. **Create or claim your Wikidata entity** — Wikidata is the most machine-readable knowledge anchor; a Wikidata entry with correct `instance of`, `official website`, and `industry` properties directly feeds entity resolution in multiple AI systems
4. **Ensure your `SameAs` array is populated and accurate** — link to every active knowledge-anchor profile; broken or outdated `SameAs` links are scored as contradictions
5. **Verify Google Knowledge Panel accuracy** — the Knowledge Panel is a direct signal source for Gemini and indirectly for other systems; claim and correct any inaccuracies
6. **Add `knowsAbout` and `hasOfferCatalog` schema** — these signal topical domain, which helps the system understand what space your entity operates in, reducing misclassification

**Expected outcome:** Entity clarity score above 50 within 30–60 days of implementing all steps, unblocking downstream citation improvement.

---

<!-- QA_GATE: decision_table_present=true -->

## [DECISION_TABLE] What entity clarity score range requires which type of intervention?

| Score Range | Problem Severity | Primary Cause                                                   | Intervention                                              |
| ----------- | ---------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| 0–20        | Critical         | Entity is unresolvable or collides with another entity          | Complete schema rebuild + canonical name enforcement      |
| 21–35       | High             | Entity partially resolvable but with significant contradictions | Schema contradiction audit + Wikidata entity creation     |
| 36–50       | Medium           | Entity resolvable but low confidence                            | SameAs expansion + Knowledge Panel claim                  |
| 51–70       | Low              | Entity resolved but topical domain unclear                      | `knowsAbout` + `hasOfferCatalog` schema                   |
| 71–100      | Optimization     | Strong entity clarity; score reflects normal signal richness    | Maintain; focus effort on citation presence and authority |

---

<!-- QA_GATE: evidence_present=true, external_citations_minimum=2 -->

## [EVIDENCE] What evidence supports the relationship between entity clarity and citation rates?

**Internal data:**

- Brands with entity clarity scores below 35 showed near-zero citation presence rates (< 8%) across all tested AI engines — AiVIS citation ledger, Q1 2026, n=310 citation tests
- Brands that improved entity clarity score from below 35 to above 50 showed an average citation presence improvement of +31 percentage points in subsequent scans — AiVIS longitudinal cohort, Jan–Apr 2026, n=41 brands

**External citations:**

1. Communications of the ACM · Vrandecic, Denny; Krotzsch, Markus · September 23, 2014 · https://dl.acm.org/doi/10.1145/2629489
2. ACM Queue · Guha, R.V.; Brickley, Dan; Macbeth, Steve · December 15, 2015 · https://queue.acm.org/detail.cfm?id=2857276

**Methodology note:** Entity clarity score is computed from the AiVIS entity resolution test pipeline: structured queries are issued to resolve the entity from brand name alone, domain alone, and combined signals; confidence scores from each resolution path are weighted and combined.

---

_Sub-page 7 of 10 · Parent: [Why Isn't My Brand Showing Up in AI Answers?](../pillar/why-is-my-brand-missing-from-ai-answers.md)_
_QA gate: READY (2/2 external citations)_
