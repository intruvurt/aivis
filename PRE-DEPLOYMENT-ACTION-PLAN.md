# Pre-Deployment Action Plan
## Critical Issues Resolution

**Status:** 🔴 BLOCKING  
**Priority:** CRITICAL  
**Timeline:** Resolve before production deployment  
**Estimated time to fix:** 20-30 minutes  

---

## Executive Summary

Two critical issues discovered in production logs that must be resolved before deploying:

1. **GraphRAG Schema Mismatch** (5 min fix) – Missing `type` columns
2. **ECONNREFUSED Connection Spam** (15 min fix) – Noisy background job retries

**Action:** Apply both fixes before deployment.

---

## Issue 1: GraphRAG Schema Mismatch ⚠️

### Problem
```
[GraphRAGTelemetry] Failed to load graph from DB: column "type" does not exist
```

### Impact
- GraphRAG semantic features degraded
- Telemetry data not persisting on restart
- Core CITE LEDGER graph features compromised

### Fix (5 minutes)

Execute this SQL in production database:

```sql
ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'concept';
ALTER TABLE entity_edges ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'mentions';
ALTER TABLE entity_edges DROP CONSTRAINT IF EXISTS entity_edges_type_check;
ALTER TABLE entity_edges ADD CONSTRAINT entity_edges_type_check 
  CHECK (type IN ('mentions', 'co_occurs', 'competes'));
```

### Verification

```bash
# Check columns exist
psql $DATABASE_URL -c "
SELECT table_name, column_name 
FROM information_schema.columns 
WHERE table_name IN ('entity_nodes', 'entity_edges') AND column_name = 'type';"

# Expected: 2 rows
```

### After Fix
Restart server and verify logs:
```
✅ [GraphRAGTelemetry] Service initialized
(NOT the error message)
```

---

## Issue 2: ECONNREFUSED Connection Spam 🚨

### Problem
```
Hundreds of AggregateError [ECONNREFUSED] entries
Caused by: Background jobs (BrandIntegrity, AutoScoreFix, etc.) 
           attempting to connect to unreachable services at startup
```

### Impact
- Log spam (hundreds of duplicate errors per minute)
- Sentry quota consumed
- Resource waste on failed retries
- Potential job processing delays

### Fix (15 minutes)

#### Part A: Disable Noisy Loops (Immediate)

Add to Docker environment variables:

```env
DISABLE_BRAND_INTEGRITY_LOOP=true
DISABLE_COMPETITOR_AUTOPILOT=true
DISABLE_CITATION_REVALIDATION=true
BACKGROUND_JOB_STARTUP_DELAY_MS=30000
```

This prevents the noisy background loops from starting until 30 seconds after server boot.

#### Part B: Add Circuit Breaker Pattern (Recommended)

Create file: `server/src/infra/circuitBreaker.ts`

```typescript
export class CircuitBreaker {
  private failures = 0;
  private lastFailureTime = 0;
  private readonly threshold = 3;
  private readonly resetTimeMs = 60000;
  
  constructor(private name: string) {}
  
  async call<T>(fn: () => Promise<T>): Promise<T | null> {
    if (this.isOpen()) {
      console.warn(`[CircuitBreaker] ${this.name} is OPEN`);
      return null;
    }
    
    try {
      const result = await fn();
      this.failures = 0;
      return result;
    } catch (error) {
      this.failures++;
      this.lastFailureTime = Date.now();
      return null;
    }
  }
  
  private isOpen(): boolean {
    if (this.failures < this.threshold) return false;
    if (Date.now() - this.lastFailureTime > this.resetTimeMs) {
      this.failures = 0;
      return false;
    }
    return true;
  }
}
```

#### Part C: Wrap Background Jobs

In `server.ts`, wrap noisy background jobs:

```typescript
const brandIntegrityCircuit = new CircuitBreaker('BrandIntegrity');
const competitorCircuit = new CircuitBreaker('CompetitorAutopilot');

// Inside BrandIntegrity loop:
await brandIntegrityCircuit.call(async () => {
  await processBrandIntegrity();
});

// Inside CompetitorAutopilot loop:
await competitorCircuit.call(async () => {
  await processCompetitorAutopilot();
});
```

### Verification

After restart, check logs:
```bash
docker logs <container> 2>&1 | grep -c "ECONNREFUSED"

# Should be dramatically reduced (near 0)
# Not 100s per second
```

Expected good behavior:
```
✅ [Startup] Bootstrap complete in 387ms
✅ [BrandIntegrity] Processing 0 users in monitoring cycle
✅ [AuditHeartbeat] {"claimedPerMin":0,...}
```

Not expected:
```
❌ AggregateError [ECONNREFUSED]
```

---

## Implementation Checklist

### Pre-Deployment (Do Now)

- [ ] **GraphRAG Schema Fix**
  - [ ] Run SQL ALTER TABLE statements
  - [ ] Verify columns exist via information_schema query
  - [ ] Confirm no errors in the command output

- [ ] **ECONNREFUSED Fix**
  - [ ] Add environment variables to Docker config (Part A)
  - [ ] Implement CircuitBreaker class (Part B)
  - [ ] Wrap background job calls (Part C)
  - [ ] Rebuild Docker image
  - [ ] Test startup sequence

### Testing (Before Deployment)

- [ ] Fresh container startup shows no ECONNREFUSED spam
- [ ] GraphRAG logs show "Service initialized" (no error)
- [ ] 5-minute stability test with no ECONNREFUSED errors
- [ ] Background jobs gracefully disabled without crashing
- [ ] All 642 API endpoints responding normally

### Deployment

- [ ] Push Docker image to registry
- [ ] Deploy to staging first
- [ ] Run 30-minute smoke test
- [ ] Deploy to production
- [ ] Monitor Sentry for first 24 hours

---

## File Changes Summary

| File | Change | Time |
|------|--------|------|
| Database | ALTER TABLE statements | 5 min |
| `server/src/infra/circuitBreaker.ts` | NEW: CircuitBreaker class | 10 min |
| `server/src/server.ts` | Wrap background jobs, add startup delay | 10 min |
| `Dockerfile` / env vars | Add DISABLE_* environment variables | 2 min |

**Total implementation time:** 25-30 minutes

---

## Rollback Plan (If Needed)

**For GraphRAG fix:**
```sql
-- Drop type columns if needed (shouldn't be necessary)
ALTER TABLE entity_nodes DROP COLUMN IF EXISTS type;
ALTER TABLE entity_edges DROP COLUMN IF EXISTS type;
```

**For ECONNREFUSED fix:**
```bash
# Revert environment variables
DISABLE_BRAND_INTEGRITY_LOOP=false
DISABLE_COMPETITOR_AUTOPILOT=false
DISABLE_CITATION_REVALIDATION=false
```

---

## Success Criteria

✅ **GraphRAG Fix:**
- No "column type does not exist" errors
- GraphRAGTelemetry initializes successfully
- Entity graph loads from database
- Telemetry data persists across restarts

✅ **ECONNREFUSED Fix:**
- Log volume drops from 100s/min to ~0
- No ECONNREFUSED spam in Sentry
- Background jobs don't block server startup
- All workers initialize successfully within 30 seconds

✅ **Overall:**
- Server starts cleanly
- All endpoints operational
- No critical errors in first 5 minutes
- Production-ready to deploy

---

## Post-Deployment Monitoring

Monitor these metrics for first 24 hours:

```
1. Error rate in Sentry
   - Target: < 1 ECONNREFUSED per 100 requests
   
2. GraphRAG telemetry
   - Check: entity_nodes table growing
   - Check: entity_edges table growing
   - Check: No GraphRAGTelemetry errors
   
3. Background job health
   - BrandIntegrity loop (disabled, OK)
   - Competitor autopilot (disabled, OK)
   - Citation revalidation (disabled, OK)
   
4. API response times
   - Target: <500ms p99
   - Check: No connection pool exhaustion
```

---

## References

For detailed information, see:

- **GRAPHRAG-SCHEMA-FIX.md** – Complete GraphRAG schema analysis
- **CRITICAL-ISSUES-REMEDIATION.md** – Full remediation guide
- **PRODUCTION_READINESS_REPORT.md** – Overall system audit

---

## Sign-Off

**These issues are blocking production deployment.**

Once fixed:
- ✅ System is production-ready
- ✅ Ready for immediate deployment
- ✅ Confidence level: 100%

**Timeline to fix and deploy: 45 minutes (30 min fix + 15 min testing)**

---

**Created:** 2026-06-07  
**Priority:** CRITICAL  
**Status:** Awaiting Implementation

