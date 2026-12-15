# Evidence Pipeline Runtime Audit

Date: 2026-07-22

## Summary

This audit traces the modern Evidence Validation pipeline (Schema/HTML/Content validators  `createEvidenceItem()`  `FindingVerifier`  evidence ledger  scoring) and the legacy forensic evidence flow (crawler/extractor/forensic pipeline  `buildEvidence()`  legacy scoring). It confirms which code paths are active in the runtime request/worker flows and highlights risks from the current dual-path architecture.

## ACTIVE

These components are executed by the production request/workers pipeline (observed runtime calls):

| Component                                       |                                                                             Path | Runtime Entry                                                                                                              |
| ----------------------------------------------- | -------------------------------------------------------------------------------: | -------------------------------------------------------------------------------------------------------------------------- |
| Forensic pipeline entry (`runForensicPipeline`) |                                           `server/src/utils/forensicPipeline.ts` | yes  called from `createAudit` controller (`server/src/controllers/auditController.ts`) and used by some async audit flows |
| Web crawler / discovery / crawl                 |           `server/src/lib/utils/webCrawler.ts`, `server/src/utils/webCrawler.ts` | yes  called from forensic pipeline and from `auditWorker`                                                                  |
| Extract Evidence (legacy)                       | `server/src/services/audit/evidenceLedger.ts` (`extractEvidenceFromScrapedData`) | yes  used by `auditWorker` and legacy scoring flows                                                                        |
| Audit worker / job consumer                     |                                              `server/src/workers/auditWorker.ts` | yes  consumes `enqueueAuditJob` jobs and executes legacy evidence  scoring paths                                           |
| Legacy scoring engine / blend                   |  `server/src/services/scoring/engine.ts`, `server/src/services/scoringEngine.ts` | yes  used by audit worker to compute final scores stored in `audits` table                                                 |

## DORMANT (imported but not observed in production run paths)

These modern evidence-validation components exist and are wired, but I did not find evidence of them being invoked from the main production audit worker or the primary `/api/analyze` job-worker path. Their runtime call-sites are primarily the AI orchestrator tests and the ai pipeline orchestrator module.

| Component                                               |                                                                                         Path | Reason                                                                                                                                                                                                                                   |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema Validator                                        |               `server/src/services/visibility/evidenceValidation/SchemaEvidenceValidator.ts` | reachable via `EvidenceValidator.validateAll()` but that call chain is used by `verifyDetection()` in `aiPipeline/orchestrator.ts`; `runAIPipeline()` is present but only referenced by tests/benchmarks  no production enqueue observed |
| HTML Validator                                          |                 `server/src/services/visibility/evidenceValidation/HtmlEvidenceValidator.ts` | same as Schema Validator: invoked by `validateAll()`; not observed on worker main path                                                                                                                                                   |
| Content Validator                                       |              `server/src/services/visibility/evidenceValidation/ContentEvidenceValidator.ts` | same as above                                                                                                                                                                                                                            |
| EvidenceValidator.validateAll()                         |                     `server/src/services/visibility/evidenceValidation/EvidenceValidator.ts` | invoked by `verifyDetection()`; `verifyDetection()` itself is used by `aiPipeline/orchestrator.ts` (the AI orchestrator)                                                                                                                 |
| FindingVerifier.evaluateAll()                           |                       `server/src/services/visibility/evidenceValidation/FindingVerifier.ts` | exercised by tests and `aiPipeline/orchestrator` when the AI orchestrator runs; not observed in audit worker runs                                                                                                                        |
| Modern ledger adapter (visibility event/finding writer) | `server/src/services/visibility/evidenceValidation/evidenceLedger.ts`  `evidenceLedgerDb.ts` | present and DB-backed; exercised by tests and `orchestrator` flow when called, but not in main worker path during `/api/analyze` job processing observed in this code scan                                                               |

## DEAD (no runtime references found)

No clear, unreferenced files matching evidence producers were found during this scan. Many legacy utility files (`server/src/utils/*`) are heavily referenced by the forensic pipeline and worker.

## RISKS

| Issue                                                                                     | Impact                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two evidence systems (modern vs legacy) active/different scopes                           | Scoring inconsistency if both paths ever feed the same downstream consumers; provenance loss when legacy `buildEvidence()` entries lack canonical `EvidenceItem` fields (id/hash/collector) |
| Legacy `buildEvidence()` and `extractEvidenceFromScrapedData` feed production scoring now | The canonical `EvidenceItem` contract (collector, collectorVersion, stable hash) is not enforced in production scoring  reduces traceability and ledger parity                              |
| Modern pipeline currently dormant in worker path                                          | Risk of silent activation (e.g., enabling `aiPipeline` orchestrator in production) leading to duplicate findings or double writes into ledger tables unless adapters are added              |
| Unsynchronized hashing / id strategies                                                    | If legacy evidence and modern `computeEvidenceHash` disagree, merge/graphing (cite ledger, merkle leaves) may produce non-deterministic references across systems                           |

## EVIDENCE (selected call-sites discovered)

- Modern evidence validation (validators):
  - `server/src/services/visibility/evidenceValidation/SchemaEvidenceValidator.ts`
  - `server/src/services/visibility/evidenceValidation/HtmlEvidenceValidator.ts`
  - `server/src/services/visibility/evidenceValidation/ContentEvidenceValidator.ts`
  - Called by: `server/src/services/visibility/evidenceValidation/EvidenceValidator.ts` (`validateAll()`)
  - `validateAll()` invoked by: `server/src/services/visibility/evidenceValidation/FindingVerifier.ts` via `verifyDetection()` and by `server/src/services/visibility/aiPipeline/orchestrator.ts` (the AI orchestrator)

- Modern ledger persistence:
  - `server/src/services/visibility/evidenceValidation/evidenceLedger.ts`  fallback to `evidenceLedgerDb.ts` for DB writes
  - DB write functions: `recordEvent()` (writes to `audit_evidence_events`), `recordFinding()` (writes to `audit_findings`)

- Legacy forensic evidence flow (active):
  - `server/src/utils/forensicPipeline.ts` (`runForensicPipeline`)  used in `server/src/controllers/auditController.ts` (async execution for `createAudit`)
  - `server/src/lib/utils/webCrawler.ts`, `server/src/utils/contentExtractor.ts`, `server/src/utils/technicalChecker.ts`  producers that call `buildEvidence()` frequently
  - `server/src/services/audit/evidenceLedger.ts` (`extractEvidenceFromScrapedData`)  legacy extraction used by `auditWorker` and legacy ruleEngine
  - Worker: `server/src/workers/auditWorker.ts` executes extraction/merging/scoring and persists results to `audits` and citation ledger tables

## MIGRATION/REMEDIATION OPTIONS

1. If legacy path is unused: deprecate `buildEvidence()` after a staged migration and add a CI gate to prevent new legacy usage.

2. If legacy path feeds scoring (current state): implement an adapter that converts legacy evidence objects into canonical `EvidenceItem` via `createEvidenceItem()` before they contribute to scoring or ledger writes. Do not rewrite callers inline; prefer a centralized adapter at the worker ingress or merge point (e.g., `evidenceMerger` or `auditWorker` ingestion boundary).

## RECOMMENDED NEXT ACTIONS (priority)

1. Add a CI guard (pre-commit or test) that fails when:
   - A literal `new EvidenceItem({...})` or direct EvidenceItem-shaped object is created outside `server/src/services/visibility/evidenceValidation/evidenceFactory.ts` (or equivalent factory)
   - `computeEvidenceHash()` is called outside `evidenceFactory.ts` and `evidenceUtils.ts`

2. Add an adapter at the audit worker ingress that normalizes legacy evidence to canonical `EvidenceItem` before scoring/ledgering. This adapter should:
   - Call `createEvidenceItem()` with mapped fields
   - Preserve original `proof`/`raw` text in `result` for traceability

3. Schedule a controlled migration plan:
   - Phase 1: Add adapter + CI guard; keep legacy calls but ensure normalized records are what scoring and ledger see
   - Phase 2: Migrate producers (low  medium  high risk order you provided) and add tests
   - Phase 3: Deprecate `buildEvidence()` and remove after no calls remain and CI passes

## Conclusion

The current codebase uses the legacy forensic evidence flow for the primary audit/worker scoring path. The modern evidence validators and `createEvidenceItem()` pipeline are implemented and exercised by the AI orchestrator (and tests) but are not currently wired into the primary worker path that persists scored audits. Because the legacy flow is active today and lacks canonical evidence metadata, an adapter and CI guard should be implemented to ensure consistency before any broader migration.

---

If you want, I will now:

- A: Implement the CI guard (grep-based test + Vitest/unit test) to block evidence literals and disallowed compute/hash calls, or
- B: Add the adapter at `auditWorker` ingress to normalize legacy `buildEvidence()` outputs to `createEvidenceItem()` (safe, centralized), or
- C: Produce a prioritized migration plan for the producer list you supplied (lowmediumhigh risk).

Choose one and I will proceed.
