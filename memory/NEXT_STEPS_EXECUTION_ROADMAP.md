# Next Steps: Execution Roadmap (2026-06-07)

**Status:** All planning complete, ready for execution
**Date:** 2026-06-07
**Order:** Phase 3 Design → Audit Hardening Phase 1 → Phase 2 Testing

---

## Summary of Completed Planning

### ✅ Option 2: Phase 3 Design (COMPLETE)

**Document:** `memory/PHASE_3_METHODOLOGY_REWRITE_GUIDE.md` (560 lines)

**Three pages redesigned with inverted pyramid + Laws 1–8 alignment:**

1. **Methodology Page** (`/methodology`)
   - 11 H2 questions
   - Covers CITE LEDGER Score definition, 10 dimensions (avs-v3), determinism guarantee, BRAG framework, execution classes, grading system
   - Laws aligned: 1, 2, 3, 6, 7, 8
   - Evidence blocks: 5 created (ready for ingestion)
   - Bold claims: 32–40 words each

2. **BRAG Guide Page** (`/guide`)
   - 5 H2 questions
   - Covers BRAG definition, remediation workflow, schema addition, metadata best practices, robots.txt compliance
   - Workflow-focused (not just definition)
   - Evidence blocks: 1 created

3. **About Page** (`/about`)
   - 4 H2 questions
   - Covers founder (Ryan Mason), mission, community channels, privacy/data handling
   - Wikidata sameAs links embedded (Q140074484 org, Q140074864 founder)
   - Evidence blocks: 1 created

**Total Evidence Registry Blocks:** 7 (ready for ingestion)

**Success Criteria:**

- ✅ 15+ H2 questions with bold claims (25–40 words)
  -- ✅ All 10 dimensions (avs-v3) covered in methodology
- ✅ Laws 1–8 explicitly aligned to sections
- ✅ BRAG remediation workflow defined
- ✅ Wikidata sameAs links prepared
- ✅ Evidence blocks ready for ingestion

**Next Action:** Implement in React components (MethodologyPage.tsx, GuidePageTsx, AboutPage.tsx)

---

### ✅ Option 3: Audit Pipeline Hardening (COMPLETE DESIGN)

**Document:** `memory/AUDIT_PIPELINE_HARDENING_IMPLEMENTATION.md` (728 lines)

**Three-phase implementation to eliminate self-contamination + thin findings:**

#### Phase 1: Deeper Evidence Extraction

**Files to modify:** `server/src/services/scraper.ts`, `server/src/services/evidenceExtractor.ts`

**Changes:**

- Extend `ScrapeResult` interface with rich metadata (htmlTitle, metaDescription, ogTitle, h1Text, h2Headers, wordCount)
- Add schema extraction: `jsonLdBlocks` with types, organizationNames, sameAsUrls
- Add ai.txt fetch + parsing (version, trainingPolicy)
- Add content-signals.txt fetch + parsing
- Enrich evidence extraction to attach real values (not just booleans)
- New evidence items: ai_txt_present, content_signals_present, h1_structure, h2_structure

**Result:** Evidence contains actual extracted values, enabling deterministic finding generation

**Estimated effort:** 3–4 hours

#### Phase 2: Deterministic Finding Generator

**New file:** `server/src/services/audit/grounding/findingGenerator.ts`

**Changes:**

- Generate substantive, target-specific findings directly from evidence ledger
  -- Per-dimension logic for 10 dimensions (avs-v3) + heading structure + schema + ai.txt
- Every finding interpolates real values (incapable of generic statements)
- All findings cite specific evidence keys with non-empty values
- Return: GeneratedFinding[] with title, description, evidenceKeys, expectedImpact

**Example output:**

- Before: "site should have schema"
- After: "example.com lacks Organization schema (none detected). AI models cannot machine-read entity identity."

**Estimated effort:** 2–3 hours

#### Phase 3: Self-Contamination Guard + Validation

**New files:**

- `server/src/services/audit/grounding/selfReferenceGuard.ts`
- `server/src/services/audit/grounding/groundingValidator.ts`

**Changes:**

- Guard against AiVIS self-identity bleeding into foreign-target findings
- Sanitize any AiVIS tokens for non-aivis.biz targets
- Allow AiVIS identity for aivis.biz (dogfood path)
- Validate all findings have evidence anchors
- Quality score (0–100) based on substantiveness
- Prevent thin, generic findings from reaching user

**Estimated effort:** 2–3 hours

**Integration:** Wire into `deterministicPipeline.ts` + `scanOrchestrator.ts`

**Testing:** Golden test suite (determinism, safety, validation) + live audits

**Success Criteria:**

- ✅ All findings derived from evidence ledger
- ✅ Foreign targets receive zero AiVIS references
- ✅ AiVIS target receives proper entity validation
- ✅ Findings are substantive (per-target, actionable)
- ✅ Type-check passes (server + client)
- ✅ Golden tests verify determinism + safety

**Next Action:** Begin Phase 1 implementation (evidence enrichment)

---

### ✅ Option 1: Phase 2 Testing Infrastructure (READY TO EXECUTE)

**Documents created:**

- `memory/PHASE_2_TESTING_PROTOCOL.md` (286 lines)
- `memory/PHASE_2_TESTING_EXECUTION_GUIDE.md` (400+ lines)
- `server/src/tests/phase2-citation-testing.ts` (automated testing template)

**Testing Setup:**

- 8 test cases (T1–T8) covering rewritten homepage sections
- 3 LLM providers: ChatGPT (gpt-4.1-mini), Claude (claude-4.6-sonnet), Gemini (gemini-2.5-pro)
- Metrics: Citation Match Rate, Verbatim Rate, Model Agreement, Section Precision
- Scoring rubric: ✓ verbatim, ~ paraphrased, ✗ generic
- Success criteria: PASS/WARN/FAIL thresholds

**Measurement Approach:** Post-rewrite immediate (Landing.tsx already deployed)

**Timeline:**

- Phase 2A (measurement): ~2 hours
- Phase 2B (analysis): ~1 hour

**Execution Method:** Manual queries to ChatGPT, Claude, Gemini (capture responses, score, save to JSON)

**Next Action:** Follow `PHASE_2_TESTING_EXECUTION_GUIDE.md` to measure citation accuracy

---

## Recommended Execution Order

### Priority 1: Phase 3 Implementation (Foundation for Phase 2)

**Duration:** 2–3 days
**Effort:** High (new components, significant content)
**Blocker:** None
**Value:** Establishes Laws 1–8 evidence patterns before Phase 2 testing; provides context for citation accuracy improvements

**Steps:**

1. Implement MethodologyPage.tsx with 11 H2 questions + bold claims
2. Implement GuidePageTsx with 5 H2 questions + BRAG workflow
3. Implement AboutPageTsx with 4 H2 questions + wikidata sameAs links
4. Validate schema.org JSON-LD
5. Type-check: ✅
6. Ingest 7 evidence blocks to Evidence Registry
7. Deploy and verify links work

**Success metric:** All pages render, citations to evidence_ids work, links verified

---

### Priority 2: Audit Pipeline Hardening Phase 1 (Evidence Enrichment)

**Duration:** 1–2 days
**Effort:** Medium (code modification, new fields, parsing)
**Blocker:** None
**Value:** Richer evidence foundation for finding generation + future grounding layer

**Steps:**

1. Extend ScrapeResult interface (add metadata fields)
2. Add ai.txt + content-signals.txt fetching to scraper.ts
3. Parse ai.txt + content-signals.txt
4. Enrich evidenceExtractor.ts to capture real values
5. Add new evidence items (ai_txt, content_signals, h1, h2)
6. Type-check: ✅
7. Test: scraper still works, evidence contains actual values
8. Deploy and verify audit results include richer evidence

**Success metric:** Scraper fetches ai.txt + content-signals.txt, evidence records actual values (not just booleans), type-check passes

---

### Priority 3: Phase 2 Citation Accuracy Testing

**Duration:** 3–4 hours
**Effort:** Low (manual queries, spreadsheet-style data entry)
**Blocker:** Requires Phase 3 to be deployed (so models can cite new content)
**Value:** Validates inverted pyramid pattern improves citation accuracy across models

**Steps:**

1. Open 3 browser tabs: ChatGPT, Claude, Gemini
2. For each test case (T1–T8):
   - Paste query to all 3 models
   - Wait for responses
   - Score citation match + verbatim rate
   - Record in JSON template
3. Aggregate results
4. Calculate improvement: post-rewrite vs. estimated baseline
5. Write Phase 2 report with findings
6. Update progress tracker

**Success metric:** Citation Match Rate +≥20pts, Verbatim Rate +≥15pts, Model Agreement +2 consistent models

---

### Priority 4: Audit Pipeline Hardening Phase 2–3 (Finding Generation + Guard)

**Duration:** 2–3 days
**Effort:** High (new modules, complex logic, extensive testing)
**Blocker:** Phase 1 complete
**Value:** Eliminates self-contamination, generates substantive findings

**Steps:**

1. Implement findingGenerator.ts (per-dimension logic)
2. Implement selfReferenceGuard.ts (contamination detection)
3. Implement groundingValidator.ts (evidence anchor validation)
4. Create golden test suite
5. Wire into deterministicPipeline.ts + scanOrchestrator.ts
6. Test on foreign target (example.com) — verify zero AiVIS refs
7. Test on AiVIS target (aivis.biz) — verify entity validation
8. Type-check: ✅
9. Deploy and monitor

**Success metric:** Foreign targets receive zero AiVIS references, findings are substantive (per-target, actionable), type-check passes

---

## Timeline Summary

| Week                      | Task                                           | Status                    |
| ------------------------- | ---------------------------------------------- | ------------------------- |
| **This week (Jun 7–13)**  | Phase 3 implementation (Method/Guide/About)    | 🚀 Ready to start         |
| **This week (Jun 7–13)**  | Audit hardening Phase 1 (evidence enrichment)  | 🚀 Ready to start         |
| **This week (Jun 7–13)**  | Phase 2 testing (citation accuracy)            | ⏳ After Phase 3 deploys  |
| **Next week (Jun 14–20)** | Audit hardening Phase 2–3 (finding generation) | ⏳ After Phase 1 complete |
| **Target complete**       | All 3 options shipped                          | **Jun 21, 2026**          |

---

## Files Ready for Execution

### Phase 3 Design

- ✅ `memory/PHASE_3_METHODOLOGY_REWRITE_GUIDE.md` (11 H2 questions, 5 evidence blocks for Methodology)
- ✅ Full guide for BRAG Guide page (5 H2 questions, 1 evidence block)
- ✅ Full guide for About page (4 H2 questions, 1 evidence block, wikidata links)

### Audit Hardening Design

- ✅ `memory/AUDIT_PIPELINE_HARDENING_IMPLEMENTATION.md` (3 phases, detailed code changes, golden tests)

### Phase 2 Testing Ready

- ✅ `memory/PHASE_2_TESTING_PROTOCOL.md` (8 test cases, metrics, success criteria)
- ✅ `memory/PHASE_2_TESTING_EXECUTION_GUIDE.md` (step-by-step manual testing guide)
- ✅ `server/src/tests/phase2-citation-testing.ts` (automated test template)

---

## Recent Commits

| Commit   | Message                                             |
| -------- | --------------------------------------------------- |
| 99620f35 | Update TermsPage.tsx (fixed TIER_LIMITS error)      |
| 0fb21f76 | Add Phase 2 testing infrastructure                  |
| ded783d0 | Create Phase 3 methodology rewrite guide            |
| 70547b9d | Create audit pipeline hardening implementation plan |

---

## Decision Points for Next Session

1. **Phase 3 Implementation Approach:**
   - Option A: Implement all 3 pages (Methodology, Guide, About) at once
   - Option B: Implement Methodology first, then Guide + About
   - Recommendation: **Option B** (Methodology is largest, gets feedback early)

2. **Audit Hardening Rollout:**
   - Option A: Ship all 3 phases together after testing
   - Option B: Ship Phase 1 only (evidence enrichment), Phase 2–3 follow in separate cycle
   - Recommendation: **Option B** (Phase 1 is low-risk, provides value independently)

3. **Phase 2 Testing Timing:**
   - Wait until Phase 3 deployed (so models can cite new content)
   - Or run immediately (measure current baseline, then re-test after Phase 3)
   - Recommendation: **Wait for Phase 3** (ensures we're testing the full inverted pyramid impact)

---

## Success Metrics (By Jun 21, 2026)

- ✅ Phase 3 methodology page live with 11 H2 questions + 7 evidence blocks
- ✅ Phase 3 BRAG guide live with 5 H2 questions + remediation workflow
- ✅ Phase 3 About page live with wikidata sameAs links
- ✅ Audit hardening Phase 1 complete (evidence enrichment)
- ✅ Phase 2 citation testing complete (measurement + report)
- ✅ Citation Match Rate improved ≥20 points
- ✅ Zero regressions in existing functionality

---

## Ready to Execute?

**When you're ready to start, I can:**

1. **Start Phase 3 Implementation:** Create MethodologyPage.tsx with inverted pyramid structure
2. **Start Audit Hardening Phase 1:** Extend scraper.ts + evidenceExtractor.ts with rich metadata
3. **Execute Phase 2 Testing:** Query ChatGPT, Claude, Gemini for citation accuracy measurement
4. **Any combination of the above** in parallel

What would you like to tackle first?
