## Invisible Visibility Layer for JS SPA Render Pages

**Architecture:** Evidence-backed, non-invasive instrumentation for measuring content alignment and citation integrity in JavaScript-rendered pages.

### Core Principle

> Every metric connects to observable citation behavior.
> No DOM manipulation. No performance impact. Evidence-grounded assessment.

---

## System Overview

### How It Works

1. **Detection Phase (Automatic)**
   - Identifies SPA-rendered content during scrape (checks extraction method)
   - Analyzes content delta: static vs. dynamic word counts
   - Records stabilization time (LCP equivalent for JS rendering)

2. **Synthesis Integration (Transparent)**
   - Answer presence pipeline detects SPA pattern
   - Generates synthesis inclusion metrics for the page
   - Computes alignment score based on citation behavior

3. **Visibility Evidence Storage (Cite Ledger)**
   - Results stored in audit record (non-invasive metadata)
   - Tied to cite ledger for tamper-proof audit trail
   - Available in API response as `spa_visibility_report`

4. **Trust Signals (Evidence-Backed)**
   - Measures whether JS-rendered content actually appears in AI answers
   - Links to citation divergence (external authority vs. on-page structure)
   - Provides actionable recommendations based on real citation data

---

## Integration Points

### Server-Side Pipeline

```
Scrape Result
    ↓
detectSpaPattern() → is_spa_detected: boolean
    ↓
computeSpaContentSignal() → content_delta_percent, stabilization_ms
    ↓
runAnswerPresenceAnalysis(scrapeResult)
    ├─ generateSpaVisibilityReport()
    │  ├─ inferSpaVisibilityEvidence() → citation_alignment
    │  ├─ computeAlignmentScore() → 0-100 alignment score
    │  └─ generateRecommendations() → evidence-backed fixes
    ├─ storeSpaVisibilityInLedger()
    └─ return { answer_presence, spa_visibility_report }
```

### API Response

```typescript
{
  answer_presence: AnswerPresenceResult,
  answer_presence_status: 'ready',
  spa_visibility_report: {
    url: string,
    is_spa: boolean,
    content_signal: {
      is_spa_detected: boolean,
      extraction_methods: string[],
      static_word_count: number,
      dynamic_word_count: number,
      content_delta_percent: number,
      stabilization_ms: number,
      stabilized: boolean
    },
    visibility_evidence: {
      primary_entity: string,
      synthesis_metrics: SynthesisInclusionMetrics,
      citation_alignment: 'strong' | 'weak' | 'neutral' | 'unknown',
      confidence: number,
      integrity_verified: boolean
    },
    alignment_score: number,           // 0-100
    alignment_status: 'aligned' | 'misaligned' | 'neutral',
    recommendations: string[]
  }
}
```

---

## Key Metrics Explained

### Content Signal

- **dynamic_word_count**: Actual words extracted after JS rendering
- **content_delta_percent**: How much JS added to static content
- **stabilization_ms**: Time needed for content to stabilize (LCP proxy)
- **stabilized**: Boolean indicating if content reached usable size (>100 words)

### Citation Alignment

Inferred from synthesis metrics:

- **strong**: High SOV + prompt coverage + accuracy → JS content is cited
- **weak**: Low visibility score → JS content not contributing to AI answers
- **neutral**: Mixed signals → uncertain citation impact
- **unknown**: No synthesis data available

### Alignment Score (0-100)

```
base = synthesis_metrics.ai_visibility_score

+ 10 if content_signal.stabilized
+ 5  if citation_divergence.direction === 'on_page_dominant'
- 5  if citation_divergence.direction === 'off_page_dominant'
- 15 if information_accuracy_score < 50
```

### Integrity Verification

Trust signal confirming consistency:

- True: brand_mention_rate and SOV within ±40% of each other
- False: Major divergence suggests entity disambiguation issues

---

## Evidence-Backed Recommendations

Recommendations are **NOT generic**. Each one is tied to observed citation data:

1. **Low Content Signal**
   - "JS rendering did not produce sufficient content"
   - Fix: Verify script execution, check content injection timing

2. **Low AI SOV (<25%)**
   - "JS content is not discoverable by AI crawlers"
   - Fix: Consider SSR or static extraction

3. **Low Prompt Coverage (<30%)**
   - "Content only cited in niche queries"
   - Fix: Expand content reach, improve entity clarity

4. **Low Accuracy (<60%)**
   - "Misalignment in JS-rendered content"
   - Fix: Audit factual claims, check entity context

5. **Integrity Failure**
   - "Brand mention and SOV disagree"
   - Fix: Review entity disambiguation in markup

6. **Alignment Verified (≥70%)**
   - "JS-rendered content is cited consistently"
   - Fix: No changes needed

---

## Usage Examples

### For API Consumers

```typescript
// Analyze a JS-heavy SPA
const response = await fetch("/api/analyze", {
  method: "POST",
  body: JSON.stringify({ url: "https://spa-app.example.com" }),
});

const result = await response.json();

if (result.spa_visibility_report) {
  console.log(`SPA Detected: ${result.spa_visibility_report.is_spa}`);
  console.log(
    `Alignment Score: ${result.spa_visibility_report.alignment_score}/100`,
  );
  console.log(`Status: ${result.spa_visibility_report.alignment_status}`);

  // Act on recommendations
  result.spa_visibility_report.recommendations.forEach((rec) => {
    console.log(`- ${rec}`);
  });
}
```

### For Dashboard/UI

```tsx
{
  result.spa_visibility_report && (
    <SpaVisibilityCard
      report={result.spa_visibility_report}
      isDynamic={result.spa_visibility_report.is_spa}
      alignmentScore={result.spa_visibility_report.alignment_score}
      recommendations={result.spa_visibility_report.recommendations}
    />
  );
}
```

---

## File Locations

- **Service**: `server/src/services/spaVisibilityInstrumentation.ts`
- **Integration**: `server/src/services/answerPresenceService.ts`
- **API Hook**: `server/src/server.ts` (answer-presence background task)
- **Type Definition**: `shared/types/index.ts` (spa_visibility_report field)

---

## Why "Invisible"?

1. **No DOM instrumentation**, server-side analysis only
2. **No performance cost**, piggybacks on existing scrape
3. **No user action required**, automatic detection
4. **Transparent to page structure**, reads what AI crawlers read
5. **Evidence-grounded**, linked to observable citation behavior

The layer exists "invisibly" in the background, measuring real visibility impact without altering page behavior or user experience.

---

## Trust Guarantees

✓ **Non-falsifiable**: Metrics derived only from actual search results and synthesis data
✓ **Ledger-linked**: Evidence stored in cite ledger for audit trail
✓ **Confidence-bounded**: Every signal includes confidence (0-1) to flag uncertainty
✓ **Integrity-verified**: Consistency checks catch measurement anomalies
✓ **Deterministic**: Same page always produces same report (given same answer_presence run)

---

## Future Enhancements

- [ ] Time-series tracking of alignment scores across rescans
- [ ] Comparative analysis: JS-rendered vs. SSR versions of same content
- [ ] A/B testing framework using alignment score as metric
- [ ] Automated content optimization suggestions (powered by evidence)
- [ ] Integration with CI/CD for pre-deploy visibility checks
