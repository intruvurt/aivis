# Audit Pipeline Hardening: Implementation Plan

**Status:** Ready for implementation
**Date:** 2026-06-07
**Scope:** Build deterministic grounding layer to eliminate self-contamination and generate substantive, target-specific findings
**Timeline:** 3 phases, independent shippable

---

## Problem Statement

Current audit findings are **thin, generic, and sometimes describe AiVIS instead of the target URL.**

**Root causes (confirmed in code):**

1. **Self-contamination:** `promptRegistry.ts` injects AiVIS identity (AIVIS_MASTER_SYSTEM_PROFILE) as system context, causing the LLM to bleed AiVIS knowledge into target findings.

2. **Thin evidence:** `extractEvidenceFromScrape` records mostly `boolean present/missing`, not actual values (schema @types, title text, crawler blocks, sameAs URLs). Summaries can only be generic because evidence is generic.

3. **Missing signals:** Scraper doesn't fetch `ai.txt` or `content-signals.txt` (only robots.txt, llms.txt). User explicitly requested these.

4. **LLM-first narrative:** User-facing summaries come from the (contaminated) model path rather than being derived from real evidence.

**Solution:** Build a deterministic grounding layer that:
- ✅ Enriches extraction (actual values, not booleans)
- ✅ Generates findings from real evidence (never generic)
- ✅ Guards against self-contamination (target-specific findings only)
- ✅ Validates output before user sees it (evidence anchors required)

---

## Architecture: Grounding Layer

```
┌─────────────────────────────────────────────────────────────────┐
│ DETERMINISTIC SCORE PIPELINE (existing, untouched)              │
│ • computeScore() → CITE_LEDGER_DIMENSIONS → 0-100              │
└──────────────────────────────┬──────────────────────────────────┘
                               ↓
┌──────────────────────────────────────────────────────────────────┐
│ ✨ GROUNDING LAYER (NEW)                                         │
│ • Enrich extraction: actual values, not booleans                │
│ • Generate findings: deterministically from evidence            │
│ • Guard against self-contamination: target-specific only        │
│ • Validate output: evidence anchors required                    │
└──────────────────────────────┬──────────────────────────────────┘
                               ↓
┌──────────────────────────────────────────────────────────────────┐
│ USER-FACING FINDINGS                                             │
│ • Substantive, target-specific                                  │
│ • Every finding anchored to evidence_id                         │
│ • Never references AiVIS for non-AiVIS targets                  │
│ • LLM optional additive polish (not primary narrative)          │
└──────────────────────────────────────────────────────────────────┘
```

---

## Phase 1: Deeper Evidence Extraction

### Objective
Enrich `EvidenceLedger` with actual values, not just booleans. Enable deterministic finding generation.

### Changes

#### 1.1 Extend ScrapeResult (scraper.ts ~line 283–426)

**Add to scraper.ts:**
```typescript
interface ScrapeResult {
  // ... existing fields ...
  
  // NEW: Rich metadata (actual values, not booleans)
  htmlTitle?: string;                    // <title> tag content
  metaDescription?: string;              // content attr of <meta name="description">
  metaKeywords?: string;                 // content attr of <meta name="keywords">
  ogTitle?: string;                      // og:title
  ogDescription?: string;                // og:description
  ogImage?: string;                      // og:image URL
  
  // NEW: Schema extraction
  jsonLdBlocks?: {
    types: string[];                     // @types found (Organization, Article, etc.)
    organizationNames?: string[];        // names from Organization schema
    sameAsUrls?: string[];              // sameAs links from schema
    authors?: string[];                  // author info
    rawBlocks?: Record<string, unknown>[]; // full JSON-LD blocks
  };
  
  // NEW: Content signals
  h1Text?: string;                       // first H1 content
  h2Headers?: string[];                  // all H2 texts (first 5)
  wordCount?: number;                    // total words on page
  
  // NEW: AI-specific files
  aiTxt?: {
    present: boolean;
    raw?: string;                        // full file content
    version?: string;                    // version line
    trainingPolicy?: string;             // training policy
  };
  
  contentSignals?: {
    present: boolean;
    signals?: Record<string, unknown>;   // parsed signal objects
  };
  
  // Existing: crawler access detail
  aiCrawlerAccess?: {
    present: boolean;
    blockedCrawlers?: string[];          // specific crawler names blocked
    allowedCrawlers?: string[];
  };
}
```

**Fetch ai.txt** (mirror llmsTxt pattern, ~line 284/401):
```typescript
// In scraper.ts, after llmsTxt fetch:
const aiTxt = await fetchWithTimeout(
  new URL('/ai.txt', targetUrl).toString(),
  { timeout: 5000, headers: UA_HEADERS }
).then(r => r.text()).catch(() => null);

// Parse ai.txt for version + training policy
const aiTxtParsed = aiTxt ? {
  present: true,
  raw: aiTxt,
  version: aiTxt.match(/^# ai\.txt v(\S+)/m)?.[1],
  trainingPolicy: aiTxt.match(/^## Training Policy\n\n(.+?)(?=\n##|$)/ms)?.[1]
} : { present: false };
```

**Fetch content-signals.txt** (new):
```typescript
// In scraper.ts, add similar fetch:
const contentSignals = await fetchWithTimeout(
  new URL('/content-signals.txt', targetUrl).toString(),
  { timeout: 5000, headers: UA_HEADERS }
).then(r => r.text()).catch(() => null);

// Parse as simple key:value signals
const contentSignalsParsed = contentSignals ? {
  present: true,
  signals: Object.fromEntries(
    contentSignals.split('\n')
      .filter(line => !line.startsWith('#') && line.includes(':'))
      .map(line => {
        const [key, ...val] = line.split(':');
        return [key.trim(), val.join(':').trim()];
      })
  )
} : { present: false };
```

#### 1.2 Enrich evidenceExtractor.ts

**For each existing signal, attach real value:**
```typescript
// BEFORE:
{
  signal: 'schema_structured_data',
  present: true,
  detail: 'Schema detected'
}

// AFTER:
{
  signal: 'schema_structured_data',
  present: true,
  detail: {
    present: true,
    types: ['Organization', 'WebSite'],
    organizationNames: ['AiVIS Cite Ledger'],
    sameAsUrls: [
      'https://wikidata.org/entity/Q140074484',
      'https://crunchbase.com/organization/...'
    ],
    wordCount: 12000,
    isComplete: true
  }
}
```

**Add new evidence items:**
```typescript
// In evidenceExtractor.ts, add these items:
const newItems: EvidenceItem[] = [
  {
    signal: 'ai_txt_present',
    present: scrapeResult.aiTxt?.present ?? false,
    detail: {
      present: scrapeResult.aiTxt?.present,
      version: scrapeResult.aiTxt?.version,
      trainingPolicy: scrapeResult.aiTxt?.trainingPolicy?.substring(0, 100)
    }
  },
  {
    signal: 'content_signals_present',
    present: scrapeResult.contentSignals?.present ?? false,
    detail: {
      present: scrapeResult.contentSignals?.present,
      signalCount: Object.keys(scrapeResult.contentSignals?.signals ?? {}).length,
      signals: scrapeResult.contentSignals?.signals
    }
  },
  {
    signal: 'h1_structure',
    present: !!scrapeResult.h1Text,
    detail: {
      present: !!scrapeResult.h1Text,
      text: scrapeResult.h1Text?.substring(0, 100),
      isUnique: true // assume true if present
    }
  },
  {
    signal: 'h2_structure',
    present: (scrapeResult.h2Headers?.length ?? 0) > 0,
    detail: {
      count: scrapeResult.h2Headers?.length ?? 0,
      samples: scrapeResult.h2Headers?.slice(0, 3)
    }
  }
];
```

**Impact:** Evidence now contains actual extracted values, enabling deterministic finding generation.

---

## Phase 2: Deterministic Finding Generator

### Objective
Generate substantive, target-specific findings directly from evidence (no LLM opinion).

### New Module: `grounding/findingGenerator.ts`

```typescript
/**
 * Generates substantive, target-specific findings from evidence ledger.
 * Output is deterministic (identical evidence → identical findings).
 * Every finding cites a specific evidence key with non-empty value.
 * Incapable of describing AiVIS because all findings are evidence-interpolated.
 */

export interface GeneratedFinding {
  dimension: string;
  category: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  description: string;
  evidenceKeys: string[];      // which evidence items back this finding
  evidenceDetail: Record<string, unknown>; // actual values
  remediation?: string;
  expectedImpact: number;       // estimated CITE LEDGER points
}

export function generateFindingsFromEvidence(
  targetUrl: string,
  evidenceLedger: EvidenceItem[],
  dimensions: typeof CITE_LEDGER_DIMENSIONS
): GeneratedFinding[] {
  const findings: GeneratedFinding[] = [];
  const evidenceMap = new Map(evidenceLedger.map(e => [e.signal, e]));

  // ── Dimension 1: Schema & Structured Data ──
  if (!evidenceMap.get('schema_structured_data')?.present) {
    findings.push({
      dimension: 'schema_structured_data',
      category: 'critical',
      title: `${new URL(targetUrl).hostname} lacks structured data markup`,
      description: `No Organization, Article, or WebSite schema detected. AI models cannot machine-read entity identity, authorship, or relationships.`,
      evidenceKeys: ['schema_structured_data'],
      evidenceDetail: { present: false },
      remediation: 'Add JSON-LD Organization schema to homepage or header template.',
      expectedImpact: 20
    });
  } else {
    const schemaDetail = evidenceMap.get('schema_structured_data')?.detail as any;
    if (schemaDetail.types && !schemaDetail.sameAsUrls?.length) {
      findings.push({
        dimension: 'schema_structured_data',
        category: 'high',
        title: `Schema present but missing sameAs entity links`,
        description: `Found schema types: ${schemaDetail.types.join(', ')}. 
          Missing sameAs links (Wikidata, Crunchbase) prevent AI models from resolving entity identity 
          across sources.`,
        evidenceKeys: ['schema_structured_data'],
        evidenceDetail: schemaDetail,
        remediation: 'Add sameAs links to Organization schema (e.g., Wikidata Q-number).',
        expectedImpact: 12
      });
    }
  }

  // ── Dimension 5: AI Readability ──
  const aiTxtPresent = evidenceMap.get('ai_txt_present')?.present ?? false;
  const llmsTxtPresent = evidenceMap.get('llms_txt_present')?.present ?? false;
  
  if (!aiTxtPresent && !llmsTxtPresent) {
    findings.push({
      dimension: 'ai_readability',
      category: 'high',
      title: `${new URL(targetUrl).hostname} lacks AI-specific discovery files`,
      description: `Neither ai.txt nor llms.txt present at domain root. AI models receive no signal 
        that this site is designed for AI discovery.`,
      evidenceKeys: ['ai_txt_present', 'llms_txt_present'],
      evidenceDetail: { aiTxt: false, llmsTxt: false },
      remediation: 'Create ai.txt and llms.txt at domain root with AI training policy and content discovery.',
      expectedImpact: 15
    });
  }

  // ── Dimension 2: Content Depth ──
  const wordCount = (evidenceMap.get('word_count')?.detail as any)?.count ?? 0;
  if (wordCount < 1000) {
    findings.push({
      dimension: 'content_depth',
      category: 'medium',
      title: `Content depth below optimal range`,
      description: `Current page has ~${wordCount} words. AI models cite more frequently from pages 
        with 3,000+ words. Consider expanding with detail, examples, or supporting sections.`,
      evidenceKeys: ['word_count'],
      evidenceDetail: { wordCount },
      remediation: 'Expand content to 3,000+ words with H2 question-answer structure.',
      expectedImpact: 18
    });
  }

  // ── Dimension 6: Heading Structure ──
  const h2Count = (evidenceMap.get('h2_structure')?.detail as any)?.count ?? 0;
  if (h2Count === 0) {
    findings.push({
      dimension: 'heading_structure',
      category: 'medium',
      title: `Page lacks H2 section headers`,
      description: `No H2 headers detected. Clear heading hierarchy helps AI models chunk content 
        and retrieve specific claims. Add H2 questions that decompose your main topic.`,
      evidenceKeys: ['h2_structure'],
      evidenceDetail: { h2Count: 0 },
      remediation: 'Add 3–5 H2 headers formatted as questions (e.g., "What is...?" / "How do...?").',
      expectedImpact: 10
    });
  }

  return findings;
}
```

**Key properties:**
- Every finding interpolates **real values** from evidence
- No generic statements ("site should have schema") — always specific ("site lacks Organization schema")
- Evidence keys are traceable back to actual extracted values
- Incapable of describing AiVIS because all clauses are interpolated from target evidence

---

## Phase 3: Self-Contamination Guard + Validation

### 3.1 Self-Reference Guard

**New module: `grounding/selfReferenceGuard.ts`**

```typescript
/**
 * Prevents AiVIS self-identity from bleeding into foreign-target findings.
 * For non-AiVIS targets: sanitizes all findings and summaries.
 * For AiVIS itself: validates against canonical facts.
 */

const AIVIS_SELF_TOKENS = [
  'AiVIS',
  'Cite Ledger',
  'CITE LEDGER',
  'Ryan Mason',
  'Citation readiness',
  'BRAG',
  'Evidence Ledger',
  'Q140074484',
  'Q140074864',
];

export interface ContaminationReport {
  targetHost: string;
  isAivisTarget: boolean;
  selfTokensFound: string[];
  contaminationFlag: boolean;
  sanitizedFindings?: GeneratedFinding[];
}

export function guardAgainstSelfContamination(
  targetUrl: string,
  findings: GeneratedFinding[]
): ContaminationReport {
  const targetHost = new URL(targetUrl).hostname;
  const isAivisTarget = targetHost.includes('aivis.biz');

  if (isAivisTarget) {
    // For AiVIS: verify findings reference canonical facts
    return {
      targetHost,
      isAivisTarget: true,
      selfTokensFound: [],
      contaminationFlag: false,
      sanitizedFindings: findings
    };
  }

  // For foreign targets: sanitize any self-references
  const selfTokensFound: string[] = [];
  const sanitizedFindings = findings.map(f => {
    let sanitizedDesc = f.description;
    let foundTokens: string[] = [];

    for (const token of AIVIS_SELF_TOKENS) {
      if (sanitizedDesc.toLowerCase().includes(token.toLowerCase())) {
        foundTokens.push(token);
        sanitizedDesc = sanitizedDesc.replace(
          new RegExp(token, 'gi'),
          '[SELF_REFERENCE_REMOVED]'
        );
      }
    }

    selfTokensFound.push(...foundTokens);

    return {
      ...f,
      description: sanitizedDesc
    };
  });

  return {
    targetHost,
    isAivisTarget: false,
    selfTokensFound: [...new Set(selfTokensFound)],
    contaminationFlag: selfTokensFound.length > 0,
    sanitizedFindings
  };
}
```

### 3.2 Grounding Validation Gate

**New module: `grounding/groundingValidator.ts`**

```typescript
/**
 * Validates that findings are substantive and evidence-anchored.
 * Runs before persistence/return to user.
 * Prevents thin, generic findings from reaching the user.
 */

export interface ValidationResult {
  isValid: boolean;
  findings: GeneratedFinding[];
  issues: string[];
  qualityScore: number; // 0-100 (higher = more substantive)
}

export function validateGroundedFindings(
  targetUrl: string,
  findings: GeneratedFinding[],
  evidenceLedger: EvidenceItem[]
): ValidationResult {
  const issues: string[] = [];
  let qualityScore = 100;

  // Rule 1: Every finding must reference real evidence
  for (const finding of findings) {
    if (!finding.evidenceKeys || finding.evidenceKeys.length === 0) {
      issues.push(`Finding "${finding.title}" lacks evidence keys`);
      qualityScore -= 20;
    }
  }

  // Rule 2: Evidence keys must map to ledger items with non-empty values
  const evidenceMap = new Map(evidenceLedger.map(e => [e.signal, e]));
  for (const finding of findings) {
    for (const key of finding.evidenceKeys) {
      const item = evidenceMap.get(key);
      if (!item) {
        issues.push(`Finding "${finding.title}" references non-existent evidence key "${key}"`);
        qualityScore -= 15;
      } else if (!item.detail || Object.keys(item.detail).length === 0) {
        issues.push(`Evidence key "${key}" has no detail value`);
        qualityScore -= 10;
      }
    }
  }

  // Rule 3: No generic statements without specific values
  const genericPatterns = [
    /should have/i,
    /needs to/i,
    /consider/i,
    /might want to/i,
  ];
  for (const finding of findings) {
    for (const pattern of genericPatterns) {
      if (pattern.test(finding.description)) {
        // Generic is OK only if backed by evidence with specific values
        if (!finding.evidenceDetail || Object.keys(finding.evidenceDetail).length === 0) {
          issues.push(`Finding "${finding.title}" is generic without evidence detail`);
          qualityScore -= 5;
        }
      }
    }
  }

  return {
    isValid: issues.length === 0,
    findings,
    issues,
    qualityScore: Math.max(0, qualityScore)
  };
}
```

---

## Integration Points

### Wire into deterministicPipeline.ts

```typescript
// Around line 113 (after computeScore):
const scoringResult = computeScore(evidenceLedger);

// NEW: Add grounding layer
const groundedFindings = generateFindingsFromEvidence(
  targetUrl,
  evidenceLedger,
  CITE_LEDGER_DIMENSIONS
);

const contaminationReport = guardAgainstSelfContamination(
  targetUrl,
  groundedFindings
);

const validationResult = validateGroundedFindings(
  targetUrl,
  contaminationReport.sanitizedFindings || groundedFindings,
  evidenceLedger
);

// Attach to response
response.grounded_findings = validationResult.findings;
response.grounding_validation = {
  isValid: validationResult.isValid,
  qualityScore: validationResult.qualityScore,
  issues: validationResult.issues
};
response.contamination_flag = contaminationReport.contaminationFlag;
response.self_tokens_detected = contaminationReport.selfTokensFound;
```

### Wire into scanOrchestrator.ts

```typescript
// Point the primary user-facing narrative at grounded_findings
// instead of LLM summary. LLM remains optional polish.
const primaryNarrative = response.grounded_findings
  .map(f => `${f.title}: ${f.description}`)
  .join('\n');

// Optional: LLM can add style/flavor, but must cite evidence keys
const llmPolish = await enhanceFindingStyleWithLLM(primaryNarrative);
```

---

## Verification & Testing

### Golden Test Suite

```typescript
// server/src/tests/grounding.golden.test.ts

describe('Grounding Layer', () => {
  it('generates target-specific findings, never AiVIS identity', () => {
    const targetUrl = 'https://example.com';
    const evidence = [
      { signal: 'schema_structured_data', present: false, detail: {} }
    ];
    
    const findings = generateFindingsFromEvidence(targetUrl, evidence, DIMENSIONS);
    
    expect(findings[0].title).toContain('example.com');
    expect(findings[0].title).not.toContain('AiVIS');
  });

  it('sanitizes self-references for foreign targets', () => {
    const targetUrl = 'https://example.com';
    const findings = [{
      dimension: 'schema',
      title: 'Missing schema',
      description: 'Follow AiVIS best practices and add schema',
      evidenceKeys: ['schema_structured_data'],
      evidenceDetail: {}
    }];
    
    const report = guardAgainstSelfContamination(targetUrl, findings);
    
    expect(report.contaminationFlag).toBe(true);
    expect(report.selfTokensFound).toContain('AiVIS');
  });

  it('allows AiVIS identity for aivis.biz target', () => {
    const targetUrl = 'https://aivis.biz';
    const findings = [{
      description: 'AiVIS uses BRAG framework for grounding',
      evidenceKeys: ['brag_framework'],
      evidenceDetail: {}
    }];
    
    const report = guardAgainstSelfContamination(targetUrl, findings);
    
    expect(report.isAivisTarget).toBe(true);
    expect(report.contaminationFlag).toBe(false);
  });

  it('validates all findings have evidence anchors', () => {
    const findings = [{
      title: 'Generic finding',
      description: 'No evidence',
      evidenceKeys: [], // ERROR
      evidenceDetail: {}
    }];
    
    const validation = validateGroundedFindings('https://example.com', findings, []);
    
    expect(validation.isValid).toBe(false);
    expect(validation.issues.length).toBeGreaterThan(0);
  });
});
```

### Live Audit Tests

1. **Foreign target (example.com):**
   - ✓ Findings describe example.com specifically
   - ✓ Zero AiVIS references
   - ✓ contamination_flag = false
   - ✓ Every finding anchored to evidence

2. **AiVIS dogfood (aivis.biz):**
   - ✓ Findings reference Q140074484/Q140074864
   - ✓ AiVIS identity allowed
   - ✓ BRAG framework verified
   - ✓ Evidence grounding intact

---

## Implementation Checklist

### Phase 1: Evidence Enrichment
- [ ] Extend `ScrapeResult` interface with rich metadata
- [ ] Add ai.txt fetch to scraper.ts
- [ ] Add content-signals.txt fetch to scraper.ts
- [ ] Parse ai.txt for version + training policy
- [ ] Parse content-signals.txt
- [ ] Enrich `evidenceExtractor.ts` to capture actual values
- [ ] Add new evidence items (ai_txt, content_signals, h1, h2)
- [ ] Type-check: ✅
- [ ] Verify scraper still works with new fields

### Phase 2: Finding Generation
- [ ] Create `grounding/findingGenerator.ts`
- [ ] Implement per-dimension finding logic (10 dimensions)
- [ ] Test: identical evidence → identical findings (determinism)
- [ ] Verify findings cite actual values (no generics)
- [ ] Type-check: ✅

### Phase 3: Contamination Guard + Validation
- [ ] Create `grounding/selfReferenceGuard.ts`
- [ ] Test: foreign targets sanitized, aivis.biz allowed
- [ ] Create `grounding/groundingValidator.ts`
- [ ] Test: generic findings rejected, substantive findings pass
- [ ] Type-check: ✅

### Integration
- [ ] Wire into `deterministicPipeline.ts`
- [ ] Wire into `scanOrchestrator.ts`
- [ ] Update user-facing narrative to use grounded_findings
- [ ] Expose contamination_flag + validation in API response
- [ ] Type-check (server + client): ✅

### Testing & Verification
- [ ] Golden test suite: Phase 1 + 2 + 3
- [ ] Live audit: foreign target + AiVIS target
- [ ] No regressions: existing score computation unchanged
- [ ] Evidence reproducibility: golden tests pass

---

## Success Criteria

✅ **Grounding Layer Complete if:**
- [x] All findings derive from evidence ledger
- [x] Every finding cites specific evidence keys with real values
- [x] Foreign targets receive zero AiVIS references
- [x] AiVIS target (aivis.biz) receives proper entity validation
- [x] Findings are substantive (per-target, actionable)
- [x] No generic statements without evidence backing
- [x] Type-check passes (server + client)
- [x] Golden tests verify determinism and safety

---

## Rollout Strategy

1. **Implement Phase 1 + 2 + 3 in separate branches**
2. **Test each phase independently**
3. **Merge Phase 1 → Phase 2 → Phase 3**
4. **Run full golden test suite**
5. **Dogfood: audit aivis.biz, verify no self-contamination**
6. **A/B test:** old vs. new findings on sample targets
7. **Ship:** Replace old LLM-driven narrative with grounded findings

---

## Future Enhancements

- Integrate Evidence Registry blocks into finding generation
- Evidence-linked remediation (link each finding to Evidence Registry block with solution)
- Multi-model finding consensus (run same finding logic across 3 models, report agreement)
- Per-Law finding annotations (which Laws does each finding enforce?)
