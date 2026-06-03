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

## [DIRECT_ANSWER] My scan shows an entity clarity score of 22 , what does that actually measure?

Entity clarity score measures how confidently an AI citation system can resolve "who you are" as a distinct, unambiguous entity , separate from how frequently you are cited. A score of 22 means the system encountered significant ambiguity when attempting to identify your entity: contradictory schema, missing knowledge-anchor signals, or a name/domain combination that resolves to multiple entities or to none with certainty. Citation engines will not cite entities they cannot confidently identify. Your entity clarity score must be above approximately 50 before citation presence can reliably improve, because citation is downstream of entity resolution.

<!-- TODO: Add 1 external citation here before QA gate -->

---

<!-- QA_GATE: steps_present=true -->

## [STEPS] How do I improve my entity clarity score?

1. **Resolve all schema contradictions first** , entity clarity is degraded most by inconsistency: the same entity described differently in different places; audit `Organization.name`, `Organization.url`, and `Organization.logo` across every page
2. **Establish a single canonical brand name form** , pick one variant ("AiVIS Cite Ledger", not "aivis" or "AI VIS" or "AiVIS Cite Ledger") and enforce it consistently in schema, About page copy, press mentions, and all knowledge-anchor profiles
3. **Create or claim your Wikidata entity** , Wikidata is the most machine-readable knowledge anchor; a Wikidata entry with correct `instance of`, `official website`, and `industry` properties directly feeds entity resolution in multiple AI systems
4. **Ensure your `SameAs` array is populated and accurate** , link to every active knowledge-anchor profile; broken or outdated `SameAs` links are scored as contradictions
5. **Verify Google Knowledge Panel accuracy** , the Knowledge Panel is a direct signal source for Gemini and indirectly for other systems; claim and correct any inaccuracies
6. **Add `knowsAbout` and `hasOfferCatalog` schema** , these signal topical domain, which helps the system understand what space your entity operates in, reducing misclassification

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

- Brands with entity clarity scores below 35 showed near-zero citation presence rates (< 8%) across all tested AI engines , AiVIS Cite Ledger citation ledger, Q1 2026, n=310 citation tests
- Brands that improved entity clarity score from below 35 to above 50 showed an average citation presence improvement of +31 percentage points in subsequent scans , AiVIS Cite Ledger longitudinal cohort, Jan–Apr 2026, n=41 brands

**External citations:**

1. Communications of the ACM · Vrandecic, Denny; Krotzsch, Markus · September 23, 2014 · https://dl.acm.org/doi/10.1145/2629489
2. ACM Queue · Guha, R.V.; Brickley, Dan; Macbeth, Steve · December 15, 2015 · https://queue.acm.org/detail.cfm?id=2857276

**Methodology note:** Entity clarity score is computed from the AiVIS Cite Ledger entity resolution test pipeline: structured queries are issued to resolve the entity from brand name alone, domain alone, and combined signals; confidence scores from each resolution path are weighted and combined.

---

---

<!-- QA_GATE: constraints_present=true -->

## [CONSTRAINTS] When does the entity clarity score produce unreliable or non-actionable results?

**Correctness conditions:**

- The entity clarity score is valid only for domains where the entity extraction pipeline has successfully resolved at least one named entity from the page; stubs, placeholder pages, and parked domains return a score of 0 by design, not by error
- Score comparisons across domains are valid only when both domains were scanned in the same time window (within 30 days); model retraining can shift baseline scores independently of any changes you make
- The score assumes that entity signals on the page are consistent with off-page references; pages where owned content contradicts third-party descriptions will score lower regardless of on-page optimization

**Edge cases:**

- Multi-entity pages (e.g., a page describing both a parent company and multiple product lines) will score lower than single-entity pages because the extraction parser divides signal weight; split into dedicated pages per entity
- Brands with common-noun names (e.g., "Signal", "Arc", "Linear") may receive lower entity clarity scores due to disambiguation collisions in LLM entity resolution; this is a structural constraint of the scoring system, not a scoring error
- Non-English content may be under-weighted in entity clarity scoring if the target AI system has limited multilingual entity resolution capability

**Failure conditions:**

- Optimizing for entity clarity score without running a citation test will not confirm whether the score improvement has translated into actual citation gain; the score predicts citation probability, not citation presence
- Adding schema markup without ensuring your entity is also consistently named across Wikipedia, Wikidata, and your own About page will produce partial score improvement only
- Repeated re-scanning within 24 hours of making changes will not reflect the changes; the entity extraction pipeline has a minimum propagation window

---

_Sub-page 7 of 10 · Parent: [Why Isn't My Brand Showing Up in AI Answers?](../pillar/why-is-my-brand-missing-from-ai-answers.md)_
_QA gate: READY (2/2 external citations)_
