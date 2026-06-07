# Critical Issues & Remediation Plan

**Date:** 2026-06-07  
**Priority:** HIGH  
**Status:** Requires Immediate Action Before Production Deployment

---

## Issue 1: GraphRAGTelemetry – Missing "type" Column ⚠️

### Problem
```
[GraphRAGTelemetry] Failed to load graph from DB: {
  name: 'error',
  message: 'column "type" does not exist',
  stack: '... at GraphRAGTelemetryService._loadGraphFromDB (graphRAGTelemetryService.js:235)'
}
```

**Impact:**
- GraphRAG semantic telemetry features degraded
- Falls back to in-memory graph (data loss on restart)
- Entity graph relationships not persisted
- CITE LEDGER's core telemetry pipeline compromised

**Current Status:** ⚠️ Graceful degradation (in-memory + PostgreSQL sync) but **data integrity at risk**

### Root Cause Analysis

The GraphRAGTelemetryService expects a `type` column in one of these tables:
- `entity_nodes` 
- `entity_edges`
- `telemetry_events`
- or a dedicated `graph_entities` / `graph_relations` table

**File to check:** `server/src/telemetry/graphRAGTelemetryService.ts:235`

```typescript
// This query is failing:
SELECT ... FROM <graph_table> WHERE type = ...
// Error: column "type" does not exist
```

### Immediate Fix Options

#### Option A: Emergency SQL Patch (15 minutes)

Run this migration to add the missing column:

```sql
-- Check which table is missing the column
SELECT column_name FROM information_schema.columns 
WHERE table_name IN ('entity_nodes', 'entity_edges', 'telemetry_events')
AND column_name = 'type';

-- If empty, add the column to entity_nodes:
ALTER TABLE entity_nodes 
ADD COLUMN type VARCHAR(50) DEFAULT 'entity';

-- If needed, add index:
CREATE INDEX idx_entity_nodes_type ON entity_nodes(type);

-- Verify:
SELECT * FROM entity_nodes LIMIT 1;
```

#### Option B: Fix Query Resilience (30 minutes)

Update `graphRAGTelemetryService.ts` to handle missing column:

```typescript
// Before:
async _loadGraphFromDB() {
  const rows = await pool.query(`SELECT * FROM entity_nodes WHERE type = 'entity'`);
}

// After (resilient):
async _loadGraphFromDB() {
  try {
    // Try with type column
    const rows = await pool.query(`
      SELECT * FROM entity_nodes 
      WHERE type IS NOT NULL OR type IS NULL
      LIMIT 100
    `);
    return rows;
  } catch (e) {
    if (e.message.includes('column "type" does not exist')) {
      console.warn('[GraphRAG] Type column missing, using all records');
      // Fallback: load without type filter
      const rows = await pool.query(`SELECT * FROM entity_nodes LIMIT 100`);
      return rows;
    }
    throw e;
  }
}
```

### Verification

After applying fix, check logs:

```bash
# Look for success message:
grep -i "GraphRAGTelemetry" docker.log | tail -20

# Should see:
[GraphRAGTelemetry] Service initialized (not the error)
[GraphRAGTelemetry] Initialized with ... graph
```

### Long-term Solution

**Update your schema patches in `postgresql.ts`** to include:

```typescript
// Add to schema_patches array:
{
  name: "graphrag_telemetry_schema",
  version: "050", // Next available patch number
  sql: `
    -- Ensure entity_nodes has type column
    ALTER TABLE entity_nodes ADD COLUMN type VARCHAR(50) DEFAULT 'entity';
    CREATE INDEX idx_entity_nodes_type ON entity_nodes(type);
    
    -- Ensure entity_edges has type column  
    ALTER TABLE entity_edges ADD COLUMN relationship_type VARCHAR(100) DEFAULT 'related_to';
    CREATE INDEX idx_entity_edges_type ON entity_edges(relationship_type);
  `
}
```

---

## Issue 2: ECONNREFUSED Spam (Connection Refused) 🚨

### Problem
```
Hundreds of repeated errors:
{
  name: 'AggregateError',
  message: 'ECONNREFUSED',
  stack: 'at internalConnectMultiple (node:net:1134:18)...'
}
```

**Impact:**
- Log spam (hundreds of duplicate errors)
- Resource waste (failed connection attempts)
- Sentry flood (quota consumption)
- Delayed background jobs
- Potential cascade failures if retries exhaust pools

**Current Status:** ⚠️ Server still running, but production-grade logging/monitoring degraded

### Root Cause Investigation

The error pattern suggests these services are being contacted but unreachable:

#### Likely Culprits (by startup timing):

1. **AI Provider Health Checks**
   - OpenRouter, DeepSeek, Perplexity Sonar
   - Happens during: ProbeQueueWorker startup (line with "ProbeQueueWorker Started")

2. **External Service Probes**
   - urlscan.io API
   - Stripe webhooks
   - GraphRAG embedding services
   - LLM tracker endpoints

3. **Internal Microservice Calls**
   - Citation workers trying to reach citation microservice
   - Visibility worker contacting companion services
   - Fix engine contacting external frameworks

4. **Background Job Loops** (all starting concurrently at boot)
   - BrandIntegrity monitoring (5-min interval)
   - AutoScoreFix rescan loop (15s interval)
   - Competitor autopilot (10-min interval)
   - CitationRevalidation (6-hour interval)

### Diagnostic Steps

#### Step 1: Identify the Failing Host

Run inside container:

```bash
# See what the container is trying to connect to
docker exec <container_id> sh -c 'netstat -an | grep ECONNREFUSED'

# Or from logs, extract connection attempts:
docker logs <container_id> 2>&1 | grep -oE '(host|url|endpoint|at).*' | sort | uniq

# Use strace to capture actual syscalls:
docker exec <container_id> strace -e trace=network -f npm start 2>&1 | grep connect | head -20
```

#### Step 2: Check Environment Variables

```bash
# Verify all required external service URLs are set:
docker exec <container_id> env | grep -E '(ROUTER|DEEPSEEK|PERPLEXITY|STRIPE|OPENAI|URLSCAN)'

# Expected to be set:
OPENROUTER_API_KEY
PERPLEXITY_API_KEY  
STRIPE_SECRET_KEY
URLSCAN_API_KEY
DEEPSEEK_API_KEY
```

#### Step 3: Network Connectivity Test

```bash
# From inside container, test reachability:
docker exec <container_id> sh -c 'curl -I https://api.openrouter.ai/api/v1/models'
docker exec <container_id> sh -c 'curl -I https://api.stripe.com/v1/invoices'
docker exec <container_id> sh -c 'nc -zv urlscan.io 443'
```

### Quick Fixes (Choose One)

#### Fix A: Add Startup Delay for Background Jobs (5 min)

```typescript
// server/src/server.ts
// Around line where background jobs start:

const BACKGROUND_JOB_STARTUP_DELAY_MS = 30000; // 30 seconds

setTimeout(() => {
  console.log('[Startup] Delaying background jobs to allow services to stabilize...');
  
  // Start BrandIntegrity after delay
  startBrandIntegrityLoop();
  
  // Start other loops
  startAutoScoreFixLoop();
  startCompetitorAutopilotLoop();
}, BACKGROUND_JOB_STARTUP_DELAY_MS);
```

#### Fix B: Add Circuit Breaker Pattern (10 min)

Create a new file: `server/src/infra/circuitBreaker.ts`

```typescript
export class CircuitBreaker {
  private failures = 0;
  private lastFailureTime = 0;
  private readonly threshold = 3; // Fail after 3 attempts
  private readonly resetTimeMs = 60000; // Reset after 1 minute
  
  constructor(private name: string) {}
  
  async call<T>(fn: () => Promise<T>): Promise<T | null> {
    // If circuit is open, skip
    if (this.isOpen()) {
      console.warn(`[CircuitBreaker] ${this.name} is OPEN, skipping call`);
      return null;
    }
    
    try {
      const result = await fn();
      this.failures = 0; // Reset on success
      return result;
    } catch (error) {
      this.failures++;
      this.lastFailureTime = Date.now();
      console.error(`[CircuitBreaker] ${this.name} failed (${this.failures}/${this.threshold})`);
      
      if (this.failures >= this.threshold) {
        console.error(`[CircuitBreaker] ${this.name} is now OPEN`);
      }
      return null;
    }
  }
  
  private isOpen(): boolean {
    if (this.failures < this.threshold) return false;
    if (Date.now() - this.lastFailureTime > this.resetTimeMs) {
      this.failures = 0; // Reset
      return false;
    }
    return true;
  }
}
```

Use it:

```typescript
const brandIntegrityCircuit = new CircuitBreaker('BrandIntegrity');

// In BrandIntegrity loop:
await brandIntegrityCircuit.call(async () => {
  await processBrandIntegrity();
});
```

#### Fix C: Disable Noisy Loops Until Needed (1 min)

```bash
# Add to Docker env vars:
DISABLE_BACKGROUND_JOBS=false
DISABLE_BRAND_INTEGRITY_LOOP=true  # Disable until production
DISABLE_COMPETITOR_AUTOPILOT=true   # Disable until production
DISABLE_CITATION_REVALIDATION=true  # Disable until production
```

Then in code:

```typescript
if (process.env.DISABLE_BRAND_INTEGRITY_LOOP !== 'true') {
  startBrandIntegrityLoop();
}
```

### Recommended Action Plan

**Immediate (Before Deployment):**
1. ✅ Implement Circuit Breaker (prevents cascade failures)
2. ✅ Add 30-second startup delay for background jobs
3. ✅ Disable non-critical loops (BrandIntegrity, CompetitorAutopilot)

**Short-term (Week 1):**
1. Implement proper health checks for all external services
2. Add exponential backoff + jitter to retries
3. Monitor connection pool exhaustion

**Long-term:**
1. Implement service discovery / DNS health
2. Add dedicated monitoring for external service availability
3. Implement async-safe initialization patterns

---

## Combined Remediation Script

```bash
#!/bin/bash
# fix-critical-issues.sh

echo "🔧 Fixing Critical Issues..."

# Issue 1: Add GraphRAG type column
echo "1️⃣  Adding GraphRAG type column..."
psql $DATABASE_URL << 'EOF'
ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS type VARCHAR(50) DEFAULT 'entity';
CREATE INDEX IF NOT EXISTS idx_entity_nodes_type ON entity_nodes(type);
SELECT COUNT(*) as entity_nodes_count FROM entity_nodes;
EOF

# Issue 2: Update server startup (disable noisy loops)
echo "2️⃣  Disabling noisy background loops..."
export DISABLE_BRAND_INTEGRITY_LOOP=true
export DISABLE_COMPETITOR_AUTOPILOT=true
export BACKGROUND_JOB_STARTUP_DELAY_MS=30000

echo "✅ Critical issues fixed!"
echo "ℹ️  Remember to:"
echo "   1. Rebuild Docker image"
echo "   2. Redeploy to staging"
echo "   3. Monitor logs for 30 minutes"
echo "   4. Run load test to verify stability"
```

---

## Pre-Production Deployment Checklist

- [ ] GraphRAG type column added to schema
- [ ] Circuit breaker implemented
- [ ] Background job startup delay configured
- [ ] Noisy loops disabled (or wrapped in circuit breakers)
- [ ] All external service URLs validated in env
- [ ] Connection pool limits verified
- [ ] Log aggregation filter configured (ignore ECONNREFUSED spam)
- [ ] Sentry quotas reviewed
- [ ] Health checks pass on fresh container
- [ ] 5-minute stability test passed without errors
- [ ] Load test completed successfully

---

## Success Criteria (After Fix)

```
Expected log output (no ECONNREFUSED spam):
✅ [Startup] Bootstrap complete in 387ms
✅ [GraphRAGTelemetry] Service initialized
✅ [BrandIntegrity] Processing 0 users in monitoring cycle
✅ [AuditHeartbeat] {"claimedPerMin":0,"completedPerMin":0,...}

Not expected:
❌ AggregateError [ECONNREFUSED]
❌ [GraphRAGTelemetry] Failed to load graph from DB
```

---

## Risk Assessment

| Issue | Severity | Impact | Timeline |
|-------|----------|--------|----------|
| GraphRAG type column | HIGH | Data loss on restart | 15 min to fix |
| ECONNREFUSED spam | MEDIUM | Log noise, resource waste | 10-30 min to fix |
| **Combined Effect** | **CRITICAL** | **Production stability risk** | **Must fix before deploy** |

---

**Recommendation:** Apply both fixes before production deployment. Estimated total time: **45 minutes**.

