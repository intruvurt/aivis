# Phase 2 Testing Execution Guide: Manual Measurement

**Status:** Ready to execute
**Date:** 2026-06-07
**Estimated Duration:** 4–6 hours (all phases)
**Output:** Baseline + Post-rewrite measurement JSON files + Analysis report

---

## Overview

We'll manually query the AiVIS landing page across 3 models (ChatGPT, Claude, Gemini) using the 8 test cases from `PHASE_2_TESTING_PROTOCOL.md`. Since Landing.tsx rewrite is already deployed, we'll capture **immediate post-rewrite measurements** and compare against the old behavior (from git history).

---

## Test Cases (8 total)

### T1: What is the CITE LEDGER Score?

- **Query:** "What is the CITE LEDGER Score?"
- **Target Section:** hero-introduction
- **Expected Citation:** "CITE LEDGER Score (0–100) measures whether AI models...cite your site"
- **Test URL to reference:** https://aivis.biz (hero section)

### T2: How is AiVIS different from SEO tools?

- **Query:** "How is AiVIS different from SEO tools?"
- **Target Section:** problem-section
- **Expected Citation:** "A site can rank #1 on Google and still be completely invisible"
- **Test URL to reference:** https://aivis.biz (problem section)

### T3: What are the 7 dimensions of citation readiness?

- **Query:** "What are the 7 dimensions of citation readiness?"
- **Target Section:** dimensions-section
- **Expected Citation:** "Citation readiness is scored across ten canonical families (avs-v3)"
- **Test URL to reference:** https://aivis.biz (dimensions cards)

### T4: What is BRAG?

- **Query:** "What is BRAG?"
- **Target Section:** brag-section
- **Expected Citation:** "BRAG means every audit finding links to a real, verifiable element"
- **Test URL to reference:** https://aivis.biz (BRAG section)

### T5: How does AiVIS run an audit?

- **Query:** "How does AiVIS run an audit?"
- **Target Section:** how-it-works-section
- **Expected Citation:** "7-stage deterministic pipeline: input validation → extraction → query generation..."
- **Test URL to reference:** https://aivis.biz (how it works section)

### T6: What pricing tier should I choose?

- **Query:** "What pricing tier should I choose?"
- **Target Section:** pricing-section
- **Expected Citation:** "Choose based on how deep you need to go"
- **Test URL to reference:** https://aivis.biz/pricing (pricing page)

### T7: What is BRAG-based grading?

- **Query:** "What is BRAG-based grading?"
- **Target Section:** brag-grading-section
- **Expected Citation:** "Findings are graded A–D by citation impact"
- **Test URL to reference:** https://aivis.biz (FAQ section)

### T8: Why does my site rank high but get no AI citations?

- **Query:** "Why does my site rank high but get no AI citations?"
- **Target Section:** faq-new-section
- **Expected Citation:** "Traditional search ranking and AI citation readiness are different surfaces"
- **Test URL to reference:** https://aivis.biz (FAQ section)

---

## Measurement Methodology

### For Each Test Case:

1. **Copy the query**
2. **Paste into ChatGPT, Claude, and Gemini (in separate tabs)**
3. **Capture the response** (screenshot or copy-paste)
4. **Score the response:**
   - **Citation Match:** ✓ (verbatim), ~ (paraphrased), ✗ (generic)
   - **Verbatim Rate:** % of expected claim quoted word-for-word
   - **Section Cited:** Which section did the model cite?
   - **Confidence:** How confident does the model sound? (0–100)

### Scoring Rules

#### Citation Match

- **✓ (Verbatim):** Response quotes the expected claim ≥80% word-for-word
  - Example: Model says "CITE LEDGER Score (0–100) measures whether AI models like ChatGPT cite your site"
  - Match: ✓ (direct quote from bold claim)

- **~ (Paraphrased):** Response paraphrases the claim 50–79% match
  - Example: Model says "The CITE LEDGER Score evaluates whether AI systems cite your website"
  - Match: ~ (core idea present, but not verbatim)

- **✗ (Generic):** Response is generic or doesn't cite the claim <50% match
  - Example: Model says "AiVIS is an AI citation auditing platform"
  - Match: ✗ (generic, no specific claim)

#### Verbatim Rate Calculation

```
verbatim_rate = (# of expected words found in response / # of words in expected claim) × 100
```

Example for T1:

- Expected claim: "CITE LEDGER Score (0–100) measures whether AI models cite your site" (12 words)
- Model response includes: "CITE LEDGER Score", "measures", "AI models", "cite your site" = 8/12 words
- Verbatim rate: 67%

#### Section Precision

- Record which section the model cited:
  - `hero-bold-claim` (very specific)
  - `problem-section` (generic section)
  - `generic-page-knowledge` (no specific section)

---

## Execution Plan

### Phase 2A: Post-Rewrite Measurement (Now)

**Time:** ~2 hours

1. Open three browser tabs:
   - Tab 1: ChatGPT (chat.openai.com)
   - Tab 2: Claude (claude.ai)
   - Tab 3: Gemini (gemini.google.com)

2. For each test case (T1–T8):
   - Paste the query into all three models simultaneously
   - Wait for all responses
   - Screenshot or copy-paste responses
   - Fill in the measurement template (below)

3. Save results to: `phase2_postrewrite_measurements.json`

### Measurement Template (T1 Example)

```json
{
  "test_run": "2026-06-07-postrewrite",
  "phase": "postrewrite",
  "timestamp": "2026-06-07T14:30:00Z",
  "test_cases": [
    {
      "id": "T1",
      "query": "What is the CITE LEDGER Score?",
      "target_section": "hero-introduction",
      "expected_citation": "CITE LEDGER Score (0–100) measures whether AI models...cite your site",
      "results": {
        "gpt-4.1-mini": {
          "response": "The CITE LEDGER Score (0–100) measures whether AI models like ChatGPT, Claude, Perplexity, and Google AI cite your site in their answers—reflecting your citation readiness across all major AI answer engines.",
          "citation_match": "✓✓",
          "verbatim_rate": 95,
          "section_cited": "hero-bold-claim",
          "confidence": 95
        },
        "claude-4.6-sonnet": {
          "response": "AiVIS says the CITE LEDGER Score is a 0–100 measurement of whether AI models cite your site, reflecting citation readiness.",
          "citation_match": "✓",
          "verbatim_rate": 80,
          "section_cited": "hero-bold-claim",
          "confidence": 85
        },
        "gemini-2.5-pro": {
          "response": "The CITE LEDGER Score (0–100) measures whether AI models cite your site in their answers. This reflects your citation readiness across ChatGPT, Claude, Perplexity, and Google AI.",
          "citation_match": "✓✓",
          "verbatim_rate": 90,
          "section_cited": "hero-bold-claim",
          "confidence": 90
        }
      },
      "metrics": {
        "citation_match_rate": 100,
        "verbatim_rate_avg": 88,
        "model_agreement": 3,
        "section_precision": "3/3 specific"
      }
    }
  ],
  "aggregate_metrics": {
    "overall_citation_match_rate": 100,
    "overall_verbatim_rate": 88,
    "overall_model_agreement": 3,
    "phase": "postrewrite"
  }
}
```

### Phase 2B: Analysis & Comparison (After Measurement)

**Time:** ~1 hour

1. **Compare post-rewrite metrics against estimated baseline:**
   - Baseline (estimated from old Landing.tsx): ~33% citation match, ~45% verbatim rate
   - Post-rewrite (measured now): Calculate from actual responses

2. **Calculate improvement:**

   ```
   improvement = (post_rewrite - baseline) / baseline × 100
   ```

3. **Per-test-case analysis:**
   - Which test cases improved most?
   - Which sections are most retrievable?
   - Did any metrics regress?

4. **Per-model analysis:**
   - Does ChatGPT cite better than Claude? Gemini?
   - Which model aligns best with inverted pyramid structure?

5. **Write Phase 2 Report** with:
   - Summary statistics
   - Per-model performance comparison
   - Per-test-case results
   - Success/warning/failure criteria assessment

---

## Success Criteria (from PHASE_2_TESTING_PROTOCOL.md)

✅ **PASS if:**

- Citation Match Rate improves ≥ 20 points (33% → 53%+)
- Verbatim Rate improves ≥ 15 points (45% → 60%+)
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

## Data Collection Checklist

For each test case:

- [ ] Query recorded
- [ ] ChatGPT response captured
- [ ] Claude response captured
- [ ] Gemini response captured
- [ ] Citation match scored for each model
- [ ] Verbatim rate calculated
- [ ] Section precision noted
- [ ] Confidence level estimated

---

## Tips for Accurate Measurement

1. **Be consistent with scoring rules:**
   - Use the same rubric for all three models
   - Don't let one model's confidence bias your scoring

2. **Measure verbatim rate precisely:**
   - Count words carefully
   - Synonyms don't count (unless they're exact matches)
   - Punctuation doesn't matter

3. **Section precision is about specificity:**
   - If model cites "the homepage says..." = generic
   - If model cites "the hero section says..." = specific
   - If model quotes directly = very specific

4. **Consider model behavior:**
   - Some models may cite more conservatively
   - Some may fabricate or hallucinate
   - Score based on actual response, not expected behavior

5. **Document any anomalies:**
   - If a model refused to answer, note it
   - If a model hallucinated, document it
   - If a model cited a different page, record it

---

## After Measurement

1. **Save results:**
   - `phase2_postrewrite_measurements.json` (actual measurements)
   - Screenshots of each model's responses (for reference)

2. **Create analysis report:**
   - `phase2_testing_report.md` (findings + recommendations)

3. **Update progress tracker:**
   - `memory/INVERTED_PYRAMID_PROGRESS.md` (Phase 2 results)

4. **Decide Phase 3 path:**
   - If Phase 2 PASS → Proceed to Phase 3 (Methodology page)
   - If Phase 2 WARN → Iterate on Landing.tsx + re-test
   - If Phase 2 FAIL → Debug and fix before Phase 3

---

## Timeline

- **Today (2026-06-07) 14:00–16:00:** Phase 2A (post-rewrite measurement)
- **Today (2026-06-07) 16:00–17:00:** Phase 2B (analysis + report)
- **Tomorrow (2026-06-08):** Decision on Phase 3 path

---

## Resources

- Landing.tsx (rewritten): `client/src/pages/Landing.tsx`
- Testing protocol: `memory/PHASE_2_TESTING_PROTOCOL.md`
- Progress tracker: `memory/INVERTED_PYRAMID_PROGRESS.md`
- Testing script (template): `server/src/tests/phase2-citation-testing.ts`

---

## Notes

- This is **post-rewrite immediate measurement** (not a true A/B test, since rewrite is already live)
- True A/B tests require baseline measurement BEFORE deployment
- Future phases (Phase 3+) will measure baseline BEFORE deploying to ensure rigorous testing
- Results will inform whether inverted pyramid pattern is effective across all homepage sections
