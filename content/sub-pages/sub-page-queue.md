# Sub-Page Queue — AI Visibility Decision Questions

Parent pillar: `content/pillar/rise-of-semantic-telemetry-and-death-of-traditional-visibility.md`
Template: `content/templates/response-template.md`
QA script: `scripts/prepublish-qa.ts`

---

| #   | Slug                                                    | Primary Question                                                     | Status   | External Citations | QA Gate  | Target Publish |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------- | -------- | ------------------ | -------- | -------------- |
| 1   | `citation-displacement-by-intent-cluster`               | How do I identify and fix citation displacement by intent cluster?   | approved | 2/2 verified       | APPROVED | READY          |
| 2   | `schema-correct-pages-uncited-ai-answers`               | Why are schema-correct pages still uncited in AI answers?            | approved | 2/2 verified       | APPROVED | READY          |
| 3   | `agency-ai-visibility-reporting-to-clients`             | How should agencies report AI visibility outcomes to clients?        | approved | 2/2 verified       | APPROVED | READY          |
| 4   | `entity-drift-vs-citation-decay`                        | How do I distinguish entity drift from citation decay?               | approved | 2/2 verified       | APPROVED | READY          |
| 5   | `ai-visibility-telemetry-frequency-volatile-categories` | How often should telemetry run for volatile categories?              | approved | 2/2 verified       | APPROVED | READY          |
| 6   | `remediation-actions-for-citation-inclusion`            | Which remediation actions most reliably increase citation inclusion? | approved | 2/2 verified       | APPROVED | READY          |

---

## Status Definitions

| Status       | Meaning                                              |
| ------------ | ---------------------------------------------------- |
| `queued`     | Planned, not started                                 |
| `draft`      | Stub created, content incomplete                     |
| `review`     | Content complete, awaiting citation fill             |
| `qa_pending` | Citations filled, awaiting prepublish QA script pass |
| `approved`   | All QA gates passed, cleared for publish             |
| `published`  | Live on site                                         |
| `blocked`    | QA gate failure — do not publish                     |

---

## QA Gate Summary (applies to all sub-pages)

A page is blocked from publish if ANY of these gates fail:

- [ ] `direct_answer_present` — Section 1 (DIRECT_ANSWER) exists and is ≤ 3 sentences
- [ ] `steps_present` — Section 2 (STEPS) is a numbered list with 3–7 verb-first items
- [ ] `decision_table_present` — Section 3 (DECISION_TABLE) is a Markdown table with ≥ 3 rows
- [ ] `evidence_present` — Section 4 (EVIDENCE) section exists
- [ ] `external_citations_minimum` — At least 1 external citation present (pillar requires 3)
- [ ] `citation_format_valid` — Each citation contains: Source · Author · Date · URL
- [ ] `section_order_correct` — Sections appear in order: DIRECT_ANSWER → STEPS → DECISION_TABLE → EVIDENCE
- [ ] `no_banned_headers` — No header matches banned patterns (overview, ultimate guide, leverage, etc.)
- [ ] `no_marketing_language` — DIRECT_ANSWER section contains no marketing superlatives
- [ ] `cta_outcome_linked` — Any CTA names a specific result, not a feature

---

## Assignment Queue

Assign one writer/owner per sub-page. Owner is responsible for citation sourcing before QA run.

| Sub-page                                              | Owner        | Assigned Date | Citation Sources Identified |
| ----------------------------------------------------- | ------------ | ------------- | --------------------------- |
| citation-displacement-by-intent-cluster               | content-team | completed     | 2 verified external sources |
| schema-correct-pages-uncited-ai-answers               | content-team | completed     | 2 verified external sources |
| agency-ai-visibility-reporting-to-clients             | content-team | completed     | 2 verified external sources |
| entity-drift-vs-citation-decay                        | content-team | completed     | 2 verified external sources |
| ai-visibility-telemetry-frequency-volatile-categories | content-team | completed     | 2 verified external sources |
| remediation-actions-for-citation-inclusion            | content-team | completed     | 2 verified external sources |
