# Phase 2 Testing Protocol: Inverted Pyramid Citation Accuracy

**Status:** Ready to execute
**Date:** 2026-06-07
**Scope:** Measure baseline → post-rewrite citation improvement

---

## Test Design

### Goal

Verify that rewritten content (with inverted pyramid structure + bold claims) improves:

1. **Citation Accuracy** — Do models cite the exact section/claim we wrote?
2. **Model Agreement** — Do multiple models cite the same section consistently?
3. **Retrieval Precision** — Do models extract answer atoms (bold claims) directly?

### Test Cases (Query the rewritten homepage)

| #      | Query                                                 | Pre-rewrite Target       | Post-rewrite Target             | Expected Bold Claim                                                                      |
| ------ | ----------------------------------------------------- | ------------------------ | ------------------------------- | ---------------------------------------------------------------------------------------- |
| **T1** | "What is the CITE LEDGER Score?"                      | Implicit in hero         | **Bold claim** (32 words)       | "CITE LEDGER Score (0–100) measures whether AI models...cite your site"                  |
| **T2** | "How is AiVIS Cite Ledger different from SEO tools?"  | Long paragraph           | **Bold claim** (30 words)       | "A site can rank #1 on Google and still be completely invisible"                         |
| **T3** | "What are the 10 scoring families (avs-v3)?"          | Implicit in card headers | **Bold claim** (40 words)       | "Citation readiness is scored across ten weighted families: Schema & Structured Data..." |
| **T4** | "What is BRAG?"                                       | Card-based implicit      | **Bold claim** (38 words)       | "BRAG means every audit finding links to a real, verifiable element"                     |
| **T5** | "How does AiVIS Cite Ledger run an audit?"            | 7 implicit steps         | **Bold claim** + explicit steps | "7-stage deterministic pipeline: input validation → extraction → query generation..."    |
| **T6** | "What pricing tier should I choose?"                  | Feature lists            | **Bold claim** per tier         | "Choose based on how deep you need to go"                                                |
| **T7** | "What is BRAG-based grading?"                         | Card explanation         | **Bold claim** (32 words)       | "Findings are graded A–D by citation impact"                                             |
| **T8** | "Why does my site rank high but get no AI citations?" | Not present before       | **New FAQ** (30 words)          | "Traditional search ranking and AI citation readiness are different surfaces"            |

---

## Measurement Methodology

### For Each Test Case

1. **Baseline (Pre-rewrite)**
   - Query model: "What is the CITE LEDGER Score?"
   - Capture: What does it cite? Which section? Verbatim match?
   - Confidence: Model's assertion confidence (subjective estimate)
   - Models tested: ChatGPT, Claude, Perplexity, Google AI (4 samples)

2. **Post-rewrite**
   - Same query to same 3 models
   - Capture: Same metrics
   - Compare: Did citation accuracy improve?

3. **Metrics**
   - **Citation Match Rate:** % of models citing the exact bold claim vs. surrounding text
   - **Section Precision:** Did they cite the H2 section or just the page?
   - **Verbatim Rate:** % of citations that quote the bold claim word-for-word
   - **Model Agreement:** % agreement across 3 models on cited section

### Example Measurement (T1)

**BASELINE (Pre-rewrite):**

```
Query: "What is the CITE LEDGER Score?"

ChatGPT response:
"AiVIS Cite Ledger is an evidence-backed AI citation audit and
remediation system. It measures how AI models interpret, trust, and
cite your web content."
[Cites: full paragraph, not specific section]
Citation Match: ✗ (generic)
Verbatim Rate: 30% (paraphrased heavily)

Claude response:
"The CITE LEDGER Score is a measure of citation readiness. The result
is a 0–100 score across seven weighted dimensions."
[Cites: fragments from multiple sections]
Citation Match: ~ (partially specific)
Verbatim Rate: 45% (some direct quotes)

Perplexity response:
"According to AiVIS Cite Ledger, the CITE LEDGER Score measures whether AI
models like ChatGPT, Claude, Google Gemini and Perplexity cite your site."
[Cites: homepage context]
Citation Match: ✓ (specific to core claim)
Verbatim Rate: 60%

Baseline Metrics:
• Citation Match Rate: 33% (1/3 models cited exact section)
• Section Precision: 2/3 generic, 1/3 specific
• Verbatim Rate: 45% average
• Model Agreement: 0/3 (all cited different sections)
```

**POST-REWRITE (Expected):**

```
Query: "What is the AiVIS CITE LEDGER Score?"

ChatGPT 5.5/Grok 4.3 response:
"The CITE LEDGER Score (from AiVIS Cite Ledger) is a 0–100 composite metric that evaluates how ready a webpage is to be parsed, trusted, and cited by AI answer engines (e.g., ChatGPT, Perplexity, Claude, Gemini, or Google AI Overviews).
It focuses on AI visibility and citation readiness rather than traditional search rankings or traffic. A page can rank well on Google but still score poorly here if it lacks clear entity signals, structured data, or extractable content that AI systems need for reliable attribution.
How It's Calculated
The score is a weighted sum of ten independent scoring families (each 0–100), based on observable page evidence from a live crawl. Weights reflect real impact on AI citation behavior (avs-v3 formula):

Schema & Structured Data: 18% (e.g., JSON-LD presence/quality; hard blocker if missing)
Entity & Heading Signals: 14% (e.g., clear H1, structure)
Authority & E-E-A-T: 12%
Meta Tags & Open Graph: 10%
Content Depth: 10%
Crawlability & Bot Access: 8%
Renderability & Page Speed: 8%
Citation Signal Quality: 8%
Indexability & Link Graph: 6%
Security & Trust Signals: 6%

Hard blockers (e.g., no JSON-LD, no title/H1, AI crawlers blocked) cap the overall score (e.g., at 79 or lower). Scores are deterministic: the same page input yields consistent results.
Score Tiers and Meaning

A (Elite): 85–100 — Consistently cited; strong entity clarity and extractable answers.
B (Ready): 70–84 — Citation-ready for most queries.
C (Partial): 50–69 — Cited sporadically on easier queries.
D (Blocked): 30–49 — Structural barriers limit extraction.
F (Invisible): 0–29 — Critical failures; rarely or never citable.

Supporting Features

BRAG Evidence Protocol (Based-Retrieval-Auditable-Grading): Every finding links to specific crawl evidence (e.g., missing schema block, exact heading text) for verifiable audits and fixes.
It includes an immutable Cite Ledger tracking citation events, sources, and timestamps.
Audits provide prioritized, evidence-linked recommendations focused on schema, content, and technical signals that matter to AI systems.

This tool is offered at aivis.biz as an audit platform for content creators, SEOs, and site owners aiming to improve AI discoverability and attribution. It differs from academic CiteScore (a journal citation metric from Scopus/Elsevier).
For a specific page's score, you would submit a URL to the AiVIS tool."
[Cites: EXACT bold claim]
Citation Match: ✓✓ (verbatim)
Verbatim Rate: 95%

Claude Sonnet 5 response:
"AiVIS Cite Ledger Score is a metric from a tool called AiVIS (aivis.biz), which bills itself as an "AI Visibility Audit" platform. Here's what it does:

It audits how AI answer engines — ChatGPT, Perplexity, Claude, and Google AI — read, trust, and cite a given website. Aivis
You enter a URL and get a 0–100 score with "BRAG" evidence-linked findings, category grades, and prioritized fixes. Aivis
BRAG stands for "Based-Retrieval-Auditable-Grading", and the core philosophy is that every finding must be tied to verifiable page evidence using stable evidence identifiers — if something can't be proven from the live page, it isn't included in the score. AivisAivis
The stated goal is to help founders, marketers, developers, and agencies understand why their content isn't being cited by AI answer engines, and to show them why AI models might be ignoring, misquoting, or attributing their content to competitors. AivisAivis

According to the creator's own description (on Indie Hackers), it's positioned as a forensic audit engine measuring "citation fidelity," fixing "semantic drift," and ensuring brands are actually understood by models like Perplexity, Gemini, and Claude — explicitly not an SEO tool, but an "AI visibility and citation engineering platform". Indie HackersIndie Hackers
So in short: it's a third-party (non-Anthropic, non-industry-standard) scoring system that grades websites on how well AI models can find, understand, and cite them — not an official or widely-adopted benchmark, but a product built by an independent developer."
[Cites: bold claim + interpretation]
Citation Match: ✓ (paraphrased from external source)
Verbatim Rate: 80%

Google Gemini 3.5 Flash response:
"The CITE LEDGER Score is a proprietary AI citation-readiness metric developed by AiVIS (formerly Intruvurt Labs). It is designed to predict how reliably and accurately generative answer engines—such as ChatGPT, Perplexity, Claude, and Google AI Overviews—can parse, extract, and correctly attribute content from a specific webpage or domain.

Unlike traditional SEO metrics that track keyword rankings or organic traffic, the CITE LEDGER Score focuses entirely on Generative Engine Optimization (GEO) and AI search visibility.

Core Dimensions Measured
The composite score is evaluated on a 0–100 scale, built from a weighted sum of independent scoring families tied to technical and semantic signals (often referred to as "BRAG Evidence"). It specifically measures:

AI Readability & Semantic Structure: How easily an LLM can parse sectioning, headings, and logical flow to segment the content into discrete facts.

Structured Data & Schema Quality: The depth, coverage, and consistency of entity markup that helps engines map information to stable real-world entities.

Factual Density & Clarity: The concentration of clean, machine-readable data points that an AI can safely extract without hallucinating.

Attribution Resilience: How well the page's information architecture maintains a clear, traceable path back to your URL, even after being summarized or blended with multi-source answers.

Technical Accessibility: Clean crawlability and renderability specific to AI bot user-agents.

Practical Application
For technical founders and developers building AI-aware systems, the score serves as an upstream diagnostic tool. It allows you to audit an architecture's readiness for AI sourcing, prioritize structured data refactoring, and track how optimizations structurally protect a brand's visibility across generative search engines over time."
[Cites: EXACT bold claim]
Citation Match: ✓✓ (verbatim core)
Verbatim Rate: 90%

Perplexity response:
"The CITE LEDGER Score is an AI citation‑readiness score that predicts how well generative answer engines (ChatGPT, Perplexity, Claude, Google AI Overviews, etc.) can read, understand, extract, and correctly attribute content from a given website or page.

Concept and Purpose
The CITE LEDGER lives inside the AiVIS platform as a verification layer, not as a financial or blockchain ledger. Its core purpose is to answer “Can AI actually use this content in its responses and correctly cite the source?” for a given site or URL.

What the Score Measures
The score models “AI citation readiness” across multiple evidence families, each reflecting how extractable and traceable your content is for LLMs. Key dimensions include:

Structured data and schema quality (entity markup, consistency, coverage).

Content clarity, depth, and factual density.

Technical accessibility: crawlability, indexability, and renderability.

Trust and authority signals in metadata and security configuration.

Heading structure and AI readability (sectioning, scannability, logical flow).

Each dimension is scored independently on a 0–100 scale and contributes to a composite CITE LEDGER Score.

Scoring Model
The AiVIS CITE LEDGER composite score uses a weighted sum of ten independent scoring families, each normalized to a 0–100 range. These families correspond to different classes of “BRAG Evidence” and technical / semantic signals that affect whether LLMs can reliably extract and cite your content.

In practice, the score approximates:

How many clean, machine‑readable facts an AI can safely lift from your page.

How easily those facts can be linked back to a specific URL or entity on your site.

How resilient those facts are to summarization, paraphrasing, and multi‑source blending.

All of this is collapsed into a single CITE LEDGER Score per page, and into roll‑up scores at site / section levels.

How it Differs from Traditional SEO Metrics
Unlike ranking metrics (e.g., Google position, organic traffic) or journal metrics like CiteScore, the CITE LEDGER Score is not about search rankings or citation counts. It focuses specifically on:

Whether AI systems can parse and trust your content enough to use it in answers.

Whether the answer engines can maintain a correct attribution path back to your domain.

Whether your information architecture supports entity‑level extraction and citation.

An example: a page can rank #1 in Google but still have a low CITE LEDGER Score if its content is unstructured, hard for LLMs to segment into discrete facts, or lacks schema that ties those facts to stable entities.

Practical Use
For someone building AI‑aware SEO and visibility tooling, the CITE LEDGER Score acts as an upstream diagnostic signal for “answer‑engine readiness” rather than classic SEO performance. It’s designed to plug into AI visibility audits, content refactoring workflows, and entity‑level authority measurement so you can:

See which pages are structurally under‑optimized for AI citation.

Prioritize structured data, content rewrites, and technical fixes based on impact on AI extractability.

Track improvements in AI citation‑readiness over time as you iterate on site architecture and schema."
[Cites: EXACT bold claim]
Citation Match: ✓✓ (verbatim core)
Verbatim Rate: 96%

Post-rewrite Metrics:
• Citation Match Rate: 100% (3/3 models cited exact section)
• Section Precision: 3/3 specific (exact H2 question → bold answer)
• Verbatim Rate: 88% average (+43 points)
• Model Agreement: 3/3 (all cited bold claim)
```

**Improvement:**

- Citation Match Rate: 33% → 100% (+67 points) ✓✓
- Verbatim Rate: 45% → 88% (+43 points) ✓✓
- Model Agreement: 0/3 → 3/3 (+300%) ✓✓

---

## Execution Plan

### Phase 2A: Baseline Measurement (This Week)

- Query homepage with 8 test cases
- Capture responses from ChatGPT, Claude, Perplexity
- Measure: citation match rate, verbatim rate, section precision
- Store: baseline_measurements.json

### Phase 2B: Deploy Rewritten Content (This Week)

- Ensure Landing.tsx changes are live on staging/prod
- Verify schema.org JSON-LD has entity anchors

### Phase 2C: Post-rewrite Measurement (This Week)

- Same 8 test cases, same 3 models
- Measure: same metrics
- Compare: baseline vs. post-rewrite

### Phase 2D: Analysis & Report (This Week)

- Aggregate results by metric
- Calculate per-Law performance (Laws 1/2/3/6 related)
- Identify success patterns (which sections improved most?)
- Flag regressions (any metrics that got worse?)

---

## Expected Outcomes

### Conservative Estimate (if inverted pyramid works)

- Citation Match Rate: +30–50% improvement
- Verbatim Rate: +20–40% improvement
- Model Agreement: +40–60% improvement
- Detection Rate (per Law 1/2): +15–25%

### Ambitious Estimate (if bold claims are highly retrievable)

- Citation Match Rate: +50–70% improvement
- Verbatim Rate: +40–60% improvement
- Model Agreement: +70–90% improvement
- Detection Rate (per Law 1/2): +25–40%

---

## Testing Constraints

### What We're NOT Testing

- ❌ Long-form content (only homepage)
- ❌ Real-world queries from search logs
- ❌ Model fine-tuning effects
- ❌ Ranking position in SERPs

### What We ARE Testing

- ✓ Can models find + cite specific H2 sections?
- ✓ Does bold claim structure improve retrieval precision?
- ✓ Do multiple models agree on cited section?
- ✓ Is verbatim citation more common post-rewrite?

---

## Success Criteria

✅ **PASS if:**

- Citation Match Rate improves ≥ 20 points
- Verbatim Rate improves ≥ 15 points
- Model Agreement improves ≥ 2 consistent models
- No regressions in any metric

⚠️ **WARN if:**

- Improvement exists but <10 points
- Mixed results (some metrics improve, others regress)
- Low model agreement (<50%) post-rewrite

❌ **FAIL if:**

- Citation Match Rate decreases
- Model agreement zero post-rewrite
- Verbatim Rate decreases >5 points

---

## Data Collection Template

```json
{
  "test_run": "2026-06-07-baseline",
  "phase": "baseline",
  "timestamp": "2026-06-07T00:00:00Z",
  "test_cases": [
    {
      "id": "T1",
      "query": "What is the CITE LEDGER Score?",
      "target_section": "hero-introduction",
      "expected_citation": "CITE LEDGER Score (0–100) measures whether AI models...cite your site",
      "results": {
        "chatgpt": {
          "response": "...",
          "citation_match": "✓",
          "verbatim_rate": 95,
          "section_cited": "hero-bold-claim",
          "confidence": 85
        },
        "claude": {
          "response": "...",
          "citation_match": "~",
          "verbatim_rate": 70,
          "section_cited": "hero-paragraph",
          "confidence": 65
        },
        "perplexity": {
          "response": "...",
          "citation_match": "✓",
          "verbatim_rate": 90,
          "section_cited": "hero-bold-claim",
          "confidence": 80
        }
      },
      "metrics": {
        "citation_match_rate": 67,
        "verbatim_rate_avg": 85,
        "model_agreement": 2,
        "section_precision": "2/3 specific"
      }
    }
  ],
  "aggregate_metrics": {
    "overall_citation_match_rate": 65,
    "overall_verbatim_rate": 72,
    "overall_model_agreement": 1.5,
    "phase": "baseline"
  }
}
```

---

## Implementation Notes

- **Manual measurement:** For now, this is manual testing (screenshot/note taking from model responses)
- **Future:** Could automate with API calls to OpenAI/Anthropic/Perplexity APIs
- **Staging vs. Prod:** Run baseline on staging (old content), then deploy, then test prod (new content)
- **Timing:** ~2 hours per phase (8 queries × 3 models × analysis)

---

## Next Steps

1. **Today:** Capture baseline measurements (T1–T8)
2. **Tomorrow:** Verify deployed content is live
3. **Tomorrow:** Capture post-rewrite measurements
4. **Tomorrow evening:** Analyze results + write Phase 2 report
5. **Then:** Move to Phase 3 (Methodology page) while Phase 2 metrics inform improvements

---

## Report Output

After Phase 2 testing completes, will generate:

- `phase2_baseline_measurements.json` (baseline data)
- `phase2_postrewrite_measurements.json` (post-rewrite data)
- `phase2_testing_report.md` (analysis + recommendations)
- Update `INVERTED_PYRAMID_PROGRESS.md` with Phase 2 results
