## Corrections

### 1. "Simulate ChatGPT/Claude/Gemini search behavior" — partially valid

**Valid:**

- Using multiple LLM providers to generate answers from controlled prompts is useful.
- Comparing whether an entity appears, where it appears, and why it appears is a legitimate AI visibility measurement approach.

**Problem:**

A normal OpenRouter call **does not reproduce ChatGPT Search, Google AI Overviews, Perplexity, or Claude web retrieval behavior**.

An LLM API response is:

```
prompt → model → completion
```

AI search is:

```
query
 ↓
retrieval system
 ↓
ranking
 ↓
selected sources
 ↓
context injection
 ↓
LLM synthesis
 ↓
citations
```

Therefore:

A model saying:

> "AiVIS is an AI SEO tool"

does not prove ChatGPT would cite AiVIS.

Your product must label this correctly:

Bad metric:

```
LLM Mention Score
```

Better:

```
Synthetic Answer Presence Score
```

or:

```
Model Association Score
```

---

# Correct Architecture

Your system should have **three separate layers**.

## Layer 1 — Entity Understanding

Goal:

"What does the AI know about this brand?"

Input:

```
URL
HTML
schema.org
metadata
about pages
docs
press mentions
GitHub
social profiles
reviews
```

Extract:

```
{
 entity:"AiVIS",
 category:[
   "AI visibility",
   "AEO",
   "GEO"
 ],
 products:[
   "citation auditing"
 ],
 competitors:[
   "Profound",
   "Otterly.ai"
 ]
}
```

Recommended models:

- GPT-4.1/5 class models
- Claude Sonnet class
- Gemini Pro class

Use structured output.

## Layer 2 — Real-World Evidence (Retrieval + Citation Testing)

Goal:

"What real web sources would a retrieval system choose and how would they score?"

Steps:

1. Generate candidate queries from the Entity Understanding layer (intent, question, comparative, and direct-answer forms).
2. Run those queries through live retrieval systems (Bing/DDG HTML scraping, SERP APIs, site: queries) to collect the actual ranking and snippets.
3. For each retrieved page capture: URL, domain, snippet, structured data presence, and trust signals.
4. Score pages with a deterministic rubric (content clarity, structured data, prominence, trust signals).
5. Record deterministic citation evidence in the ledger (link hash, query, timestamp).

Notes:

- This stage must use real web retrieval results — do not rely solely on LLM hallucinations.
- Where SERP APIs are behind keys, gate execution by tier and fall back to scraped HTML with sanitization.

## Layer 3 — Model Synthesis / Reconciliation

Goal:

"How would a specific LLM or model onboard that evidence into an answer and would it produce a citation?"

Steps:

1. For each model path (GPT-5 mini / Sonnet / Gemini), provide the model with the retrieved pages and a strict scoring rubric and ask for a structured verdict: `would_cite: true|false`, `top_sources: [domain,...]`, `why`.
2. Parse structured model output and reconcile across models.
3. Produce conservative end-state labels:
   - `citation_confirmed` — at least one real retrieved page with the entity present and model would cite it.
   - `entity_mentioned_only` — LLM mentions the brand in a generated answer but no real retrieved source would justify a citation.
   - `uncited_gap` — neither model nor real retrieval shows the entity.

Notes:

- Call this layer "Synthetic Answer Presence" rather than implying search engine equivalence.
- Always preserve the provenance: which query, which retrieved pages, model verdicts, and ledger entry IDs.

---

## Implementation Guidance (practical)

- Always separate environments for retrieval (live HTTP queries) and model probing (LLM calls). Record both.
- Store raw retrieval results and parsed page metadata in the ledger so every claim can be traced to an exact web document and query.
- Make the scoring rubric deterministic and reproducible (publish it as code and tests).
- Use conservative reconciliation across models: require either real retrieval evidence or multiple model agreement for `citation_confirmed`.
- Label metrics clearly in UI and API (use `Synthetic Answer Presence Score` or `Model Association Score` where appropriate).

If you want, I will:

- Add this document to the repo (done).
- Search the codebase for UI metric labels like `LLM Mention Score` and update them to the preferred naming. (I can run a search and propose patches.)
- Add a short README and tests for the scoring rubric to `server/src/services/` so the rubric is executable and reproducible.

Which follow-up would you like me to perform now?

## Measurement Boundary

AiVIS does not measure guaranteed citation behavior inside proprietary AI search products.

It measures:

- entity recognition
- answer presence
- attribution patterns
- semantic association
- authority signals

Results are probabilistic, not guaranteed search placement.
