# Scoring Authority Migration

## Canonical scoring owner

- `server/src/services/scoringEngine.ts`

## Allowed adapters

- `server/src/lib/utils/scoringRecommendations.ts`
- `server/src/utils/scoringEngine.ts` (compatibility facade)

## Forbidden (high-level)

- Local score formulas (additive or weighted math outside canonical scorer)
- In-place accumulation into `*score` variables via `+=` in service code
- Final numeric banding/authority calculations outside the canonical scorer

## Migration status

- [x] typecheck
- [x] invariant test
- [x] CI guard updated to detect score-creation patterns
- [ ] Phase 1 — Core evidence boundary
  - [ ] `answerPresenceService.ts`
  - [ ] `schemaComplianceService.ts`
  - [ ] `privateExposureScanService.ts`
- [ ] Phase 2 — Pipeline integrity
  - [ ] `ingestionPipelineService.ts`
  - [ ] `datasetPipeline.ts`
  - [ ] `ruleEngine.ts`
- [ ] Phase 3 — Runtime consumers
  - [ ] `server.ts`
  - [ ] `analyticsRoutes.ts`
  - [ ] `entity.controllers.ts`
  - [ ] `dataset.controllers.ts`

## Classification rules (apply per-violation)

Category 1 — Delete local scoring logic

- Replace arithmetic with `scoreEvidence(evidence)` via facade.

Category 2 — Convert to evidence producer

- Emit structured evidence objects instead of final numeric scores.

Category 3 — Keep as presentation logic

- Rounding/formatting allowed (e.g., `Math.round(displayScore)`).

Category 4 — Legacy adapter only

- `calculateScores()` and similar may remain only if they translate canonical output for legacy consumers.

---

## Phase 1 — Migration map (initial entries)

1. File: server/src/services/answerPresenceService.ts

- Line number: 2257-2264 (examples)
- Matched expression: `Math.round(... * 100) / 100` and other `Math.round(...)` calls (also aggregated layers and `reduce` usage). See lines: [2257–2264].
- What it currently calculates: multiple answer-presence metrics (brand_mention_rate, prompt_coverage, ai_share_of_voice, citation_share, contextual_citation_density, sentiment_alignment_score, information_accuracy_score, ai_visibility_scoreRaw → final ai_visibility_score).
- Inputs used: internal derived signals (brandMentionRate, promptCoverage, aiShareOfVoice, citationShare, modelEvidence, topEvidence, weights). Many are aggregated earlier in the same module.
- Inputs type: derived evidence/signals (not raw page HTML) — intermediate aggregations from evidence collectors.
- Migration target: Category 1 (Delete local scoring logic) + Category 2 for evidence emission where appropriate. Convert to `collectAnswerPresenceEvidence(...)` → `scoreEvidence(evidence)`; delegate rounding/formatting to presentation.
- Test coverage affected: unit tests referencing answer-presence outputs and any snapshot tests; update `server/src/tests/*` that assert numeric values. Add unit tests for `collectAnswerPresenceEvidence()` and for facade `utils/scoringEngine` call.

2. File: server/src/services/schemaComplianceService.ts

- Line number: 154 (function `computeScore`) and callers around compute path.
- Matched expression: `function computeScore(signals...) { ... Math.round(score) }`
- What it currently calculates: schema compliance numeric score (0–100) and grade determination.
- Inputs used: raw extraction signals (jsonLdCount, schemaTypes, hasOrganization, hasWebSite, hasSearchAction, hasFaqPage, hasArticle, hasBreadcrumb, hasProduct, hasOffer, hasAuthor, hasDateModified).
- Inputs type: raw evidence (extracted from page structured data). Good candidate to act as evidence producer.
- Migration target: Category 2 (Convert to evidence producer). Keep `detectSignals` here; remove `computeScore` arithmetic and instead produce evidence items (e.g., missing Organization → evidence). Call canonical scorer plugin or pass signals to `scoreEvidence` for canonical computation.
- Test coverage affected: `server/src/tests/*` that assert schema compliance numeric values; add tests validating evidence emitted and ensure canonical scorer unit tests cover grading.

3. File: server/src/services/privateExposureScanService.ts

- Line number: 217 (`function computeScores`) and downstream rounding for `exposure_surface_score`.
- Matched expression: `domainDeductions[...] += base * dampening;` and `Math.round(100 - domainDeductions[domain])` and `Math.round(weightedTotal)`.
- What it currently calculates: per-domain security exposure scores and final `exposure_surface_score` aggregated weighted total.
- Inputs used: `findings` array — each finding is an evidence item (severity, confidence, domain, family). The function aggregates deductions by domain and applies caps/weights.
- Inputs type: raw evidence (findings) — although aggregated locally.
- Migration target: Category 1/2 hybrid. Keep domain-level deduction rules as evidence-translation logic (emit per-domain signals: deduction, count, caps), but delegate numeric normalization and overall surface scoring to canonical scorer. Alternatively, call canonical scorer with `{ domainSignals }` and let it compute final numeric bands and `exposure_surface_score`.
- Test coverage affected: private exposure scan tests and end-to-end scans; ensure dataset/worker tests updated to expect canonical score outputs and preserved banding logic.

---

## Recommended next steps (Phase 1 detailed)

1. Add `docs/scoring-authority-migration.md` (this file) to repo (committed).
2. For each Phase 1 file: add a small adaptor function `collect*Evidence()` that returns structured evidence and add unit tests for the adaptor. Keep these changes small and covered by tests.
3. Implement `scoringEngine` plugin hooks for domain-specific scorers (schema, exposure, answerPresence) or accept signals and compute canonical outputs.
4. Replace local `computeScore` calls to call `await scoreEvidence(evidence, { domain: 'schema' })` via `server/src/utils/scoringEngine.ts` facade.
5. Persist canonical outputs with `methodologyVersion` and `retrieval_context` in DB where scores are stored.
6. Run guard and unit tests; iterate until no Category 1/2 violations remain in Phase 1 files.

## Quick commands

Run the scoring guard and tests locally:

```
npm.cmd --prefix server run check:scoring-authority
npm.cmd --prefix server run test
```

If you want, I will now (optionally) prepare the minimal patches for Phase 1 files that convert computeScore→evidence emission and add facade calls. Approve and I'll implement one file at a time with tests.
