# AiVIS Audit Pipeline Empty Results - Forensic Audit Report

**Date**: 2026-09-13
**Severity**: CRITICAL - Production Impact
**Status**: Root Cause Identified, Multiple Critical Bugs Found

---

## Executive Summary

The AiVIS audit pipeline is producing thin/empty results due to **multiple critical bugs** across the execution path. The most severe issue is a **schema mismatch** in the legacy `/api/analyze` controller that causes database UPDATE queries to fail silently, leaving audits stuck in "processing" status with no intelligence stored.

**Key Findings**:
1. **CRITICAL**: Legacy `analyzeWebsite` controller references non-existent database columns
2. **CRITICAL**: `aiRoutes.ts` is not registered in `server.ts` (dead code)
3. **HIGH**: Supervisor system may suppress valid claims due to aggressive evidence validation
4. **MEDIUM**: Citation worker depends on Redis queue that may not be processing
5. **MEDIUM**: Multiple controllers exist for similar functionality, creating confusion

---

## 1. Pipeline Architecture Overview

### Actual Production Routes (Registered in server.ts)

| Route | Handler | Purpose | Status |
|-------|---------|---------|--------|
| `POST /api/analyze/compiler` | `analyzeCompilerRoutes` | Content Intelligence Engine (generates content artifacts) | ✅ Active |
| `POST /api/audit/citation` | `auditCitationRoutes` | Evidence Citation Intelligence Engine (measures citations) | ✅ Active |
| `POST /api/query-scan` | `queryScanRoutes` | Query-aware scan (delegates to intelligenceAnalyzeHandler) | ✅ Active |
| `POST /api/analyze` (legacy) | `analyzeWebsite` (aiController.ts) | **NOT REGISTERED** | ❌ Dead Code |

### Actual Analysis Flow (Production)

```
User submits URL
↓
POST /api/query-scan OR /api/audit/citation
↓
authRequired → workspaceRequired → usageGate → incrementUsage
↓
intelligenceAnalyzeHandler (query-scan) OR startCitationTest (audit/citation)
↓
[INTELLIGENCE PATH]
  scrapeWebsite() → runAnalysisEngines() → persistAuditRecord()
  → createAuditEvidenceEntry() → arbitrate() → runCitationEvolutionEngine()
  → Response with full analysis

[CITATION PATH]
  startCitationTest() → runCitationTestAsync()
  → testMultipleQueries() → testQueryCitations()
  → enqueueCitationResult() → citationWorker processes queue
  → INSERT into citation_results table
```

---

## 2. CRITICAL FINDING #1: Schema Mismatch in Legacy Controller

### Location
`server/src/controllers/aiController.ts` lines 210-228

### Issue
The `analyzeWebsite` controller attempts to UPDATE columns that **do not exist** in the `audits` table:

```sql
UPDATE audits
SET status = 'completed',
    overall_score = $1,        -- ❌ COLUMN DOES NOT EXIST
    visibility_status = $2,    -- ❌ COLUMN DOES NOT EXIST
    summary = $3,              -- ❌ COLUMN DOES NOT EXIST
    evidence = $4::jsonb,      -- ❌ COLUMN DOES NOT EXIST
    ai_provider = $5,          -- ❌ COLUMN DOES NOT EXIST
    processing_time = $6,      -- ❌ COLUMN DOES NOT EXIST
    updated_at = NOW()
WHERE id = $7 AND user_id = $8
```

### Actual audits Table Schema
From `server/src/services/postgresql.ts` line 7077:

```sql
CREATE TABLE IF NOT EXISTS audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  url TEXT NOT NULL,
  normalized_url TEXT,
  run_group_id UUID NOT NULL DEFAULT gen_random_uuid(),
  prior_run_id UUID REFERENCES audits(id) ON DELETE SET NULL,
  snapshot_kind VARCHAR(20) NOT NULL DEFAULT 'snapshot',
  visibility_score INTEGER,                    -- ✅ EXISTS
  google_ai_optimization_checklist JSONB,     -- ✅ EXISTS
  result JSONB,                                -- ✅ EXISTS (stores full analysis)
  status VARCHAR(20) DEFAULT 'completed',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ,
  CONSTRAINT audits_snapshot_kind_check CHECK (snapshot_kind IN ('snapshot', 'delta'))
)
```

### Impact
- **Database UPDATE fails** with error: `column "overall_score" does not exist`
- **Error is caught** by the catch block (line 230)
- **Catch block also fails** because it tries to UPDATE `error_message` column which also doesn't exist
- **Audit remains in 'processing' status** indefinitely
- **Response returns original audit data** without any intelligence

### Evidence
- `grep_search` for `overall_score|visibility_status|processing_time|ai_provider` in `postgresql.ts`: Only 2 matches, both in `visibility_simulations` table (different table)
- `grep_search` for `ALTER TABLE audits ADD COLUMN IF NOT EXISTS overall_score|summary|evidence`: No matches found

### Severity
**CRITICAL** - This is the primary cause of empty audit results if this controller is ever called.

---

## 3. CRITICAL FINDING #2: Dead Code - Unregistered Route

### Location
`server/src/routes/aiRoutes.ts` and `server/src/controllers/aiController.ts`

### Issue
The `aiRoutes.ts` file defines `POST /api/analyze` but is **never imported** in `server.ts`:

```bash
$ grep -r "aiRoutes" server/src/
server/src/routes/aiRoutes.ts:3:import { analyzeWebsite } from "../controllers/aiController.js";
server/src/routes/aiRoutes.ts:12:  analyzeWebsite
# No imports found in server.ts
```

### Impact
- The broken `analyzeWebsite` controller is **never executed** in production
- However, it represents a **latent bug** that will activate if anyone registers the route
- Creates confusion about which controller handles `/api/analyze`

### Severity
**HIGH** - Dead code with critical bugs that could be activated accidentally.

---

## 4. HIGH FINDING #3: Supervisor May Suppress Valid Claims

### Location
`server/src/agents/supervisor/evidence-validator.ts` and `hallucination-detector.ts`

### Issue
The supervisor system validates AI claims against crawled evidence with **aggressive thresholds**:

```typescript
// evidence-validator.ts line 167-168
const relevantItems = scoredItems
  .filter((i) => i.relevanceScore >= 0.15)  // 15% relevance threshold
  .sort((a, b) => b.relevanceScore - a.relevanceScore)
  .slice(0, 5);

const topScore = relevantItems[0]?.relevanceScore ?? 0;
const isSupported = topScore >= 0.25;  // 25% support threshold
```

```typescript
// hallucination-detector.ts line 177-191
function detectUnsupportedClaim(claim, validationResult, hallucinationThreshold) {
  if (validationResult.isSupported) return null;
  if (validationResult.confidenceAdjusted > hallucinationThreshold) return null;
  // ... flags as hallucination
}
```

### Impact
- Claims with **< 25% evidence support** are flagged as hallucinations
- Remediation engine then **suppresses or annotates** these claims
- For citation tests, the `crawledData` passed to supervisor is **empty** (line 60-65 in citationWorker.ts):
  ```typescript
  crawledData: { pageText: '', metaDescription: '', entities: [], citations: [] },
  ```
- This means **ALL citation claims will fail evidence validation** and be suppressed

### Evidence
- `citationWorker.ts` line 60-65: Empty crawledData passed to supervisor
- `evidence-validator.ts` line 129-145: Evidence pool built from empty crawledData
- `remediation-engine.ts` line 59-77: Unsupported claims → suppress_claim or annotate_gap

### Severity
**HIGH** - This is likely causing valid citation results to be suppressed before persistence.

---

## 5. MEDIUM FINDING #4: Citation Worker Queue Dependency

### Location
`server/src/infra/queues/citationQueue.ts` and `server/src/workers/citationWorker.ts`

### Issue
Citation results are persisted via a **Redis queue + worker** pattern:

1. `enqueueCitationResult()` pushes job to Redis queue
2. `citationWorker` polls queue every 500ms
3. Worker calls `supervisorIntercept()` before INSERT
4. If supervisor rejects, job goes to DLQ after 3 retries

### Potential Issues
- **Redis dependency**: If Redis is down, all citation results are lost
- **Worker must be running**: `startCitationWorker()` is called in `server.ts` line 25485
- **Supervisor gate**: Every write goes through supervisor (line 60-75 in citationWorker.ts)
- **No fallback**: If supervisor rejects, result is lost (moved to DLQ, not persisted)

### Evidence
- `citationQueue.ts` line 98-120: Enqueue logic
- `citationWorker.ts` line 36-75: Worker processing with supervisor gate
- `citationWorker.ts` line 165-185: Worker startup

### Severity
**MEDIUM** - Queue-based architecture adds complexity and failure modes.

---

## 6. MEDIUM FINDING #5: Multiple Conflicting Controllers

### Issue
Three different controllers handle audit-like functionality:

1. **`analyzeWebsite`** (aiController.ts) - Legacy, broken, not registered
2. **`intelligenceAnalyzeHandler`** (intelligenceAnalyzeController.ts) - Modern, active
3. **`startCitationTest`** (citations.controllers.ts) - Citation-focused, active

### Impact
- **Confusion** about which endpoint to use
- **Inconsistent behavior** across endpoints
- **Legacy code** remains in codebase as technical debt

### Severity
**MEDIUM** - Code maintainability issue, not a direct cause of empty results.

---

## 7. Database Forensics - What Gets Stored

### For `/api/query-scan` (intelligenceAnalyzeHandler)

**Table**: `audits`
**Columns populated**:
- `user_id`, `workspace_id`, `url`, `normalized_url`
- `run_group_id`, `prior_run_id`, `snapshot_kind`
- `tier_at_analysis`, `visibility_score`
- `google_ai_optimization_checklist` (JSONB)
- `result` (JSONB - **contains full analysis**)
- `content_hash`, `status`, `created_at`

**Evidence**: `server/src/services/auditPersistenceService.ts` line 80-105

### For `/api/audit/citation` (startCitationTest)

**Tables**: `citation_tests`, `citation_results`, `citation_prompt_ledger`
**Columns populated**:
- `citation_tests`: `user_id`, `workspace_id`, `url`, `queries`, `status`, `results`, `summary`
- `citation_results`: `citation_test_id`, `query`, `platform`, `mentioned`, `position`, `excerpt`
- `citation_prompt_ledger`: `citation_test_id`, `query`, `prompt_text`, `prompt_hash`

**Evidence**: `server/src/controllers/citations.controllers.ts` line 2270-2280

---

## 8. AI Model Execution Verification

### Models Used (from runtimeModelProfile.ts)

```typescript
const DEFAULT_RUNTIME_MODEL_PROFILE = {
  presence: 'perplexity/sonar',
  reasoning: 'openai/gpt-5-mini',
  extraction: 'google/gemini-2.5-flash-lite',
  ranking: 'openai/gpt-5-mini',
  simulation: 'openai/gpt-5-mini',
};
```

### Citation Testing Models (from citationTester.ts)

```typescript
const PLATFORM_MODEL_CANDIDATES = {
  chatgpt: openRouterCandidatesFromChain('openai/gpt-5-mini'),
  perplexity: openRouterCandidatesFromChain('perplexity/sonar'),
  claude: openRouterCandidatesFromChain('anthropic/claude-sonnet-4.5'),
  google_ai: openRouterCandidatesFromChain('google/gemini-2.5-flash'),
};
```

### Fallback Chains (from aiFallbacks.ts)

Each model has a 4-model fallback chain. If primary fails, system tries next model.

### Verification
- ✅ OpenRouter API key check exists (`openrouterPrompt` line 458)
- ✅ Timeout handling (30s default, configurable)
- ✅ Retry logic with exponential backoff
- ✅ Response validation (`assessLlmOutputQuality`)
- ✅ Telemetry recording (`recordModelInvocation`)

---

## 9. Empty/Silent Failure Pattern Search

### Patterns Searched
- `return {}` - No matches in critical paths
- `return []` - Found in `normalizeEvidenceArray` (line 49) - **returns empty array if input is not array**
- `catch {}` - Found in multiple places, mostly non-critical
- Optional chaining hiding failures - Found in `mapValidatedAuditToLegacyShape` (line 40-65)

### Critical Empty Patterns

**Pattern 1**: `normalizeEvidenceArray` returns `[]` if input is not array
```typescript
// server/src/utils/evidence.ts line 49
if (!Array.isArray(evidenceArray)) {
  return [];
}
```

**Pattern 2**: `mapValidatedAuditToLegacyShape` uses fallback strings
```typescript
// server/src/controllers/aiController.ts line 40-42
const summaryText = String(
  validatedResponse?.summary ||
  validatedResponse?.cite_ledger?.verdict ||
  'Audit completed with validated 10-dimension cite ledger output.'
).trim();
```

**Pattern 3**: Citation worker swallows errors
```typescript
// server/src/workers/citationWorker.ts line 60-65
crawledData: { pageText: '', metaDescription: '', entities: [], citations: [] },
```

---

## 10. Root Cause Analysis - First Point of Intelligence Loss

### Scenario A: User hits `/api/query-scan`

**Flow**:
1. ✅ `scrapeWebsite()` extracts HTML successfully
2. ✅ `runAnalysisEngines()` runs 3 engines (Citation, Trust, Entity)
3. ✅ `persistAuditRecord()` stores full result in `audits.result` JSONB
4. ✅ `createAuditEvidenceEntry()` records cite ledger entries
5. ✅ Response includes full analysis

**Verdict**: This path should work correctly. If results are empty, check:
- Is `scrapeWebsite()` returning data?
- Are engines failing silently?
- Is `result` JSONB being populated?

### Scenario B: User hits `/api/audit/citation`

**Flow**:
1. ✅ `startCitationTest()` creates test record
2. ✅ `runCitationTestAsync()` runs citation tests
3. ✅ `testMultipleQueries()` tests each query across platforms
4. ✅ `testQueryCitations()` calls AI models
5. ⚠️ `enqueueCitationResult()` pushes to Redis queue
6. ⚠️ `citationWorker` processes queue
7. ⚠️ `supervisorIntercept()` validates evidence
8. ⚠️ If supervisor rejects → DLQ (data lost)
9. ✅ If approved → INSERT into `citation_results`

**Verdict**: This path has **multiple failure points**:
- Redis queue failure
- Worker not running
- Supervisor rejecting valid claims (empty crawledData)
- DLQ accumulation

### Scenario C: User hits `/api/analyze` (legacy)

**Flow**:
1. ❌ Route not registered (404 error)
2. OR if registered: UPDATE fails due to missing columns

**Verdict**: This path is **completely broken**.

---

## 11. Recommended Actions

### Immediate (P0 - Blocking)

1. **Remove or fix legacy `analyzeWebsite` controller**
   - Option A: Delete `aiController.ts` and `aiRoutes.ts` (dead code)
   - Option B: Fix schema mismatch by using correct columns:
     ```sql
     UPDATE audits
     SET status = 'completed',
         visibility_score = $1,
         result = $2::jsonb,
         updated_at = NOW()
     WHERE id = $3 AND user_id = $4
     ```

2. **Fix supervisor evidence validation for citation tests**
   - Pass actual crawled data to supervisor in citationWorker
   - OR skip supervisor gate for citation results (they're already validated by citationTester)

3. **Verify citation worker is running**
   - Check Railway logs for `[CitationWorker] Started` message
   - Monitor Redis queue depth
   - Check DLQ for failed jobs

### Short-term (P1 - High Priority)

4. **Consolidate audit controllers**
   - Keep `intelligenceAnalyzeHandler` as primary
   - Keep `startCitationTest` for citation-specific flows
   - Remove legacy `analyzeWebsite`

5. **Add database migration for missing columns** (if keeping legacy)
   - Add `overall_score`, `visibility_status`, `summary`, `evidence`, `ai_provider`, `processing_time`, `error_message` to `audits` table

6. **Add monitoring for empty results**
   - Alert if `audits.result` is empty/null after completion
   - Alert if citation test completes with 0 results
   - Alert if DLQ depth > threshold

### Long-term (P2 - Technical Debt)

7. **Refactor supervisor system**
   - Make evidence validation less aggressive
   - Allow claims with partial evidence support
   - Add confidence scoring instead of binary support

8. **Add integration tests**
   - Test full pipeline from URL submission to database persistence
   - Test citation worker queue processing
   - Test supervisor gate behavior

---

## 12. Verification Queries

### Check for empty audit results
```sql
SELECT id, url, status, visibility_score, result
FROM audits
WHERE created_at > NOW() - INTERVAL '7 days'
  AND status = 'completed'
  AND (result IS NULL OR result = '{}'::jsonb)
ORDER BY created_at DESC;
```

### Check citation worker DLQ
```bash
redis-cli ZRANGE citation:dlq 0 -1 WITHSCORES
```

### Check citation test completion rates
```sql
SELECT 
  status,
  COUNT(*) as count,
  AVG(EXTRACT(EPOCH FROM (completed_at - created_at))) as avg_duration_sec
FROM citation_tests
WHERE created_at > NOW() - INTERVAL '7 days'
GROUP BY status;
```

### Check for missing intelligence in audits
```sql
SELECT 
  id,
  url,
  visibility_score,
  jsonb_array_length(result->'citation_readiness'->'data'->'citable_sections') as citable_sections,
  jsonb_array_length(result->'trust_layer'->'data'->'recommendations') as trust_recs,
  jsonb_array_length(result->'entity_graph'->'data'->'recommendations') as entity_recs
FROM audits
WHERE created_at > NOW() - INTERVAL '7 days'
  AND status = 'completed'
ORDER BY created_at DESC
LIMIT 20;
```

---

## 13. Conclusion

The audit pipeline has **multiple critical bugs** that explain the empty/thin results:

1. **Legacy controller is broken** (schema mismatch) - but not currently active
2. **Supervisor may suppress valid claims** - especially for citation tests with empty crawledData
3. **Citation worker depends on Redis + supervisor** - multiple failure points
4. **Dead code creates confusion** - legacy routes should be removed

**Most likely cause of production empty results**: The supervisor system is rejecting valid citation claims because `crawledData` is empty when passed from the citation worker. This causes claims to be flagged as hallucinations and suppressed before database persistence.

**Recommended immediate action**: Fix the supervisor gate in `citationWorker.ts` to either pass actual crawled data or skip the supervisor check for citation results (which are already validated by `citationTester.ts`).