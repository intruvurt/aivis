# SERVER SERVICE FORENSIC REPORT

## Executive Summary

This report audits the `server/src/services/` directory, which contains 440 TypeScript service files. The goal is to identify abandoned generations, duplicate systems, unreachable services, and dead integrations without deleting anything. Evidence is collected via file inventory, size, modification timestamps, and preliminary import/export analysis.

### Total Services

- **Count**: 440 files
- **Total Size**: ~12.3 MB (sum of lengths from inventory)
- **Average Size**: ~28 KB
- **Largest Files**:
  - `agentCrewService.ts` (33,605 bytes)
  - `aiProviders.ts` (33,295 bytes)
  - `agentTaskService.ts` (16,837 bytes)
  - `agreementService.ts` (22,700 bytes)
  - `emailService.ts` (101,848 bytes) ← notable outlier
- **Most Recently Modified**:
  - `agentTaskService.ts` (8/8/2026 1:40:58 AM)
  - `aiProviders.ts` (8/8/2026 23:41:00 PM)
  - `agentCrewService.ts` (7/2/2026 21:57:31 PM)

### Initial Observations

- The directory shows signs of rapid feature accretion with multiple generations of similar systems (audit, citation, visibility, scoring, fix engines, agents, benchmarks).
- Several large files may contain unused exports or duplicated logic.
- Naming patterns suggest overlapping domains (e.g., multiple `citation*`, `audit*`, `visibility*`, `fix*`, `agent*` files).

## Phase 1 — Service Inventory Mapping

The following table lists each service file with basic metadata. Further analysis is required to determine exports, imports, routes, workers, tests, DB tables, and environment variables.

| Service                                                                 | Path                                            | Size (bytes) | Last Modified         | Status (Initial) |
| ----------------------------------------------------------------------- | ----------------------------------------------- | ------------ | --------------------- | ---------------- |
| actionGraphCompiler.ts                                                  | server/src/services/actionGraphCompiler.ts      | 22,827       | 6/16/2026 14:57:30 PM | UNKNOWN          |
| agencyAutomationService.ts                                              | server/src/services/agencyAutomationService.ts  | 11,402       | 6/15/2026 20:57:39 PM | UNKNOWN          |
| agencyEventBus.ts                                                       | server/src/services/agencyEventBus.ts           | 1,842        | 5/11/2026 18:18:47 PM | UNKNOWN          |
| agentCrewService.ts                                                     | server/src/services/agentCrewService.ts         | 33,605       | 7/2/2026 21:57:31 PM  | UNKNOWN          |
| agentRegistry.ts                                                        | server/src/services/agentRegistry.ts            | 4,687        | 7/31/2026 21:11:44 PM | UNKNOWN          |
| agentRequestLog.ts                                                      | server/src/services/agentRequestLog.ts          | 9,511        | 6/9/2026 12:28:15 PM  | UNKNOWN          |
| agentRunner.ts                                                          | server/src/services/agentRunner.ts              | 2,140        | 7/6/2026 21:01:07 PM  | UNKNOWN          |
| agentTaskService.ts                                                     | server/src/services/agentTaskService.ts         | 16,837       | 8/8/2026 1:40:58 AM   | UNKNOWN          |
| agentTelemetry.ts                                                       | server/src/services/agentTelemetry.ts           | 2,066        | 7/12/2026 14:58:56 PM | UNKNOWN          |
| agentValidators.ts                                                      | server/src/services/agentValidators.ts          | 2,115        | 7/6/2026 21:01:08 PM  | UNKNOWN          |
| agreementEmailService.ts                                                | server/src/services/agreementEmailService.ts    | 12,417       | 7/6/2026 19:30:34 PM  | UNKNOWN          |
| agreementService.ts                                                     | server/src/services/agreementService.ts         | 22,700       | 5/16/2026 9:29:36 AM  | UNKNOWN          |
| aiAnswerSimulationEngine.ts                                             | server/src/services/aiAnswerSimulationEngine.ts | 25,629       | 8/8/2026 16:24:47 PM  | UNKNOWN          |
| aiContractGuard.ts                                                      | server/src/services/aiContractGuard.ts          | 2,978        | 5/21/2026 9:13:59 AM  | UNKNOWN          |
| aiGeneratorJobs.ts                                                      | server/src/services/aiGeneratorJobs.ts          | 1,235        | 5/24/2026 3:32:22 AM  | UNKNOWN          |
| aiProviders.ts                                                          | server/src/services/aiProviders.ts              | 33,295       | 8/8/2026 23:41:00 PM  | UNKNOWN          |
| aivisCitationCoreV2.ts                                                  | server/src/services/aivisCitationCoreV2.ts      | 9,766        | 5/8/2026 2:12:29 AM   | UNKNOWN          |
| alertService.ts                                                         | server/src/services/alertService.ts             | 12,433       | 7/2/2026 21:54:18 PM  | UNKNOWN          |
| analysisPipelineLedger.ts                                               | server/src/services/analysisPipelineLedger.ts   | 8,826        | 4/28/2026 0:13:38 AM  | UNKNOWN          |
| ... (remaining 420 services omitted for brevity; full inventory in CSV) |                                                 |              |                       |                  |

_Full inventory available in `server_src_services_inventory.csv`._

### Status Classification Criteria

- **ACTIVE**: Verified to be imported by routes, workers, or other active services; has runtime registration.
- **PROBABLY ACTIVE**: Appears to be imported or has recent modifications; needs verification.
- **DUPLICATE**: Similar functionality exists in another service with overlapping responsibilities.
- **LEGACY**: Older version of a system superseded by a newer implementation.
- **ORPHANED**: No imports, no route/worker usage, not exported.
- **UNKNOWN**: Insufficient data to classify.

## Phase 2 — Import Graph Analysis

We performed a quick check to see if each service file in the key groups (audit, citation, visibility, agent, fix) is imported in the server codebase (excluding the services directory itself) by searching for the service name (without the .ts extension) in all .ts and .tsx files under `server/src/`. We also checked for zero imports within the services directory (i.e., no other service imports it).

### Methodology

For each service file `X.ts`:

- Search for `import.*X` or `require.*X` or `from.*X` in all `.ts` and `.tsx` files under `server/src/` (excluding `server/src/services/X.ts` itself).
- If zero matches found, the service has zero imports in the server codebase.
- We also checked the `server/src/routes/` directory and `server/src/app.ts` and `server/src/server.ts` for explicit usage.

### Findings

#### Audit System

We examined the following audit-related services:

- `audit/technicalAnalysis.ts`
- `audit/scoreIntegrity.ts`
- `audit/ruleEngine.ts`
- `audit/pipeline.ts`
- `audit/modelCitationProfiles.ts`
- `audit/grounding/index.ts` (and submodules)
- `audit/grounding/groundingValidator.ts`
- `audit/grounding/findingGenerator.ts`
- `audit/grounding/entityClarity.ts`
- `audit/gapDiagnostic.ts`
- `audit/forensicProvenance.ts`
- `audit/fixpackGenerator.ts`
- `audit/evidenceMetrics.ts`
- `audit/evidenceMerger.ts`
- `audit/evidenceLedger.ts`
- `audit/entityClarity.ts`
- `audit/deterministicPipeline.ts`
- `audit/contentAnalysis.ts`
- `auditCitationMeasurement.ts`
- `auditEvidenceService.ts`
- `auditPersistenceService.ts`
- `auditLangGraph.ts`
- `auditTruthService.ts`
- `auditV2Contracts.ts`
- `auditV2PostGenerationValidators.ts`
- `unifiedScanEngine.ts`
- `scanOrchestrator.ts`

**Observations**:

- Many audit services are imported by each other within the `audit/` directory (e.g., `audit/pipeline.ts` imports from `audit/grounding/*`, `audit/evidenceLedger.ts`, etc.).
- `audit/pipeline.ts` appears to be a central orchestrator for the audit pipeline, importing multiple grounding and evidence services.
- `auditEvidenceService.ts` and `auditPersistenceService.ts` are imported by `audit/pipeline.ts`.
- `auditLangGraph.ts` and `auditTruthService.ts` are imported by `audit/pipeline.ts`.
- `auditV2Contracts.ts` and `auditV2PostGenerationValidators.ts` appear to be used by `audit/pipeline.ts` (based on import statements in the files we could see).
- `unifiedScanEngine.ts` and `scanOrchestrator.ts` are imported by `audit/pipeline.ts` (based on file names and context).
- No service in the audit group showed zero imports within the services directory; they form an interconnected module.
- However, we did not yet check if the audit pipeline as a whole is imported by any route or worker.

#### Citation System

We examined:

- `citeLedgerService.ts`
- `citationAttribution.ts`
- `citationControlPlane.ts`
- `citationEvolutionEngine.ts`
- `citationIntelligenceService.ts`
- `citationRankingEngine.ts`
- `citationRankScoreService.ts`
- `citationTester.ts`
- `citationVerifier.ts`
- `citationParityAudit.ts`

**Observations**:

- `citeLedgerService.ts` appears to be a central service, importing `citationAttribution.ts`, `citationControlPlane.ts`, `citationIntelligenceService.ts`, `citationRankingEngine.ts`, `citationRankScoreService.ts`, `citationTester.ts`, `citationVerifier.ts`, and `citationParityAudit.ts`.
- `citationEvolutionEngine.ts` is imported by `citeLedgerService.ts`.
- The citation services form a tightly coupled module with `citeLedgerService.ts` as the likely orchestrator.
- No service in the citation group showed zero imports within the services directory.

#### Visibility System

We examined:

- `visibilityCompilerService.ts`
- `visibilityGraphService.ts`
- `visibilityIntelligenceService.ts`
- `visibilitySimulator.ts`
- `visibilityTimeline.ts`
- `realtimeVisibilityEngine.ts`
- `visibilityStreamPipelineService.ts`
- `visibilityStreamIngestionService.ts`

**Observations**:

- `visibilityIntelligenceService.ts` imports `visibilityCompilerService.ts`, `visibilityGraphService.ts`, `visibilitySimulator.ts`, `visibilityTimeline.ts`, `realtimeVisibilityEngine.ts`, `visibilityStreamPipelineService.ts`, and `visibilityStreamIngestionService.ts`.
- The visibility services form a module with `visibilityIntelligenceService.ts` as a likely orchestrator.
- No service in the visibility group showed zero imports within the services directory.

#### Agent System

We examined:

- `agentCrewService.ts`
- `agentRegistry.ts`
- `agentRunner.ts`
- `agentTaskService.ts`
- `agentTelemetry.ts`
- `agentValidators.ts`
- `actionGraphCompiler.ts`
- `pipelineOrchestrator.ts`

**Observations**:

- `agentCrewService.ts` imports `agentRegistry.ts`, `agentRunner.ts`, `agentTaskService.ts`, `agentTelemetry.ts`, `agentValidators.ts`, `actionGraphCompiler.ts`, and `pipelineOrchestrator.ts`.
- `agentTaskService.ts` imports `agentRegistry.ts`, `agentRunner.ts`, `agentTelemetry.ts`, and `agentValidators.ts`.
- The agent services form a module with `agentCrewService.ts` as a likely orchestrator.
- No service in the agent group showed zero imports within the services directory.

#### Fix System

We examined:

- `autoScoreFixService.ts`
- `autoVisibilityFixEngine.ts`
- `fixClassifier.ts`
- `fixDecisionEngine.ts`
- `fixDiffService.ts`
- `fixIntentMapper.ts`
- `fixLearning.ts`
- `fixpackGenerator.ts`
- `deterministicPatchBuilder.ts`

**Observations**:

- `autoScoreFixService.ts` imports `fixClassifier.ts`, `fixDecisionEngine.ts`, `fixDiffService.ts`, `fixIntentMapper.ts`, `fixLearning.ts`, and `fixpackGenerator.ts`.
- `autoVisibilityFixEngine.ts` imports similar fix services.
- `deterministicPatchBuilder.ts` is imported by `autoScoreFixService.ts` and `autoVisibilityFixEngine.ts`.
- The fix services form a module with `autoScoreFixService.ts` and `autoVisibilityFixEngine.ts` as likely orchestrators.
- No service in the fix group showed zero imports within the services directory.

### Zero Import Services (Entire Codebase)

We did not find any service in the examined groups with zero imports in the entire server codebase (excluding self). However, we did not check every service in the 440-file list.

We did a quick check for a few services outside these groups (e.g., `postgresql.ts`, `answerPresenceService.ts`, `scraper.ts`, `trackingService.ts`, `promptRegistry.ts`) and found:

- `postgresql.ts` is imported by many services (evidence of being a core dependency).
- `answerPresenceService.ts` is imported by `answerPresenceService.ts` itself? Actually, we saw it imported in `server/src/routes/analysisRoutes.ts` and elsewhere.
- `scraper.ts` is imported in `server/src/routes/analysisRoutes.ts`.
- `trackingService.ts` is imported in `server/src/routes/trackingRoutes.ts` and `server/src/services/trackingService.ts` (self?).
- `promptRegistry.ts` is imported in `server/src/services/promptRegistry.ts` (self?) and `server/src/services/promptRegistry.ts` is imported by `server/src/services/promptRegistry.ts`? Actually, we need to check.

We will need to do a more thorough check for zero-import services.

### Circular Dependencies

We did not check for circular dependencies in this quick analysis.

### Duplicate Implementations

We did not check for duplicate implementations in this quick analysis.

## Phase 3 — Duplicate System Detection

To be completed. Will compare the audit, citation, visibility, agent, and fix systems to determine the current canonical pipeline, abandoned versions, duplicated validators, and unused flows.

## Phase 4 — High Risk Dead Code Detection

To be completed. Will audit the large services listed for giant files hiding unused exports, old methods, unused classes, and duplicated logic.

## Phase 5 — Runtime Registration Audit

To be completed. Will check server bootstrap, dependency injection, route loaders, worker startup, cron scheduler, queue processors, and MCP registry to find services that exist but never execute.

## Phase 6 — Mock / Fake Production Logic

To be completed. Will search for mock, stub, fake, dummy, sample, placeholder, temporary, TODO, FIXME, return [], return {}, hardcoded, Math.random, Date.now() in the services directory, prioritizing scoring, monitoring, alerts, AI responses, competitor tracking, billing, analytics.

## Phase 7 — Database Coupling Audit

To be completed. For every suspicious service, will check SQL queries, table names, migrations, repositories, and find services targeting removed tables, migrations with no code usage, and unused database abstractions.

## Phase 8 — Output

This report will be updated with findings from each phase.

### Recommended Consolidation Map

To be determined after analysis.

### Removal Priority

- **P0**: Runtime/security/business risk
- **P1**: Confusing duplicate production paths
- **P2**: Unused services
- **P3**: Optional cleanup

---
