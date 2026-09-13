# P1 Cache Isolation Audit

## Objective

Identify all locations where cache keys are built or accessed WITHOUT workspace context, to prepare for P1 tenant-scoped cache key migration.

## Current Risk

Cache keys follow pattern: `analysis:${urlHash}`

This allows:

- Workspace A analyzes URL X → caches result under hash(X)
- Workspace B analyzes URL X → **reuses cache from A** (cross-workspace leak)

## Required Pattern (P1)

`analysis:${workspaceId}:${sourceHash}:${operation}`

Example: `analysis:w_abc123:hash_xyz:citation_scan`

## Call Sites to Audit

### 1. cacheService.ts

**Current**:

```typescript
redisKey: `analysis:${urlHash}`,
```

**Status**: ✅ HELPER EXISTS (`buildTenantScopedCacheKey`)
**Action**: Apply helper at all call sites

**Callers** (need audit):

- `AnalysisCacheService.get(url)` — line ~52
- `AnalysisCacheService.set(url, value)` — line ~163
- `AnalysisCacheService.getWithStale(url)` — line ~224

---

### 2. citationTester.ts

**Pattern**: Caches citation test results
**Search**: `cacheKey`, `redis.get`, `redis.set`
**Risk**: High — citation results are workspace-sensitive

**Example**:

```typescript
const cacheKey = `citation:${entity}:${model}`;
```

**Action**: Include `workspaceId` in cache key

---

### 3. realPlatformTests.ts

**Pattern**: Caches real-world platform test results
**Search**: `real_test:${model}:${hostname}`
**Risk**: Medium — platform tests may vary by workspace auth

**Current**:

```typescript
const cacheKey = `real_test:claude:${new URL(url).hostname}`;
```

**Action**: Add `workspaceId` to key

---

### 4. firecrawlService.ts

**Pattern**: Caches scraper results
**Search**: `cacheKey(url)`
**Risk**: High — scraper output is audit-specific

**Current**:

```typescript
function cacheKey(url: string): string {
  return `firecrawl:${hashSha256Hex(url)}`;
}
```

**Action**: Add workspace context

---

### 5. geekflareService.ts

**Pattern**: Caches security header checks
**Search**: `cacheKey(kind, key)`
**Risk**: Low — likely workspace-agnostic, but verify

---

### 6. guestScanService.ts

**Pattern**: Quota tracking (not analysis cache, but verify isolation)
**Search**: `redis.set(key, ...)`
**Risk**: Medium — guest quotas may need workspace/tenant context

---

### 7. sourceTrustScoringEngine.ts

**Pattern**: Caches trust scores
**Search**: `cacheKey(url)`
**Risk**: High — trust scoring is audit-specific

**Current**:

```typescript
function cacheKey(url: string): string {
  return hashSha256Hex(`trust:${url}`);
}
```

**Action**: Include workspace/audit context

---

### 8. realtimeVisibilityEngine.ts

**Pattern**: Day-level visibility cache
**Search**: `dayKey(domain)`
**Risk**: Medium — visibility may aggregate across workspaces

---

## Verification Strategy

### Step 1: Code Search

```bash
grep -r "analysis:" server/src --include="*.ts" | grep -v test | grep -v ".spec"
grep -r "redis\.get\|redis\.set" server/src --include="*.ts" | grep -v test
grep -r "cacheKey" server/src --include="*.ts" | grep -v test
```

### Step 2: Flow Analysis

For each hit:

1. Does it include `workspaceId`? ✅ OK, ⚠️ NEEDS AUDIT
2. Is it called from audit pipeline? If yes → must include workspace
3. Can the same key be hit by different workspaces? If yes → RISK

### Step 3: Migration Priority

1. **P1-Critical**: `AnalysisCacheService` (affects all audits)
2. **P1-High**: `citationTester`, `firecrawlService`, `sourceTrustScoringEngine`
3. **P1-Medium**: `realPlatformTests`, `realtimeVisibilityEngine`, `guestScanService`
4. **P1-Low**: `geekflareService` (verify first)

## Execution Checklist

- [ ] Run code search to find all cache key patterns
- [ ] Map each pattern to its originating workspace/audit context
- [ ] Add `workspaceId` or equivalent tenant marker to each key
- [ ] Update all callers to pass workspace context
- [ ] Create migration tests (cache key format changes)
- [ ] Run regression tests on cache hit/miss behavior
- [ ] Monitor production cache effectiveness (hit ratio should stay similar)

## Expected Outcome

After P1:

- Every cache operation includes immutable workspace identity
- Cross-workspace cache reuse impossible
- Cache hit ratio remains stable (same URLs still hit)
- All 4 P0 security boundaries verified + tested
