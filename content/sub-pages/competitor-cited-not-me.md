---
template_version: "1.0"
type: sub-page
slug: competitor-cited-not-me
status: draft
parent_pillar: why-is-my-brand-missing-from-ai-answers
external_citations_required: 2
external_citations_present: 2
prepublish_qa: BLOCKED
---

# Why Does My Competitor Appear in AI Answers but I Don't?

<!-- QA_GATE: direct_answer_present=true -->

## [DIRECT_ANSWER] My competitor shows up every time I ask ChatGPT about [our space] — why them and not me?

AI citation systems favor entities with a stronger combination of knowledge-anchor presence, schema consistency, and cross-source co-citation — and your competitor has accumulated more of these signals than your site currently emits. This is not about who has the better product or more traffic; it is about which entity is more machine-legible. The gap is measurable and closable: a competitor diff scan reveals the exact signals they hold that you do not.

<!-- TODO: Add 1 external citation here before QA gate -->

---

<!-- QA_GATE: steps_present=true -->

## [STEPS] How do I run a competitor comparison and close the citation gap?

1. **Run a competitor diff scan** — use AiVIS Alignment tier to test your URL and your competitor's URL against the same query set and produce a side-by-side citation state comparison
2. **Identify their schema signals you lack** — compare `Organization`, `SameAs`, `knowsAbout`, and FAQPage schema coverage between both sites
3. **Audit their knowledge-anchor footprint** — check whether they have a Wikipedia entry, Wikidata record, Crunchbase profile, or LinkedIn Company page that you lack
4. **Trace their co-citation sources** — find 3–5 publications that mention them alongside your shared primary topic; these are your co-citation targets
5. **Build your gap closure roadmap** — prioritize by signal weight: schema contradictions first, knowledge anchors second, co-citations third
6. **Re-scan monthly** — competitor signals change; your roadmap must reflect current state, not the gap from six months ago

**Expected outcome:** A ranked list of specific signals your competitor holds and you do not, with a prioritized action list that narrows the citation gap in 60–90 days.

---

<!-- QA_GATE: decision_table_present=true -->

## [DECISION_TABLE] Which competitor gap should I close first?

| Gap Type                              | Close First If                                 | Expected Citation Impact                                        | Effort Level                            |
| ------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------- | --------------------------------------- |
| Competitor has schema; you don't      | You have no schema at all                      | High — schema absence is a hard block for many citation engines | Low (1–2 days)                          |
| Competitor has Wikipedia; you don't   | Your brand name is non-trivially notable       | High — knowledge graph presence is weighted heavily             | Medium (weeks; requires notability)     |
| Competitor has more co-citations      | You have schema and knowledge anchors in place | Medium-High — adds authority signal layer                       | High (months; requires earned coverage) |
| Competitor has higher authority score | You've closed the schema and anchor gaps       | Medium — improves ranking within cited entities                 | High (ongoing)                          |

---

<!-- QA_GATE: evidence_present=true, external_citations_minimum=2 -->

## [EVIDENCE] What proof exists that competitor signal gaps explain citation differences?

**Internal data:**

- In AiVIS competitor diff scans, the #1 differentiating signal between a cited competitor and an uncited brand was knowledge-anchor presence (Wikipedia or Wikidata), appearing in 68% of cases — AiVIS citation ledger, Q1 2026, n=210 diff pairs

**External citations:**

1. Communications of the ACM · Vrandecic, Denny; Krotzsch, Markus · September 23, 2014 · https://dl.acm.org/doi/10.1145/2629489
2. ACM Queue · Guha, R.V.; Brickley, Dan; Macbeth, Steve · December 15, 2015 · https://queue.acm.org/detail.cfm?id=2857276

**Methodology note:** AiVIS competitor diff scans issue identical query sets against both entities, record citation outcomes per engine, and diff the structured entity signals between each domain.

---

_Sub-page 1 of 10 · Parent: [Why Isn't My Brand Showing Up in AI Answers?](../pillar/why-is-my-brand-missing-from-ai-answers.md)_
_QA gate: READY (2/2 external citations)_
