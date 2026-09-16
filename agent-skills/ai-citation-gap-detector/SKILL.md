---
name: ai-citation-gap-detector
description: >
  Detects and diagnoses why a brand, page, or piece of content is not being
  cited by AI answer engines, and identifies what competitors or unrelated
  entities are being cited instead. Maps the exact gap between current citation
  status and citation-ready state using the AiVIS Cite Ledger framework.
  Produces a ranked gap report with evidence and a remediation sequence.
  Use this skill when the user says AI is ignoring their brand, ChatGPT or
  Perplexity cites a competitor instead of them, their content doesn't appear
  in AI answers, they're invisible to answer engines, or they want to know why
  AI engines cite someone else for their topic. Trigger on "why doesn't AI
  cite me", "ChatGPT recommends a competitor", "Perplexity ignores my brand",
  "invisible to AI", "citation gap", or "competitor is cited instead of me".
---

# AI Citation Gap Detector

Maps the exact structural and content gaps preventing AI citation and identifies
what is being cited in the brand's place.

## Gap taxonomy

There are five gap types. Identify which ones apply before recommending fixes:

### Gap Type 1: Entity gap

AI engines don't know the brand is a distinct, real-world entity.
**Signals:** No Knowledge Panel, no Wikidata entry, no sameAs profiles,
brand name shared with another entity.
**Impact:** Brand is absent from all AI answers, even branded queries.

### Gap Type 2: Extraction gap

AI engines can reach the page but can't extract usable content.
**Signals:** Low AI Readability score, no direct answer blocks, content is
promotional not factual, long paragraphs with no extractable claim units.
**Impact:** Page is crawled but never quoted in generated answers.

### Gap Type 3: Trust gap

AI engines deprioritize the page due to missing trust signals.
**Signals:** No schema, no methodology page, no internal links to privacy/terms,
no external citations, no dateModified.
**Impact:** Page is deprioritized on contested or consequential queries.

### Gap Type 4: Competition gap

A competitor has stronger signals on the same topic.
**Signals:** Competitor has FAQPage schema, higher content depth, more
external citations, older domain, Knowledge Panel.
**Impact:** Competitor cited instead, even if client's content is better quality.

### Gap Type 5: Disambiguation gap

AI engines confuse the brand with another entity.
**Signals:** Brand name is a common word, another company with same name exists,
schema missing alternateName and sameAs, no Wikidata entry.
**Impact:** Wrong entity cited, wrong description, wrong URL returned.

## Detection protocol

Run these in order. Stop at the first confirmed gap and document before continuing.

### Step 1: Entity presence check

Query each engine: "What is [brand name]? What do they do?"

- Confirmed: correct description + URL returned
- Misattributed: another entity's info returned
- Absent: engine has no confident answer

### Step 2: Topic citation check

Query each engine: "[brand's primary topic] [tool/platform/service]"

- Document what is cited instead
- Note whether competitor has stronger structural signals

### Step 3: Structural gap scan

Check target page for:

- [ ] H1 present and entity-specific
- [ ] JSON-LD with Organization or SoftwareApplication
- [ ] Speakable schema pointing to definition block
- [ ] Direct answer blocks (FAQ-style)
- [ ] Internal links to trust pages
- [ ] dateModified in schema
- [ ] llms.txt present
- [ ] Markdown negotiation passing

### Step 4: Competitor signal comparison

| Signal              | Client | Competitor A | Competitor B |
| ------------------- | ------ | ------------ | ------------ |
| Schema present      |        |              |              |
| Knowledge Panel     |        |              |              |
| Wikidata entry      |        |              |              |
| Domain age          |        |              |              |
| FAQPage schema      |        |              |              |
| Content depth score |        |              |              |
| External citations  |        |              |              |

## Gap report output format

```
## AI Citation Gap Report, [Brand Name]

**Primary gap type:** [Entity / Extraction / Trust / Competition / Disambiguation]
**Current citation status:**
- ChatGPT: [confirmed / misattributed / absent]
- Perplexity: [confirmed / misattributed / absent]
- Gemini: [confirmed / misattributed / absent]

**What/Whom is being cited instead:** [Name, URL, why they have stronger signals]

### Gap evidence
[For each gap type detected, specific evidence from page or schema]

### Remediation sequence
[Ordered by estimated citation impact, not implementation complexity]

1. [Highest-impact fix, with specific implementation instruction]
2. ...

### Estimated timeline to citation
[Based on gap severity: days / weeks / months]
```

## Remediation priority matrix

| Gap type           | Priority             | Typical fix time               |
| ------------------ | -------------------- | ------------------------------ |
| Disambiguation gap | Critical, fix first  | 1–3 days                       |
| Entity gap         | Critical, fix second | 3–7 days (Wikidata takes time) |
| Trust gap          | High                 | 1–2 days                       |
| Extraction gap     | High                 | 3–7 days (content rewrite)     |
| Competition gap    | Medium               | Ongoing, build content moat    |

## Competition gap remediation

When a competitor is consistently cited instead, the fix is not to copy them,
it is to outflank them on a specific signal they lack:

1. Check if competitor has FAQPage schema, if not, add it to client site first
2. Check competitor content depth, if thin, expand client's content significantly
3. Check competitor's Wikidata entry, if absent, create one for client
4. Find competitor's weakest dimension (usually AI Readability or schema quality)
5. Make client's page the definitively stronger signal on that specific dimension

## Output format

Always produce:

1. Gap type classification with evidence
2. Citation status per engine
3. What is being cited instead and why
4. Prioritized remediation sequence
5. Estimated timeline to first citation improvement
