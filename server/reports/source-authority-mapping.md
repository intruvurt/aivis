# Source Authority Mapping — AiVIS Cite Ledger

**Date:** 2026-08-10
**Method:** Static analysis of `server/src/services/` — every claim below is traced to a specific file and line. No aspirational features.

---

## 1. The Four Layers, As Actually Implemented

The strategic model (Wikidata = existence, Reddit = perception, docs = explanation, citations = trust) maps to four distinct code paths in AiVIS. Each is real and wired.

| Layer                | Question it answers               | Primary implementation                                                                | Status         |
| -------------------- | --------------------------------- | ------------------------------------------------------------------------------------- | -------------- |
| **Entity Layer**     | "Does AI know this exists?"       | `externalEntityLinkingService.ts`, `answerPresenceService.ts`, `entityFingerprint.ts` | ✅ Implemented |
| **Authority Layer**  | "Does AI trust this as a source?" | `mentionTracker.ts` `SOURCE_AUTHORITY_WEIGHT`, `mentionJuiceService.ts`               | ✅ Implemented |
| **Experience Layer** | "Do humans validate this?"        | `mentionTracker.ts` (Reddit/HN/forums), `platformDirectSearch.ts`                     | ✅ Implemented |
| **Citation Layer**   | "Does AI recommend this?"         | `citationTester.ts`, `wikipediaSearch.ts`, `citationVerifier.ts`                      | ✅ Implemented |

---

## 2. Source Authority Weights (Canonical)

Defined in **`server/src/services/mentionTracker.ts`** (lines 58–105) and mirrored in **`aivisCitationCoreV2.ts`** (lines 57–75) and **`mentionJuiceService.ts`** (lines 66–90).

### Tier 1 — Entity Authority (weight ≥ 0.85)

| Source      | Weight | Implementation                                              |
| ----------- | ------ | ----------------------------------------------------------- |
| Wikipedia   | 1.0    | `wikipedia_api` — MediaWiki API (`scanWikipedia`, line 661) |
| Reddit      | 0.85   | `reddit_api` — Reddit JSON search (`scanReddit`, line 381)  |
| G2          | 0.85   | `bing_web` dork                                             |
| Crunchbase  | 0.85   | `bing_web` dork                                             |
| HuggingFace | 0.85   | `bing_web` dork                                             |

### Tier 2 — Technical Authority (weight 0.70–0.80)

| Source             | Weight | Implementation                                        |
| ------------------ | ------ | ----------------------------------------------------- |
| Hacker News        | 0.80   | `hn_api` — Algolia (`scanHackerNews`, line 405)       |
| Stack Overflow     | 0.80   | `bing_web` dork (`scanStackOverflow`, line 632)       |
| GitHub             | 0.75   | `github_search` — GitHub API (`scanGitHub`, line 550) |
| GitHub Discussions | 0.72   | `github_search` (`scanGitHubDiscussions`, line 928)   |
| Google News        | 0.70   | `google_news_rss`                                     |
| StackShare         | 0.70   | `bing_web` dork                                       |
| GetApp             | 0.70   | `bing_web` dork                                       |

### Tier 3 — Reputation Signals (weight 0.45–0.65)

| Source        | Weight | Implementation    |
| ------------- | ------ | ----------------- |
| Product Hunt  | 0.65   | `producthunt_web` |
| Quora         | 0.60   | `bing_web` dork   |
| Dev.to        | 0.55   | `devto_api`       |
| Medium        | 0.50   | `bing_web` dork   |
| YouTube       | 0.50   | `bing_web` dork   |
| Indie Hackers | 0.50   | `bing_web` dork   |
| Lobsters      | 0.45   | `lobsters_web`    |

### Tier 4 — Weak Signals (weight < 0.45)

| Source    | Weight | Implementation  |
| --------- | ------ | --------------- |
| Bluesky   | 0.35   | `bluesky_api`   |
| Twitter/X | 0.30   | `bing_web` dork |
| Mastodon  | 0.25   | `mastodon_api`  |
| Lemmy     | 0.20   | `lemmy_api`     |
| Web dork  | 0.12   | `web_search`    |
| Bing dork | 0.12   | `bing_web`      |

**Default weight for unmapped sources:** 0.2 (`DEFAULT_SOURCE_AUTHORITY_WEIGHT`, line 107).

---

## 3. Entity Layer — Wikidata / Wikipedia / Knowledge Graph

### What's implemented

- **`externalEntityLinkingService.ts`** — Links entities to external knowledge graphs. Free sources: `wikidata`, `wikipedia`, `github`, `npm`, `pypi`, `opencorporates`, `ror`. Key-gated: `google_kg` (needs `GOOGLE_KG_KEY`). Rate-limited per source (lines 47–60).
- **`answerPresenceService.ts`** — Extracts `sameAs` from JSON-LD, detects `wikipediaUrl` and `wikidataUrl` (lines 1143–1171). `wikipedia.org` is a high-confidence signal (line 465).
- **`entityFingerprint.ts`** — Persists `wikidata_id`, `google_kg_id`, `schema_org_id` (lines 44, 100–114).
- **`audit/grounding/entityClarity.ts`** — Scores entity clarity; `sameAs` including a Wikidata anchor is worth 20 points (line 52).
- **`audit/modelCitationProfiles.ts`** — `same_as_links` weight 16 (line 68), 10 (line 106).

### The "existence" question

The code answers "Does AI know this exists?" via:

1. `searchWikidata()` — Wikidata API entity lookup (line 113)
2. `searchWikipedia()` — MediaWiki API page search (line 136)
3. `checkWikipediaPresence()` — `wikipediaSearch.ts` (line 21)
4. `sameAs` extraction from page JSON-LD

### What's NOT implemented

- **No Wikidata entity creation** — the service _searches_ Wikidata, it does not create/claim items.
- **No Wikipedia page creation** — same limitation.

---

## 4. Experience Layer — Reddit / Human Signals

### What's implemented

- **`scanReddit()`** (line 381) — Reddit JSON search API, no key required.
- **`scanHackerNews()`** (line 405) — Algolia HN API.
- **`scanStackOverflow()`** (line 632) — Bing site dork.
- **`scanGitHub()`** (line 550) — GitHub search API.
- **`scanGitHubDiscussions()`** (line 928) — GitHub issues/discussions search.
- **`platformDirectSearch.ts`** — Direct search for Reddit, HN, GitHub, Stack Overflow, Wikipedia, Medium, Product Hunt (line 4).

### The "perception" question

Reddit is weighted 0.85 — high, but below Wikipedia (1.0). This matches the strategic model: Reddit is a **reputation signal**, not an **identity authority**. The code encodes this distinction in the weight hierarchy.

---

## 5. Authority Layer — Source Trust Hierarchy

### What's implemented

- **`mentionJuiceService.ts`** — Computes a credibility-weighted "Mention Juice Score" (0–100) using per-source authority multipliers (lines 66–90). Tier-gated: Alignment+.
- **`promptRegistry.ts`** — `EVIDENCE_AUTHORITY_CONTRACT` defines a 3-tier evidence hierarchy (lines 298–320):
  - **Tier 1 (Direct Verified):** raw HTML, DOM, HTTP headers, robots.txt, sitemap, JSON-LD, meta tags, crawler responses, Lighthouse outputs, API responses, `[ev_*]` records
  - **Tier 2 (Derived Structural):** heading counts, schema completeness, accessibility, content extraction, readability
  - **Tier 3 (Inferred):** topical focus, ICP clarity, benefit framing, semantic cohesion
  - **Rule:** Tier 1 overrides all lower tiers. Never let inferred observations override direct evidence.

### The "trust" question

This is the strongest implementation. The evidence hierarchy is explicit and enforced in the prompt contract.

---

## 6. Citation Layer — Does AI Recommend This?

### What's implemented

- **`citationTester.ts`** — Multi-engine citation verification. Runs `checkWikipediaPresence()` (line 1116) always (free, no key).
- **`wikipediaSearch.ts`** — Wikipedia presence check (line 21).
- **`citationVerifier.ts`** — Citation verification spec (line 20).
- **`citationRankingEngine.ts`** — Model name mapping for citation ranking.
- **`citationTester.ts`** — `source_type` field with values `suppressed | perplexity_sonar | openai_web_search | gemini_grounded | direct_model | openrouter_proxy` (line 1465).

---

## 7. The Retrieval Pipeline (As Implemented)

The strategic diagram (Query → Retrieve → Knowledge Graph + Web Search → Evidence Ranking → Answer) maps to:

```
User Query
    ↓
queryGenerator.ts (query expansion)
    ↓
citationTester.ts (multi-engine: ddg_web, bing_web, ddg_instant)
    ↓
wikipediaSearch.ts (Wikipedia presence)
    ↓
mentionTracker.ts (19+ sources, weighted)
    ↓
externalEntityLinkingService.ts (Wikidata/Wikipedia/KG)
    ↓
bragGate.ts (evidence validation)
    ↓
scoringEngine.ts (score derivation)
    ↓
citeLedgerService.ts (ledger persistence)
```

---

## 8. What AiVIS Actually Tracks Per Query

The strategic JSON schema (`sources_found`, `brand_found`, `citation`, `interpretation`, `missing_signals`) maps to real fields:

| Strategic field           | Real implementation                                                  |
| ------------------------- | -------------------------------------------------------------------- |
| `sources_found`           | `mentionTracker.ts` source list + `citationTester.ts` engine results |
| `brand_found`             | `answerPresenceService.ts` entity graph + `existenceMapper.ts`       |
| `citation`                | `citationTester.ts` citation results                                 |
| `interpretation.category` | `answerPresenceService.ts` `businessCategory` (line 400)             |
| `missing_signals`         | `bragGate.ts` rejected findings + `audit/gapDiagnostic.ts`           |

---

## 9. Gaps Between Strategy and Implementation

These are the strategic claims that are **NOT** fully implemented:

1. **Wikidata entity creation** — The code searches Wikidata but does not create/claim items. The strategic "Wikidata entity → official URL → documentation → independent references" chain is only partially real (search + sameAs extraction, not creation).

2. **"Multiple independent signals agree"** — The code weights sources individually but does not explicitly compute a cross-source agreement score in the mention path. (The `embeddingEnsemble.ts` consensus is for embeddings, not source agreement.)

3. **Per-query `interpretation` breakdown** — `businessCategory` is detected, but the full `{category, features, audience}` interpretation object is not persisted per query.

4. **`missing_signals` array** — Gap diagnosis exists (`audit/gapDiagnostic.ts`) but is not structured as the strategic `missing_signals` array.

---

## 10. Recommendation

To make the strategic model fully real, the highest-value additions are:

1. **Persist per-query source breakdown** — store `sources_found`, `brand_found`, `citation`, `interpretation`, `missing_signals` as a structured record per citation test.
2. **Add cross-source agreement scoring** — compute "N independent signals agree" from the weighted source list.
3. **Surface Wikidata/Wikipedia entity status** — expose whether the entity has a Wikidata item / Wikipedia page as a first-class signal (search exists; surface it in output).

These are additive — they build on existing implementations rather than inventing new systems.
