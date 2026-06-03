# AiVIS Cite Ledger Canonical Terminology Glossary

> **Source of truth for cross-page terminology.**
> All sub-pages and pillar pages must use these exact definitions verbatim.
> Do not paraphrase, synonym-substitute, or reframe these terms.
> If a term needs updating, update this file first , then propagate to all pages.

_Version: 1.0 , Last updated: May 2026_
_Enforced by: `content/templates/response-template.md` Architecture Rule 4_

---

## Core System Terms

### citation scoring system

**Definition:** A measurement pipeline that issues structured queries to AI answer engines and records whether a named entity appears in the response, producing a numeric probability score per entity per query per system.

**Functional name:** citation scoring system
**Banned synonyms:** "AI score tool", "visibility meter", "AI ranking tracker"

---

### crawl visibility layer

**Definition:** The set of HTTP, robots.txt, sitemap, and rendering conditions that determine whether an AI system's retrieval crawler can access and process a URL.

**Functional name:** crawl visibility layer
**Banned synonyms:** "crawlability", "technical SEO layer", "indexability layer" _(when used in AI context)_

---

### LLM extraction parser

**Definition:** The component within a retrieval-augmented generation system that identifies, segments, and scores candidate text blocks from crawled pages for inclusion in a generated answer.

**Functional name:** LLM extraction parser
**Banned synonyms:** "AI reader", "content scraper", "snippet extractor"

---

### entity clarity score

**Definition:** A numeric signal (0–100) representing how consistently and unambiguously a named entity is described across all sources the citation scoring system has indexed for that domain.

**Functional name:** entity clarity score
**Banned synonyms:** "brand clarity", "AI identity score", "visibility clarity rating"

---

### citation lag

**Definition:** The elapsed time between deploying a structural change (schema, content, entity signal) and the first recorded citation of that change in a live AI answer engine.

**Functional name:** citation lag
**Banned synonyms:** "update delay", "AI pickup time", "indexing latency" _(when specifically describing AI citation delay)_

---

### citation ledger

**Definition:** An immutable record of all citation test results, keyed by scan ID, query, entity, and AI system, from which visibility scores and authority aggregates are derived.

**Functional name:** citation ledger
**Banned synonyms:** "citation history", "scan log", "AI test record"

---

### entity disambiguation

**Definition:** The process by which an AI system resolves whether a named string refers to a specific unique entity versus a common noun, another entity with a similar name, or an ambiguous reference.

**Functional name:** entity disambiguation
**Banned synonyms:** "brand disambiguation", "name resolution", "entity matching"

---

### AI citation gap

**Definition:** The delta between a domain's citation probability score and the citation probability score of the highest-cited competitor for the same query set.

**Functional name:** AI citation gap
**Banned synonyms:** "visibility gap", "citation deficit", "AI presence gap"

---

### retrieval-augmented generation system

**Definition:** An AI answer engine that combines a trained language model with a live web retrieval step, using retrieved documents as input context before generating an answer.

**Functional name:** retrieval-augmented generation system (RAG system)
**Banned synonyms:** "AI search", "smart search AI", "answer engine" _(use "RAG system" for technical specificity)_

---

### structured entity signal

**Definition:** Any on-page or off-page machine-readable indicator of entity identity, including JSON-LD schema markup, Wikidata entries, knowledge graph nodes, and consistent entity name/description co-occurrence across indexed sources.

**Functional name:** structured entity signal
**Banned synonyms:** "SEO signal", "schema signal", "AI optimization signal" _(use the full term for precision)_

---

## Cross-Page Consistency Rules

1. **Use the functional name only** , never a synonym
2. **Paste the exact definition** when first introducing a term on a new page
3. **Do not add qualifiers** that change meaning (e.g., "real-time citation scoring system" , invalid; "advanced entity clarity score" , invalid)
4. **Abbreviations** , only `RAG system` is an approved abbreviation (for retrieval-augmented generation system); all other terms are written in full
5. **Updates** , any definition change must be versioned here first, then propagated across all pages before release

---

## Step Ordering Consistency

For steps that appear on multiple pages, use this canonical ordering:

### Schema deployment sequence (all pages)

1. Audit current schema for errors and contradictions
2. Add or correct `Organization` schema with `name`, `url`, `description`, `sameAs`
3. Add `FAQPage` schema to all Q&A sections
4. Validate with Google Rich Results Test
5. Deploy to production
6. Submit updated sitemap to Google Search Console
7. Run citation test no sooner than 30 days post-deployment

### Citation test sequence (all pages)

1. Define target query set (minimum 5 queries per entity)
2. Select target AI systems to test (minimum: ChatGPT, Perplexity, Gemini)
3. Issue queries and record raw response text
4. Score each response: cited / uncited / partial
5. Log results to citation ledger with timestamp and scan ID
6. Compare against baseline scan to measure delta

---

_This glossary is not published externally. It is a production consistency control document._

