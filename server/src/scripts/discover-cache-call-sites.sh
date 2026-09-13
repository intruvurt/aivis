#!/bin/bash
# P1 Cache Isolation Discovery Script
# 
# Finds all cache key construction patterns and call sites
# Produces a dependency map for tenant-scope migration

set -e

echo "[P1-CACHE] Starting cache call-site discovery..."
echo ""

WORKDIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$WORKDIR"

# Create output directory
mkdir -p _cache_audit

# 1. Find all cache.get/set/redis operations
echo "[P1-CACHE] 1. Finding cache operations..."
grep -rn "redis\.get\|redis\.set\|cache\.get\|cache\.set" \
  server/src \
  --include="*.ts" \
  | grep -v test | grep -v ".spec" \
  | tee "_cache_audit/cache-operations.txt" \
  | wc -l | xargs echo "   Found cache operations:"

echo ""

# 2. Find all cacheKey construction patterns
echo "[P1-CACHE] 2. Finding cache key construction patterns..."
grep -rn "cacheKey\|redis:\|analysis:\|citation:\|firecrawl:\|trust:\|real_test:\|dayKey" \
  server/src \
  --include="*.ts" \
  | grep -v test | grep -v ".spec" \
  | tee "_cache_audit/cache-keys.txt" \
  | wc -l | xargs echo "   Found cache key patterns:"

echo ""

# 3. Find all const/let declarations with cache patterns
echo "[P1-CACHE] 3. Finding cache variable declarations..."
grep -rn "const.*Cache\|let.*cache\|const.*Key\|analysis:\|citation:" \
  server/src/services \
  --include="*.ts" \
  | grep -v test \
  | tee "_cache_audit/cache-variables.txt" \
  | wc -l | xargs echo "   Found cache variables:"

echo ""

# 4. Map cache sources to services
echo "[P1-CACHE] 4. Creating service map..."
echo "Cache operations by service:" > "_cache_audit/cache-by-service.txt"
echo "" >> "_cache_audit/cache-by-service.txt"

for service in cacheService citationTester realPlatformTests firecrawlService sourceTrustScoringEngine geekflareService realtimeVisibilityEngine guestScanService; do
  count=$(grep -c "$service" "_cache_audit/cache-operations.txt" 2>/dev/null || echo 0)
  if [ "$count" -gt 0 ]; then
    echo "$service: $count operations" >> "_cache_audit/cache-by-service.txt"
    grep "$service" "_cache_audit/cache-operations.txt" | head -3 >> "_cache_audit/cache-by-service.txt"
    echo "" >> "_cache_audit/cache-by-service.txt"
  fi
done

cat "_cache_audit/cache-by-service.txt"

echo ""

# 5. Identify workspace context availability
echo "[P1-CACHE] 5. Checking for workspace context in call sites..."
echo "Workspace context availability:" > "_cache_audit/workspace-context.txt"
echo "" >> "_cache_audit/workspace-context.txt"

grep -n "workspaceId\|workspace_id\|req\.user\.workspace_id" \
  server/src/services/cacheService.ts \
  server/src/services/citationTester.ts \
  2>/dev/null | tee -a "_cache_audit/workspace-context.txt" || echo "   No workspace context found yet"

echo ""

# 6. Create priority matrix
echo "[P1-CACHE] 6. Creating priority matrix..."
cat > "_cache_audit/PRIORITY_MATRIX.md" << 'EOF'
# P1 Cache Migration Priority Matrix

## CRITICAL (affects all audits, immediate risk)

### AnalysisCacheService
- File: `server/src/services/cacheService.ts`
- Pattern: `analysis:${urlHash}`
- Call sites: citationTester, realPlatformTests, analyzeController
- Workspace context: Available (from req.user)
- Risk: ALL audits can share cache across workspaces
- Migration: Add workspaceId to key

### citationTester.ts
- File: `server/src/services/citationTester.ts`
- Pattern: `citation:${entity}:${model}`
- Call sites: audit pipeline
- Workspace context: Available (from audit context)
- Risk: Citation results cached per entity/model, shared across workspaces
- Migration: Add workspaceId or auditId to key

## HIGH (sensitive data, production risk)

### firecrawlService.ts
- File: `server/src/services/firecrawlService.ts`
- Pattern: `firecrawl:${hash}`
- Risk: Scraper output (sensitive page content) shared across workspaces
- Migration: Add workspaceId to key

### sourceTrustScoringEngine.ts
- File: `server/src/services/sourceTrustScoringEngine.ts`
- Pattern: `trust:${url}`
- Risk: Trust scores calculated per URL, shared across workspaces
- Migration: Add workspaceId or auditId to key

## MEDIUM (non-sensitive or mostly isolated)

### realPlatformTests.ts
- Pattern: `real_test:${model}:${hostname}`
- Risk: Platform test results may vary by workspace auth
- Migration: Add workspaceId to key

### realtimeVisibilityEngine.ts
- Pattern: `dayKey(domain)` → visibility aggregates
- Risk: Day-level visibility may incorrectly combine workspaces
- Action: Verify aggregation scope, may need per-workspace metrics

### guestScanService.ts
- Pattern: `guest:quota:${ip}`
- Risk: Guest quotas should be per-IP, typically workspace-agnostic
- Action: Verify isolation, may be OK as-is

## LOW (safe or verified isolated)

### geekflareService.ts
- Pattern: `geekflare:${kind}:${key}`
- Risk: Security header checks are typically workspace-agnostic
- Action: Verify, may be OK as-is

---

## Migration Checklist

### Phase 1: Critical (2-3 hours)
- [ ] AnalysisCacheService: Add workspaceId to all keys
- [ ] citationTester: Add workspaceId to citation cache
- [ ] Update all callers in audit pipeline
- [ ] Run regression tests

### Phase 2: High (2-3 hours)
- [ ] firecrawlService: Add workspaceId
- [ ] sourceTrustScoringEngine: Add workspaceId
- [ ] Verify call sites have workspace context
- [ ] Run regression tests

### Phase 3: Medium (1-2 hours)
- [ ] realPlatformTests: Add workspaceId
- [ ] realtimeVisibilityEngine: Audit aggregation scope
- [ ] guestScanService: Verify isolation
- [ ] Run regression tests

### Phase 4: Verification (1 hour)
- [ ] Monitor cache hit/miss ratio in production
- [ ] Verify no cross-workspace data leakage
- [ ] Alert on unexpected cache behavior
EOF

cat "_cache_audit/PRIORITY_MATRIX.md"

echo ""
echo "[P1-CACHE] Discovery complete!"
echo "[P1-CACHE] Output files:"
echo "   - _cache_audit/cache-operations.txt"
echo "   - _cache_audit/cache-keys.txt"
echo "   - _cache_audit/cache-variables.txt"
echo "   - _cache_audit/cache-by-service.txt"
echo "   - _cache_audit/workspace-context.txt"
echo "   - _cache_audit/PRIORITY_MATRIX.md"
echo ""
echo "[P1-CACHE] Next: Review PRIORITY_MATRIX.md and start Phase 1 migration"
