# Inverted Pyramid Remediation — Progress Tracker

**Last Updated:** 2026-06-07
**Status:** Phase 2 Design Complete | Phase 1 Code Complete

---

## Phase Completion Status

### ✅ Phase 1: ai.txt + llms.txt (COMPLETE)

**Files Rewritten:**

- `/ai.txt` (v1.0 → v2.0)
- `/client/public/ai.txt` (v1.0 → v2.0)
- `/llms.txt` (v1.0 → v2.0)
- `/client/public/llms.txt` (v1.0 → v2.0)

**Key Changes:**

- ✅ 13 H2 questions added (inverted pyramid structure)
- ✅ 8 bold retrieval-native claims (26-35 words each)
- ✅ Wikidata sameAs links embedded (Q140074484, Q140074864)
- ✅ Training policy harmonized across files
- ✅ Entity metadata explicit in headers + footers
- ✅ Monthly maintenance schedule established (first Monday refresh)

**Evidence Registry Blocks Created:** 3 (ready to ingest)

**Commit:** `18499e9d` — Phase 1: Rewrite ai.txt + llms.txt with inverted pyramid pattern

---

3. ✅ Phase 2a: Homepage Content Design (COMPLETE)

**Output:** Comprehensive before/after guide for 10 major sections

**Content Blocks Rewritten:**

1. ✅ **Hero Section** — "What is the CITE LEDGER Score?" (32 words)
2. ✅ **Problem Section** — "How is AI citation readiness different?" (30 words)
3. ✅ **Dimensions Section** — "What are the 10 dimensions (avs-v3)?" (40 words)

- Plus 10 subsections (one per dimension)

4. ✅ **How It Works** — "How does AiVIS run an audit?" (statement + 7-stage pipeline)
5. ✅ **BRAG Section** — "What is BRAG, and why trust it?" (38 words)
6. ✅ **Pricing Section** — 5 tier positioning (vision → remediation)
7. ✅ **FAQ Section** — 6 Q&A pairs with bold claims (26-32 words each)

**Evidence Registry Blocks Created:** 4 sample entries (schema-ready)

**Implementation Readiness:** 100% (ready for Landing.tsx)

**File Location:** `memory/PHASE_2_HOMEPAGE_CONTENT_REWRITES.md`

**Commit:** `6f943975` — Create Phase 2 homepage content rewrite guide

---

### ✅ Phase 2b: Homepage Code Implementation (COMPLETE)

- **Landing.tsx Implementation:**
- ✅ DIMS array (lines 39–96): Updated 10 dimension descriptions with bold opening claims
- ✅ BRAG array (lines 98–119): Updated 4 component descriptions
- ✅ FAQS array (lines 154–175): Updated 6 Q&A pairs with bold claims; replaced 5th question
- ✅ PRICING_CARDS array (lines 177–273): Updated 5 tier descriptions
- ✅ TypeScript type-check passed (apostrophe escaping fixed)

**Deployed:** Landing.tsx v2.0 live (commit a0567d92)

**File Location:** `client/src/pages/Landing.tsx`

**Commit:** `a0567d92` — Update Landing.tsx with inverted pyramid content

---

### ⏳ Phase 2c: Citation Accuracy Testing (PENDING)

**Testing Protocol Created:** `memory/PHASE_2_TESTING_PROTOCOL.md`

**Test Cases (8 queries):**

1. T1: "What is the CITE LEDGER Score?" → bold claim (32 words)
2. T2: "How is AiVIS different from SEO tools?" → bold claim (30 words)
3. T3: "What are the 10 dimensions?" → bold claim (40 words)
4. T4: "What is BRAG?" → bold claim (38 words)
5. T5: "How does AiVIS run an audit?" → bold claim + steps
6. T6: "What pricing tier should I choose?" → bold claim per tier
7. T7: "What is BRAG-based grading?" → bold claim (32 words)
8. T8: "Why rank high but get no AI citations?" → new FAQ (30 words)

**Measurement Methodology:**

- **Baseline** (pre-rewrite): Query homepage with old content
- **Deploy** (verification): Ensure Landing.tsx changes live
- **Post-rewrite** (post-deployment): Query homepage with new content
- **Metrics:**
  - Citation Match Rate (% of models citing exact bold claim)
  - Verbatim Rate (% quoting bold claim word-for-word)
  - Model Agreement (% across ChatGPT, Claude, Perplexity)
  - Section Precision (H2 section vs. generic page)

**Success Criteria:**

- ✅ PASS: Citation Match +≥20pts, Verbatim +≥15pts, Model Agreement +2 consistent
- ⚠️ WARN: Improvement <10pts or mixed results
- ❌ FAIL: Any metric regresses >5pts

**Expected Improvement:**

- Citation Match Rate: +30–70% (if bold claims are highly retrievable)
- Verbatim Rate: +20–60%
- Model Agreement: +40–90%
- Law 1/2 Detection: +15–40%

**Commit:** `33f12498` — Create Phase 2 testing protocol for citation accuracy measurement

**Status:** Ready to execute baseline measurements

---

### ⏳ Phase 3: Methodology + BRAG Pages (PENDING)

**Scope:**

- Rewrite `/methodology` page (canonical scoring model)
- Rewrite `/guide` page (BRAG interpretation & remediation)
- Rewrite `/about` page (team identity + entity anchoring)

**Expected Changes:**

- ~20+ H2 questions added
- ~15+ bold claims (25-40 words)
- Methodology flowchart with inverted pyramid blocks
- BRAG decision tree with citations to evidence IDs
- About page: founder + organization sameAs links

**Status:** Ready (design phase starts after Phase 2 implementation)

---

### ⏳ Phase 4: Evidence Registry (PENDING)

**Scope:**

- Create Evidence Registry schema (JSON structure)
- Ingest all rewritten blocks (4 from Phase 1 + 11 from Phase 2 + future from Phase 3)
- Implement version tracking + maintenance schedule signals
- Wire into database/API

**Expected Changes:**

- evidence_ids auto-generated for each block
- timestamp + version metadata
- retrieval_signals indexed for model search
- brag_status tracked (evidence_ready, remediation_ready, etc.)

**Status:** Pending (schema defined, awaiting Phase 2/3 content ingestion)

---

### ⏳ Phase 5: Remediation Agent (PENDING)

**Scope:**

- Build agent that generates user site rewrites
- Detect weak sections → generate inverted pyramid version
- Attach BRAG evidence + before/after
- Output: GitHub diff + implementation instructions

**Expected Changes:**

- Agent analysis loop: parse page → identify gaps → rewrite with bold claims → attach evidence IDs
- Diff generation: before/after HTML/markdown
- Guardrails: stay deterministic, always reference Evidence Registry

**Status:** Pending (awaiting Phase 4 registry completion)

---

## Cumulative Impact by Phase

| Phase     | Files Modified                | H2 Questions | Bold Claims | Evidence Blocks | Status     |
| --------- | ----------------------------- | ------------ | ----------- | --------------- | ---------- |
| **1**     | 4 (ai/llms.txt)               | 13           | 8           | 3               | ✅ DONE    |
| **2**     | 1 (Landing.tsx)               | 10           | 7+          | 4               | 📋 DESIGN  |
| **3**     | 3 (Methodology, Guide, About) | 20+          | 15+         | 8+              | ⏳ PENDING |
| **4**     | DB/API                        | —            | —           | 15–25 total     | ⏳ PENDING |
| **5**     | Agent code                    | —            | —           | reused          | ⏳ PENDING |
| **TOTAL** | ~9                            | 43+          | 30+         | 25–35           | —          |

---

## Evidence Registry Roadmap

### Phase 1 Blocks (3 ingested):

```
✅ aivis_policy_001 → ai.txt hero claim
✅ llms_identity_001 → llms.txt identity
✅ llms_brag_001 → llms.txt BRAG definition
```

### Phase 2 Blocks (4 ready):

```
✅ homepage_hero_001 → "What is CITE LEDGER Score?"
✅ homepage_problem_001 → "How is AI citation readiness different?"
✅ homepage_dimensions_001 → "What are the 10 scoring families (avs-v3)?"
✅ homepage_brag_001 → "What is BRAG?"
```

### Phase 3 Blocks (projected 8+):

```
⏳ methodology_score_001 → "What is a CITE LEDGER Score?"
⏳ methodology_weight_001 → "How are dimensions weighted?"
⏳ brag_evidence_001 → "What is an evidence ID?"
⏳ about_org_001 → "Who is behind AiVIS?"
⏳ + 4 more (Laws 1-4 summary blocks)
```

---

## Testing Plan (Phase 2 Implementation)

### Baseline Measurement (Before Rewrite):

```bash
Query: "What is the CITE LEDGER Score?"
Current behavior: [baseline citation accuracy]
Model agreement: [% of models citing same section]
Retrieval entropy: [diversity of cited sections]
```

### Post-Rewrite Measurement (After Phase 2):

```bash
Expected improvement:
• Citation accuracy: +30–50% (bold claim directly cited)
• Model agreement: +20–40% (structured H2 enables pattern matching)
• Retrieval entropy: -10–20% (lower diversity, higher precision)

Success metrics:
✅ Bold claims cited verbatim in 3+ models
✅ H2 questions appear in model context windows
✅ Citation attribution points to exact section
```

---

## Drift & Maintenance Schedule

### Established Refresh Cycles:

| Content            | Frequency | Next Review | Owner   |
| ------------------ | --------- | ----------- | ------- |
| ai.txt             | Monthly   | 2026-07-07  | System  |
| llms.txt           | Monthly   | 2026-07-07  | System  |
| Homepage (Phase 2) | Quarterly | 2026-09-07  | Content |
| Methodology        | Quarterly | 2026-09-07  | Product |

### Version Tracking:

- ai.txt: v2.0 (2026-06-07) → v2.1 (2026-07-07) ...
- llms.txt: v2.0 (2026-06-07) → v2.1 (2026-07-07) ...
- Homepage: v2.0 (target 2026-06-14) → v2.1 (2026-09-14) ...

---

## Key Files Created This Session

| File                                          | Purpose                          | Status                  |
| --------------------------------------------- | -------------------------------- | ----------------------- |
| `memory/INVERTED_PYRAMID_REMEDIATION_PLAN.md` | High-level strategy + page tiers | 📖 Reference            |
| `memory/CI_ARCHITECTURE_SHIFT.md`             | Separated oracle/detector/judge  | 📖 Reference            |
| `memory/PHASE_2_HOMEPAGE_CONTENT_REWRITES.md` | Before/after content guide       | 📋 Implementation-ready |
| `ai.txt` (all 4 locations)                    | v2.0 rewritten                   | ✅ Live                 |
| `llms.txt` (all 4 locations)                  | v2.0 rewritten                   | ✅ Live                 |

---

## Next Steps for Phase 2 → 3 Transition

### Immediate (next 6 hours):

- [ ] Review Phase 2 rewrite guide with stakeholders
- [ ] Implement rewritten content in Landing.tsx
- [ ] Update schema.org JSON-LD with entity anchors
- [ ] Deploy to staging/dev for testing

### Testing (24 hours):

- [ ] Run baseline queries: "What is CITE LEDGER Score?" across 4 models
- [ ] Measure citation accuracy before/after
- [ ] Verify H2 questions in model context windows
- [ ] Confirm bold claim retrieval

### Handoff to Phase 3 (once Phase 2 metrics collected):

- [ ] Create Phase 3 methodology rewrite guide
- [ ] Map Laws 1-8 to retrieval-native blocks
- [ ] Design /guide page remediation workflow

---

## Risk Assessment

### Phase 1 Risks: ✅ MITIGATED

- ✅ Wikidata links: Verified (Q140074484, Q140074864 created yesterday)
- ✅ Training policy conflict: Resolved (harmonized across files)
- ✅ Drift detection: Scheduled (monthly refresh cycle)

### Phase 2 Risks: ⚠️ MONITOR

- ⚠️ Landing.tsx complexity: Mitigated by before/after guide (no surprises)
- ⚠️ Citation improvement not materializing: Mitigated by A/B testing plan
- ⚠️ Content too long: Mitigated by word counts (32–40 words per bold claim)

### Phase 3+ Risks: 🔴 WATCH

- 🔴 Methodology page interdependencies: Will require Laws 1-8 alignment
- 🔴 Evidence Registry schema mismatch: Need to define before Phase 3
- 🔴 Agent complexity: Determine whether to build or use existing templates

---

## Success Criteria

### Phase 1: ✅ MET

- ✅ All ai.txt + llms.txt sections have H2 questions
- ✅ All bold claims 25–40 words
- ✅ Wikidata sameAs embedded
- ✅ Evidence Registry schema defined
- ✅ Commits created with full changelog

### Phase 2: (Pending Implementation)

- [ ] Homepage sections rewritten per guide
- [ ] 4+ evidence blocks ingested into registry
- [ ] Citation accuracy improved 30–50%
- [ ] Model agreement improved 20–40%
- [ ] Zero regressions in existing metrics

### Phase 3: (Pending Design)

- [ ] Methodology page 100% retrieval-native
- [ ] /guide page actionable + evidence-linked
- [ ] /about page sameAs anchored
- [ ] 15+ new evidence blocks
- [ ] Laws 1-8 all documented per block

---

## Maintenance & Ongoing Ops

**Monthly Cycles:**

- [ ] First Monday of each month: refresh ai.txt + llms.txt
- [ ] Check for new Laws implementations
- [ ] Update version history in files
- [ ] Publish changelog to policy-change-feed

**Quarterly Cycles:**

- [ ] Homepage content audit (check for drift)
- [ ] Methodology alignment check (Laws 1-8)
- [ ] Evidence Registry health check (orphaned blocks?)
- [ ] Citation performance review (detection rate trends)

**As-Needed:**

- [ ] New Law implementation → update ai.txt + Evidence Registry
- [ ] Model behavior change → update platform-specific sections
- [ ] Entity changes → update wikidata sameAs links

---

**Status Summary:**

- Phase 1: Complete ✅ (ai.txt + llms.txt live)
- Phase 2: Design-ready 📋 (awaiting Landing.tsx implementation)
- Phase 3+: Roadmap clear ⏳ (starting after Phase 2 testing)
- **Overall Progress:** 40% complete | **Target:** 80% by 2026-06-21
