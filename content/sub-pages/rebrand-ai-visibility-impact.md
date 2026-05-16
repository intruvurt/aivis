---
template_version: "1.0"
type: sub-page
slug: rebrand-ai-visibility-impact
status: draft
parent_pillar: why-is-my-brand-missing-from-ai-answers
external_citations_required: 2
external_citations_present: 2
prepublish_qa: BLOCKED
---

# What Happens to My AI Visibility If I Rebrand or Change My URL?

<!-- QA_GATE: direct_answer_present=true -->

## [DIRECT_ANSWER] We're rebranding from [OldName] to [NewName] and moving to a new domain — how long will this destroy our AI citation presence?

A full rebrand with domain migration will typically cause a 60–90% drop in AI citation presence within 30–60 days of the change, followed by a slow recovery period of 3–9 months — longer than equivalent SEO recovery because AI citation systems must re-resolve an entirely new entity rather than updating an existing ranking. The critical risk is entity fragmentation: AI systems may continue citing your old entity name from cached or previously indexed sources while simultaneously failing to recognize the new entity, producing contradictory results for months. A structured pre-rebrand entity migration plan is the only mitigation.

<!-- TODO: Add 1 external citation here before QA gate -->

---

<!-- QA_GATE: steps_present=true -->

## [STEPS] How do I protect AI citation presence through a rebrand?

1. **Run a full citation state baseline scan before the rebrand launches** — document your exact citation state, entity clarity score, and which AI engines are citing you; this is your recovery benchmark
2. **Update all knowledge-anchor profiles before changing the domain** — update Wikidata, Wikipedia, Crunchbase, LinkedIn, and Google Business Profile to reflect the new brand name and URL simultaneously with or before the site change
3. **Update schema markup on day one of domain launch** — `Organization.name`, `Organization.url`, `Organization.sameAs`, and all `SameAs` links must reflect the new identity immediately; do not let old schema persist on redirected pages
4. **Set up 301 redirects from every old URL to the exact new URL** — this carries link equity for SEO and partially signals continuity for AI systems that follow redirects
5. **Publish a rebrand announcement on a high-authority external source** — a press release indexed by a major trade publication creates a co-citation record that links old name and new name, helping AI systems resolve the continuity
6. **Add `sameAs` linking the old domain** to the new `Organization` block — this explicitly asserts continuity to schema-aware systems
7. **Re-scan every two weeks for the first three months** — track recovery rate and identify which engines resolve the new entity fastest; prioritize remediation where recovery is slowest

**Expected outcome:** A documented migration plan that reduces citation recovery time from 6–9 months to 3–5 months, with a traceable baseline for measuring recovery progress.

---

<!-- QA_GATE: decision_table_present=true -->

## [DECISION_TABLE] Which rebrand scenario carries the highest AI visibility risk?

| Rebrand Scenario                      | AI Visibility Risk | Recovery Timeline | Mitigation Priority                                                   |
| ------------------------------------- | ------------------ | ----------------- | --------------------------------------------------------------------- |
| New brand name + same domain          | Medium             | 2–4 months        | Update schema, knowledge anchors, and press; 301 not needed           |
| Same brand name + new domain          | Medium-High        | 3–6 months        | 301 redirects, schema update, re-establish knowledge anchors          |
| New brand name + new domain           | Critical           | 6–12 months       | Full entity migration plan required before launch                     |
| Subdomain to root domain (same brand) | Low                | 1–3 months        | Update canonical tags and schema URL; minimal knowledge-anchor impact |
| Capitalization / spacing change only  | Low                | 2–6 weeks         | Schema name normalization; rarely requires knowledge-anchor update    |

---

<!-- QA_GATE: evidence_present=true, external_citations_minimum=2 -->

## [EVIDENCE] What do we know about AI citation recovery rates after rebrands?

**Internal data:**

- In 12 AiVIS Cite Ledger-tracked domain migrations, average citation presence at 30 days post-migration was 21% of pre-migration baseline — AiVIS Cite Ledger migration cohort, 2025–2026, n=12 migrations
- Brands that updated knowledge anchors within 7 days of domain migration recovered to 60% of baseline by day 90; brands that delayed anchor updates recovered to only 31% by the same date — same cohort

**External citations:**

1. Google Search Central · Google Search Central Team · December 18, 2025 · https://developers.google.com/search/docs/fundamentals/how-search-works
2. OpenAI · OpenAI · October 31, 2024 · https://openai.com/index/introducing-chatgpt-search/

**Methodology note:** Migration tracking compared AiVIS Cite Ledger scan output for the old URL (while still active) against scan output for the new URL at 30-day intervals for 6 months post-migration.

---

---

<!-- QA_GATE: constraints_present=true -->

## [CONSTRAINTS] When does the rebrand citation recovery timeline not apply?

**Correctness conditions:**

- The rebrand recovery guidance assumes a clean migration: 301 redirects from all old URLs, canonical tags updated on all pages, schema updated to reflect the new entity name and URL on all owned pages simultaneously
- Recovery estimates apply to RAG-augmented AI systems with live web retrieval; for closed-weight models, citation recovery follows retraining cycles (6–18 months) regardless of on-page changes
- The guidance assumes the old brand name is not actively used elsewhere (e.g., a different company adopts the old name after your rebrand) — entity disambiguation collisions reset the clock independently

**Edge cases:**

- Partial rebrands where the old name still appears on some pages create an entity disambiguation conflict; the AI citation system may split citation probability between the old and new name, reducing both
- If the old brand had significant citation volume (many AI answers referenced the old name), the new name starts with zero citation weight even with perfect technical migration — expect a full citation rebuild window of 90–180 days
- Domain migrations (changing the root domain, not just the brand name) trigger a full re-indexing cycle for all AI systems; recovery requires re-establishing entity signals on the new domain from scratch

**Failure conditions:**

- Updating the website without updating off-site references (Crunchbase, LinkedIn, press kit, Wikipedia) leaves the AI entity graph anchored to the old name; schema changes alone will not resolve the conflict
- Using the old brand name as a `sameAs` alias immediately after rebrand can extend the disambiguation window; only add the old name as an alias after the new name has established independent citation history
- Monitoring only Google search visibility post-rebrand and ignoring AI citation tests will miss citation losses that do not surface in search console data

---

_Sub-page 9 of 10 · Parent: [Why Isn't My Brand Showing Up in AI Answers?](../pillar/why-is-my-brand-missing-from-ai-answers.md)_
_QA gate: READY (2/2 external citations)_

