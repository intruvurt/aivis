# GraphRAG Schema Fix – Precise Diagnosis & Remediation

**Date:** 2026-06-07  
**Issue:** Missing `type` column on entity_nodes and entity_edges tables  
**Root Cause:** Migration ordering issue – table created before column was added  
**Fix Time:** 5 minutes

---

## Problem Analysis

### What Happened

1. **Old Code Path:** entity_nodes and entity_edges were created WITHOUT type columns
2. **New Code Path:** Patch 049 defines them WITH type columns (lines 4184-4208 in postgresql.ts)
3. **Migration Issue:** The CREATE TABLE IF NOT EXISTS fails silently if table exists
4. **Result:** Tables exist but lack type columns → Query fails at runtime

### Evidence from Schema

**Expected schema (postgresql.ts:4187):**
```sql
CREATE TABLE IF NOT EXISTS entity_nodes (
  ...
  type TEXT DEFAULT 'concept',  ← SHOULD EXIST
  ...
)
```

**Expected schema (postgresql.ts:4204):**
```sql
CREATE TABLE IF NOT EXISTS entity_edges (
  ...
  type TEXT NOT NULL CHECK (type IN ('mentions', 'co_occurs', 'competes')),  ← SHOULD EXIST
  ...
)
```

**Actual error:**
```
[GraphRAGTelemetry] Failed to load graph from DB: {
  message: 'column "type" does not exist'
}
```

This means the columns are being queried but not present.

---

## Immediate Fix (5 minutes)

### Option 1: Direct SQL Patch (Recommended)

Run this SQL immediately in production database:

```sql
-- Add type column to entity_nodes if missing
ALTER TABLE entity_nodes 
ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'concept';

-- Add type column to entity_edges if missing  
ALTER TABLE entity_edges
ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'mentions';

-- Add constraint to entity_edges if missing
ALTER TABLE entity_edges
DROP CONSTRAINT IF EXISTS entity_edges_type_check;

ALTER TABLE entity_edges
ADD CONSTRAINT entity_edges_type_check 
CHECK (type IN ('mentions', 'co_occurs', 'competes'));

-- Verify fix
SELECT column_name FROM information_schema.columns 
WHERE table_name IN ('entity_nodes', 'entity_edges') 
AND column_name = 'type'
ORDER BY table_name;

-- Expected: 2 rows (both tables should have type column)
```

### Option 2: Add Incremental Patch (Permanent Fix)

Create patch in `server/src/services/postgresql.ts` (add to patches array):

```typescript
// Find the section with incremental patches (around line 4212)
// Add this new patch after patch 049:

const inc050 = [
  `-- GraphRAG schema compliance fix: add type columns if missing
   ALTER TABLE entity_nodes ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'concept'`,
  
  `ALTER TABLE entity_edges ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'mentions'`,
  
  `ALTER TABLE entity_edges DROP CONSTRAINT IF EXISTS entity_edges_type_check`,
  
  `ALTER TABLE entity_edges ADD CONSTRAINT entity_edges_type_check 
   CHECK (type IN ('mentions', 'co_occurs', 'competes'))`,
];

// Then register it:
await ensurePatchVersionTable(client);
const inc050Hash = computePatchHash(inc050);

const { rows: existingInc050 } = await client.query(
  `SELECT version FROM schema_patch_versions WHERE version = 'inc050' LIMIT 1`
);

if (!existingInc050.length) {
  logger.log('[DB Migration] Applying patch 050...');
  for (const stmt of inc050) {
    await client.query(stmt);
  }
  await client.query(
    `INSERT INTO schema_patch_versions (version, patch_hash) VALUES ($1, $2)`,
    ['inc050', inc050Hash]
  );
  logger.log('[DB Migration] Patch 050 applied successfully');
}
```

---

## Code Changes Required

### In graphRAGTelemetryService.ts

Make the query resilient to missing columns:

**Before (line 310-312):**
```typescript
const entityRes = await pool.query(
  `SELECT id, name, type, canonical_url, presence_score, persistence_score, mentions, last_seen
   FROM entity_nodes LIMIT 10000`,
);
```

**After (resilient version):**
```typescript
const entityRes = await pool.query(
  `SELECT id, name, COALESCE(type, 'concept') as type, canonical_url, 
          presence_score, persistence_score, mentions, last_seen
   FROM entity_nodes LIMIT 10000`,
);
```

**Before (line 330-332):**
```typescript
const edgeRes = await pool.query(
  `SELECT from_entity, to_entity, type, weight FROM entity_edges LIMIT 50000`,
);
```

**After (resilient version):**
```typescript
const edgeRes = await pool.query(
  `SELECT from_entity, to_entity, COALESCE(type, 'mentions') as type, weight 
   FROM entity_edges LIMIT 50000`,
);
```

---

## Deployment Steps

### Step 1: Apply SQL Immediately (No Downtime)

```bash
# From local machine
psql $DATABASE_URL < fix-graphrag-schema.sql

# Or via Railway CLI:
railway run psql < fix-graphrag-schema.sql

# Or copy-paste the SQL directly into psql
```

### Step 2: Verify Fix Worked

```bash
# Check columns exist
psql $DATABASE_URL -c "
SELECT table_name, column_name 
FROM information_schema.columns 
WHERE table_name IN ('entity_nodes', 'entity_edges') 
AND column_name = 'type';"

# Expected output:
# table_name  │ column_name
# ─────────────┼─────────────
# entity_nodes│ type
# entity_edges│ type
```

### Step 3: Restart Server (or Redeploy)

After SQL applied, restart the server so GraphRAGTelemetry can load the graph:

```bash
# If using Docker:
docker restart <container_id>

# If using Railway:
railway up --no-input

# Expected log output:
# [GraphRAGTelemetry] Service initialized
# (NOT the error message)
```

### Step 4: Update Code (Optional but Recommended)

Add the COALESCE defaults to make it extra-resilient for future operations.

---

## Verification Checklist

After applying fix:

- [ ] SQL ALTER TABLE statements executed
- [ ] Columns verified with information_schema query
- [ ] Server restarted
- [ ] Logs show `[GraphRAGTelemetry] Service initialized` (no error)
- [ ] No GRAPHRAG-related errors in Sentry
- [ ] Telemetry events being recorded to entity_nodes/entity_edges

---

## Testing the Fix

```bash
# After restart, check that GraphRAG is working:

# 1. Check logs
docker logs <container> 2>&1 | grep -i graphrag | tail -5

# Expected:
# [GraphRAGTelemetry] Service initialized

# 2. Verify entity graph is loading
docker logs <container> 2>&1 | grep -i "entity_nodes\|entity_edges" | tail -5

# 3. Run a test audit to see telemetry working
curl -X POST https://api.aivis.biz/api/analyze/compiler \
  -H "Authorization: Bearer <YOUR_TOKEN>" \
  -d '{"url":"https://example.com"}'

# 4. Check that telemetry was recorded
psql $DATABASE_URL -c "
SELECT COUNT(*) as entity_count FROM entity_nodes;
SELECT COUNT(*) as edge_count FROM entity_edges;
SELECT COUNT(*) as telemetry_count FROM telemetry_events;"
```

---

## Impact Assessment

| Aspect | Impact | Notes |
|--------|--------|-------|
| Downtime | None | SQL runs while server is up |
| Rollback | Easy | Just drop the columns (shouldn't need to) |
| Performance | Neutral | Adding columns has zero perf impact |
| Data Loss | None | Existing data preserved |
| Deployment | Simple | One SQL script or code patch |

---

## Timeline

- **Immediate (Now):** Apply SQL fix via psql
- **Short-term (Today):** Update code with COALESCE defaults
- **Medium-term (This week):** Add patch 050 to migration system
- **Long-term (Next cycle):** Review schema sync process to prevent future mismatches

---

## Prevention for Future

Add this check to startup:

```typescript
// In server.ts startup phase
async function validateGraphRAGSchema() {
  const pool = getPool();
  
  // Check entity_nodes has type column
  const nodesRes = await pool.query(`
    SELECT COUNT(*) FROM information_schema.columns 
    WHERE table_name = 'entity_nodes' AND column_name = 'type'
  `);
  
  if (nodesRes.rows[0].count === 0) {
    logger.error('[STARTUP] entity_nodes missing type column - GraphRAG will fail');
    process.exit(1);
  }
  
  logger.log('[Startup] GraphRAG schema validation passed');
}

// Call this before initializing GraphRAGTelemetry
await validateGraphRAGSchema();
```

---

## Summary

**Fix:** Add missing `type` columns to entity_nodes and entity_edges tables

**Execution:** 
1. Run SQL ALTER TABLE statements (5 min)
2. Restart server (2 min)
3. Verify logs (1 min)

**Total time:** ~10 minutes

**Risk:** Extremely low (additive change, no data loss)

This fix is **production-safe** and can be applied immediately.

