# Sub-Page Queue — AI Visibility Decision Questions

Parent pillar: `content/pillar/why-is-my-brand-missing-from-ai-answers.md`
Template: `content/templates/response-template.md`
QA script: `scripts/prepublish-qa.ts`

---

| #   | Slug                             | Primary Question                                                 | Status | External Citations | QA Gate | Target Publish |
| --- | -------------------------------- | ---------------------------------------------------------------- | ------ | ------------------ | ------- | -------------- |
| 1   | `competitor-cited-not-me`        | Why does my competitor appear in AI answers but I don't?         | draft  | 0/2 required       | BLOCKED | —              |
| 2   | `schema-fix-citation-impact`     | Does fixing schema markup actually change AI citations?          | draft  | 0/2 required       | BLOCKED | —              |
| 3   | `how-long-citation-lag`          | How long does it take for AI systems to pick up a change I made? | draft  | 0/2 required       | BLOCKED | —              |
| 4   | `ai-visibility-vs-seo`           | What's the difference between AI visibility and SEO?             | draft  | 0/3 required       | BLOCKED | —              |
| 5   | `is-aivis-score-accurate`        | Is my AI visibility score actually accurate?                     | draft  | 0/2 required       | BLOCKED | —              |
| 6   | `which-ai-systems-matter`        | Which AI systems matter most for my industry?                    | draft  | 0/2 required       | BLOCKED | —              |
| 7   | `entity-clarity-score-explained` | What does "entity clarity score" mean and why should I care?     | draft  | 0/2 required       | BLOCKED | —              |
| 8   | `no-backlinks-ai-citation`       | Can a brand with no backlinks still appear in AI answers?        | draft  | 0/2 required       | BLOCKED | —              |
| 9   | `rebrand-ai-visibility-impact`   | What happens to my AI visibility if I rebrand or change my URL?  | draft  | 0/2 required       | BLOCKED | —              |
| 10  | `wrong-ai-answer-detection`      | How do I know if an AI answer about my brand is wrong?           | draft  | 0/2 required       | BLOCKED | —              |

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

| Sub-page                       | Owner | Assigned Date | Citation Sources Identified |
| ------------------------------ | ----- | ------------- | --------------------------- |
| competitor-cited-not-me        | —     | —             | —                           |
| schema-fix-citation-impact     | —     | —             | —                           |
| how-long-citation-lag          | —     | —             | —                           |
| ai-visibility-vs-seo           | —     | —             | —                           |
| is-aivis-score-accurate        | —     | —             | —                           |
| which-ai-systems-matter        | —     | —             | —                           |
| entity-clarity-score-explained | —     | —             | —                           |
| no-backlinks-ai-citation       | —     | —             | —                           |
| rebrand-ai-visibility-impact   | —     | —             | —                           |
| wrong-ai-answer-detection      | —     | —             | —                           |
