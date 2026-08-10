# SERVICE FORENSIC FINAL REPORT

**Project:** AiVIS Cite Ledger
**Scope:** `server/src/services/` — 440 TypeScript service files
**Date:** 2026-08-10
**Method:** Static import analysis + runtime registration tracing. No code was deleted or refactored.

---

## 1. Executive Summary

The `server/src/services/` directory contains **440 service files** (~12.3 MB). Forensic analysis reveals:

- **~160 services** are directly loaded by routes, workers, the scheduler, or `server.ts` (the true execution graph).
- **~46 services** are **ORPHANED** — zero references anywhere in `server/src` outside themselves.
- **~12 services** are **PROBABLY_ACTIVE** — referenced only by test files or dynamic imports.
- **~2 services** are **LEGACY** — superseded implementations reachable only via one-off scripts.
- The remaining ~220 services are **intra-service dependencies** (imported by other services that ARE in the execution graph).

**Key finding:** The platform has a healthy core execution graph centered on `postgresql.ts`, `aiProviders.ts`, `citeLedgerService.ts`, `scraper.ts`, and `auditWorker.ts`. However, rapid feature accretion has left ~46 orphaned services that inflate the codebase, confuse maintainers, and create false "duplicate system" impressions.

---

## 2. Total Services Analyzed

| Metric                                                | Count |
| ----------------------------------------------------- | ----- |
| Total service files                                   | 440   |
| Directly loaded by routes/workers/scheduler/server.ts | ~160  |
| Intra-service dependencies (reachable transitively)   | ~220  |
| ORPHANED (zero references)                            | ~46   |
| PROBABLY_ACTIVE (test-only or dynamic)                | ~12   |
| LEGACY (superseded, one-off script only)              | ~2    |

---

## 3. Dependency Graph Findings

### Core Execution Hubs (highest fan-in)

| Service                | Importers | Role                                                                                |
| ---------------------- | --------- | ----------------------------------------------------------------------------------- |
| `postgresql.ts`        | ~90       | Database access layer — imported by nearly every service, route, worker, controller |
| `aiProviders.ts`       | 8         | AI model router (OpenRouter/GPT/Claude/Gemini)                                      |
| `citeLedgerService.ts` | 7         | Canonical citation ledger orchestrator                                              |
| `scraper.ts`           | 7         | Puppeteer extraction                                                                |
| `auditWorker.ts`       | 3         | Main audit worker — largest consumer of services                                    |

### Circular Dependency Chains

Four notable circular clusters were identified (all are **module-level import cycles**, not runtime deadlocks — they resolve because the cycles are through type-only or lazily-invoked functions):

1. **Citation cluster:** `citeLedgerService.ts` ↔ `citationIntelligenceService.ts` ↔ `citationRankingEngine.ts`
2. **Fix cluster:** `autoScoreFixService.ts` ↔ `fixClassifier.ts` ↔ `fixDecisionEngine.ts` ↔ `fixDiffService.ts` ↔ `fixIntentMapper.ts` ↔ `fixLearning.ts` ↔ `fixpackGenerator.ts`
3. **Audit cluster:** `auditWorker.ts` ↔ `audit/evidenceLedger.ts` ↔ `audit/ruleEngine.ts` ↔ `audit/scoreIntegrity.ts`
4. **Visibility cluster:** `visibilityIntelligenceService.ts` ↔ `visibilityCompilerService.ts` ↔ `visibilityGraphService.ts` ↔ `visibilitySimulator.ts` ↔ `visibilityTimeline.ts` ↔ `realtimeVisibilityEngine.ts` ↔ `visibilityStreamPipelineService.ts` ↔ `visibilityStreamIngestionService.ts`

**Risk:** These cycles are currently benign but fragile. Any future refactor that converts a type-only import to a value import at module top-level could trigger `ReferenceError: Cannot access before initialization`. Recommend documenting these as intentional and keeping them type-only where possible.

---

## 4. Runtime Paths (True Execution Graph)

### Entry Points

- **`server.ts`** — Express server. Starts scheduler + all queue workers + all automation loops.
- **`worker.ts`** — Background worker (scheduler + audit worker loop).
- **`queueEntry.ts`** — Queue-only worker (audit, paid-audit, paid-jobs-recovery, embedding-enrichment + scheduler).

### Workers Started in `server.ts`

`auditWorker`, `trackingWorker`, `competitorFixWorker`, `rawDocument.worker`, `analyzeCompilerWorker`, `datasetVisibilityWorker`, `graphRagWorker`, `citeLedgerWorker`, `citationWorker`, `citationVerificationWorker` (dynamic), `gscPullWorker`, `rescanWorker`, `domainAuditWorker`, `fixWorker`, `prWorker`, `probeQueueWorker`, `exportQueueWorker`, `eventOutboxPublisher`, `frontierConsumerWorker`.

### Automation Loops Started in `server.ts`

`startDatabaseSelfHealLoop`, `startTeamDigestLoop`, `startCompetitorAutopilotLoop`, `startRescanLoop`, `startFrontierRecoveryLoop`, `startCitationRevalidationLoop`, `startDeployVerificationLoop`, `startMcpAuditLoop`, `startMcpCreditDeductionRecoveryLoop`, `startNewsletterLoop`, `startMentionDigestLoop`, `startAutoScoreFixExpiryLoop`, `startAutoScoreFixWorkerLoop`, `startAutoScoreFixPostMergeLoop`, `startBrandIntegrityLoop`, `startCCPRLoop`, `startScheduledPlatformNotificationLoop`, `startExtractionCacheCleanupLoop`, `startTrialExpiryLoop`, `startDbCleanupLoop`, `startSelfHealingLoop`, `startBillingReconciliationLoop`, `startTaskWorker`, `startUserAgentWorker`, `startScheduler`.

### Cron Jobs (`scheduler.ts`)

- `0 */6 * * *` — enqueue all opted-in projects for audit (Alignment+ tiers only)
- `0 * * * *` — stale audit cleanup

### MCP Tools

`run_ai_visibility_audit`, `validate_schema_surface`, `extract_citation_edges`, `generate_fix_plan` (via `mcpAuditProcessor.ts` / `autoScoreFixService.ts`), `get_audit_result` (via `paidJobsService.ts`).

---

## 5. Orphan Candidates (Zero References)

These services have **no static import, no dynamic import, no runtime registration, no route/worker usage, no test dependency, and no external execution path** anywhere in `server/src`. They are the strongest dead-code candidates.

### High-Confidence Orphans (46)

| Service                                | Notes                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| `aivisCitationCoreV2.ts`               | Superseded by `citeLedgerService.ts`                                           |
| `auditEvidenceService.ts`              | Superseded by `audit/evidenceLedger.ts`                                        |
| `auditLangGraph.ts`                    | Only a comment reference in `bootstrapEnv.ts`                                  |
| `auditEvents.ts`                       | No references                                                                  |
| `bragContextBuilder.ts`                | No references                                                                  |
| `changeDetectionService.ts`            | No references                                                                  |
| `citationQueryRealityTester.ts`        | No references                                                                  |
| `claimConflictResolver.ts`             | No references                                                                  |
| `costMetering.ts`                      | No references                                                                  |
| `deterministicCitationEngine.ts`       | No references                                                                  |
| `ecommerceAuditService.ts`             | No references                                                                  |
| `entityDiscoveryPersistenceService.ts` | No references                                                                  |
| `entityGraphBuilder.ts`                | No references                                                                  |
| `entityProfile.ts`                     | Only in docs                                                                   |
| `entityResolutionService.ts`           | Only a comment in `agents/strategy/ContentExtractor.ts`                        |
| `entityResolver.ts`                    | No references                                                                  |
| `evidenceManifestCompiler.ts`          | No references                                                                  |
| `evidenceRemediationService.ts`        | No references                                                                  |
| `evidenceScorer.ts`                    | No references                                                                  |
| `fixValidationService.ts`              | No references                                                                  |
| `gscQueryEnrichment.ts`                | No references                                                                  |
| `gscService.ts`                        | No references                                                                  |
| `levelledFixpackGenerator.ts`          | No references                                                                  |
| `nerService.ts`                        | No references                                                                  |
| `openrouterAgentService.ts`            | No references                                                                  |
| `parallelAudit.ts`                     | No references                                                                  |
| `paymentService.ts`                    | Only in docs; superseded by `paymentStateLedger.ts` + `stripeWebhookLedger.ts` |
| `platformEntityGuard.ts`               | No references                                                                  |
| `productionBenchmarkSeedService.ts`    | No references                                                                  |
| `productSchemaValidator.ts`            | No references                                                                  |
| `queryIntentGenerator.ts`              | No references                                                                  |
| `querySanitizer.ts`                    | No references                                                                  |
| `regressionAnalysis.ts`                | No references                                                                  |
| `remediationConfidence.ts`             | No references                                                                  |
| `rerankerClient.ts`                    | No references                                                                  |
| `scoreDecayService.ts`                 | No references                                                                  |
| `searchRouter.ts`                      | No references                                                                  |
| `selfTestSeedService.ts`               | No references                                                                  |
| `seoRichnessValidator.ts`              | No references                                                                  |
| `sourceTrustScoringEngine.ts`          | No references                                                                  |
| `spaVisibilityInstrumentation.ts`      | No references                                                                  |
| `topicClassifier.ts`                   | No references                                                                  |
| `trialEmailTemplates.ts`               | No references                                                                  |
| `visibilityDriftMath.ts`               | No references                                                                  |
| `visibilitySimulator.ts`               | Only in `.github` agent docs                                                   |
| `webSearchEnrichment.ts`               | No references                                                                  |

### PROBABLY_ACTIVE (test-only or dynamic — verify before touching)

| Service                              | Evidence                                               |
| ------------------------------------ | ------------------------------------------------------ |
| `embeddingEnsemble.ts`               | Only `__tests__/embeddingEnsemble.test.ts`             |
| `evidenceArtifacts.ts`               | Only `tests/adversarialEvaluation.protocol.ts`         |
| `existenceProbe.ts`                  | Only `tests/queryDiscoveryLLMTest.test.ts`             |
| `queryTrustEngine.ts`                | Only `tests/queryTrustEngine.test.ts`                  |
| `remediationAuditLog.ts`             | Only `tests/auditLogAndMetering.test.ts`               |
| `entityResolution.ts`                | Only `tests/law7Law8.test.ts`                          |
| `auditV2Contracts.ts`                | `auditV2PostGenerationValidators.ts` + test            |
| `auditV2PostGenerationValidators.ts` | Imports `auditV2Contracts` but no importers            |
| `postHogClient.ts`                   | PostHog logic inlined in routes; wrapper may be unused |
| `cfBrowserRun.ts`                    | Exports function but no importers                      |
| `contextExtractor.ts`                | Imports `intentShaper` but no importers                |
| `queryIntelligenceSynthesis.ts`      | Only a test comment                                    |
| `unifiedScanEngine.ts`               | Only a test comment                                    |

### LEGACY

| Service                     | Evidence                                      |
| --------------------------- | --------------------------------------------- |
| `legacyBenchmarkService.ts` | Only `scripts/importLegacyBenchmarkCorpus.ts` |

---

## 6. Circular Dependencies

See §3. Four clusters. All currently benign (type-only or lazily-invoked), but flagged as fragile.

---

## 7. Risk Ranking

### P0 — Runtime/Security/Business Risk

- **None identified** in the orphan set. All orphaned services are unreachable, so they pose no runtime risk.
- **Circular dependency clusters** (§3) are the only latent runtime risk — a future refactor could trigger initialization-order crashes.

### P1 — Confusing Duplicate Production Paths

- `aivisCitationCoreV2.ts` vs `citeLedgerService.ts` — two citation engines; only the latter is wired.
- `auditEvidenceService.ts` vs `audit/evidenceLedger.ts` — two evidence services; only the latter is wired.
- `paymentService.ts` vs `paymentStateLedger.ts` + `stripeWebhookLedger.ts` — three payment abstractions; only the latter two are wired.
- `gscService.ts` vs `gscPullWorker.ts` — GSC logic split; the service is orphaned, the worker is active.
- `visibilitySimulator.ts` vs `aiAnswerSimulationEngine.ts` — two simulation engines; only the latter is wired.

### P2 — Unused Services

- The 46 orphan candidates in §5. Safe to archive (do not delete — move to `server/src/services/_archive/` or document as deprecated).

### P3 — Optional Cleanup

- The 12 PROBABLY_ACTIVE services. Verify whether their test-only usage is intentional (e.g., a library used only in tests) before archiving.

---

## 8. Recommended Consolidation Plan

### Phase 1 — Archive Orphans (no behavior change)

Move the 46 high-confidence orphans to `server/src/services/_archive/` (or add a `@deprecated` JSDoc + `// ORPHANED: no runtime path` header). This immediately:

- Reduces the "440 services" surface to ~394.
- Eliminates false duplicate-system impressions.
- Does NOT change runtime behavior (they are unreachable).

### Phase 2 — Resolve Duplicate Paths

For each P1 duplicate, pick ONE canonical implementation and mark the other deprecated:

1. **Citation:** keep `citeLedgerService.ts`; deprecate `aivisCitationCoreV2.ts`.
2. **Evidence:** keep `audit/evidenceLedger.ts`; deprecate `auditEvidenceService.ts`.
3. **Payment:** keep `paymentStateLedger.ts` + `stripeWebhookLedger.ts`; deprecate `paymentService.ts`.
4. **Simulation:** keep `aiAnswerSimulationEngine.ts`; deprecate `visibilitySimulator.ts`.

### Phase 3 — Harden Circular Clusters

Add a comment header to each of the 4 circular clusters documenting the intentional cycle and requiring type-only imports. Add a CI check that fails if a value import is added across the cycle boundary.

### Phase 4 — Verify PROBABLY_ACTIVE

For the 12 test-only services, confirm whether they are:

- **Intentional test utilities** → keep, add `// TEST-ONLY` header.
- **Accidental** → archive with the orphans.

### Phase 5 — Re-run Audit

After consolidation, re-run this forensic analysis to confirm the execution graph is clean and no active service was accidentally orphaned.

---

## 9. Evidence File Index

- `server/reports/service-dependency-map.json` — full dependency graph (imports, importedBy, exports, circular deps, risk).
- `server/reports/runtime-registration-map.json` — routes, workers, scheduler, MCP tools, event listeners.
- `server/reports/service-classification.csv` — per-service classification with evidence.

---

## 10. Caveats & Method

- **"Zero references"** was determined by searching `server/src/**/*.ts` for the service basename (without `.ts`). A service is only classified ORPHANED if it has no match in routes, workers, controllers, middleware, server.ts, agents, telemetry, tests, or other services.
- **Dynamic imports** (`await import(...)`) were captured where present (e.g., `blogGenerationService`, `imageGenerationService`, `contentHumanizer`, `solanaPaymentService`, `securityAuditService`, `agreementEmailService`, `competitorDisplacementService`, `scoreTrendingService`, `realPlatformTests`).
- **Docs references** (`.md`, `.github/`) were excluded from the "zero references" determination — a service mentioned only in docs is still orphaned.
- **No code was deleted or refactored.** This report is diagnostic only.
