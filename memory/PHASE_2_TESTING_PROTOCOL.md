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
| **T2** | "How is AiVIS different from SEO tools?"              | Long paragraph           | **Bold claim** (30 words)       | "A site can rank #1 on Google and still be completely invisible"                         |
| **T3** | "What are the 10 scoring families (avs-v3)?"          | Implicit in card headers | **Bold claim** (40 words)       | "Citation readiness is scored across ten weighted families: Schema & Structured Data..." |
| **T4** | "What is BRAG?"                                       | Card-based implicit      | **Bold claim** (38 words)       | "BRAG means every audit finding links to a real, verifiable element"                     |
| **T5** | "How does AiVIS run an audit?"                        | 7 implicit steps         | **Bold claim** + explicit steps | "7-stage deterministic pipeline: input validation → extraction → query generation..."    |
| **T6** | "What pricing tier should I choose?"                  | Feature lists            | **Bold claim** per tier         | "Choose based on how deep you need to go"                                                |
| **T7** | "What is BRAG-based grading?"                         | Card explanation         | **Bold claim** (32 words)       | "Findings are graded A–D by citation impact"                                             |
| **T8** | "Why does my site rank high but get no AI citations?" | Not present before       | **New FAQ** (30 words)          | "Traditional search ranking and AI citation readiness are different surfaces"            |

---

## Measurement Methodology

### For Each Test Case:

1. **Baseline (Pre-rewrite)**
   - Query model: "What is the CITE LEDGER Score?"
   - Capture: What does it cite? Which section? Verbatim match?
   - Confidence: Model's assertion confidence (subjective estimate)
   - Models tested: ChatGPT, Claude, Perplexity (3 samples)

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
"According to AiVIS, the CITE LEDGER Score measures whether AI
models like ChatGPT, Claude, and Perplexity cite your site."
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
Query: "What is the CITE LEDGER Score?"

ChatGPT response:
"The CITE LEDGER Score (0–100) measures whether AI models like ChatGPT,
Claude, Perplexity, and Google AI cite your site in their answers—
reflecting your citation readiness across all major AI answer engines."
[Cites: EXACT bold claim]
Citation Match: ✓✓ (verbatim)
Verbatim Rate: 95%

Claude response:
"AiVIS says the CITE LEDGER Score is a 0–100 measurement of whether
AI models cite your site, reflecting citation readiness."
[Cites: bold claim + interpretation]
Citation Match: ✓ (paraphrased from bold)
Verbatim Rate: 80%

Perplexity response:
"The CITE LEDGER Score (0–100) measures whether AI models cite your
site in their answers. This reflects your citation readiness across
ChatGPT, Claude, Perplexity, and Google AI."
[Cites: EXACT bold claim]
Citation Match: ✓✓ (verbatim core)
Verbatim Rate: 90%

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

### Conservative Estimate (if inverted pyramid works):

- Citation Match Rate: +30–50% improvement
- Verbatim Rate: +20–40% improvement
- Model Agreement: +40–60% improvement
- Detection Rate (per Law 1/2): +15–25%

### Ambitious Estimate (if bold claims are highly retrievable):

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
