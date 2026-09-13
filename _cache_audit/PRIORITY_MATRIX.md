# P1 Cache Migration Priority Matrix

## CRITICAL (affects all audits, immediate risk)

### AnalysisCacheService

- File: `server/src/services/cacheService.ts`
- Pattern: `analysis:${urlHash}`
- Call sites: citationTester, realPlatformTests, analyzeController
- Workspace context: Available (from req.user)
- Risk: **ALL audits can share cache across workspaces**
- Migration: Add workspaceId to key
- Target pattern: `analysis:${workspaceId}:${urlHash}:scan`

### citationTester.ts

- File: `server/src/services/citationTester.ts`
- Pattern: `citation:${entity}:${model}`
- Call sites: audit pipeline (citation testing)
- Workspace context: Available (from audit context)
- Risk: **Citation results cached per entity/model, shared across workspaces**
- Migration: Add workspaceId to key
- Target pattern: `citation:${workspaceId}:${entity}:${model}`

## HIGH (sensitive data, production risk)

### firecrawlService.ts

- File: `server/src/services/firecrawlService.ts`
- Pattern: `firecrawl:${hash}`
- Risk: Scraper output (sensitive page content) shared across workspaces
- Workspace context: Available via caller context
- Migration: Add workspaceId to key
- Target pattern: `firecrawl:${workspaceId}:${hash}`

### sourceTrustScoringEngine.ts

- File: `server/src/services/sourceTrustScoringEngine.ts`
- Pattern: `trust:${url}`
- Risk: Trust scores calculated per URL, shared across workspaces
- Workspace context: Available via caller
- Migration: Add workspaceId to key
- Target pattern: `trust:${workspaceId}:${url}:score`

## MEDIUM (non-sensitive or mostly isolated)

### realPlatformTests.ts

- Pattern: `real_test:${model}:${hostname}`
- Risk: Platform test results may vary by workspace auth
- Workspace context: Verify in call site
- Migration: Add workspaceId if available

### realtimeVisibilityEngine.ts

- Pattern: `dayKey(domain)` (day-level visibility aggregates)
- Risk: May incorrectly combine multiple workspaces
- Action: Audit aggregation scope, verify isolation

### guestScanService.ts

- Pattern: `guest:quota:${ip}`
- Risk: Guest quotas should be per-IP (workspace-agnostic)
- Action: Verify isolation model, may be OK as-is

## LOW (safe or verified isolated)

### geekflareService.ts

- Pattern: `geekflare:${kind}:${key}`
- Risk: Security header checks workspace-agnostic
- Action: Verify, likely safe to leave unchanged

---

## Migration Phases

### Phase 1: CRITICAL (2-3 hours estimated)

**Impact**: Blocks all cross-workspace isolation concerns until complete

1. **AnalysisCacheService**
   - Update `getCacheKey()` to include workspaceId parameter
   - Add workspaceId to all call sites in citationTester, realPlatformTests
   - Update redis key pattern: `analysis:${workspaceId}:${urlHash}:scan`

2. **citationTester.ts**
   - Update citation cache keys to include workspaceId
   - Verify audit context carries workspace identity
   - Update redis pattern: `citation:${workspaceId}:${entity}:${model}`

3. **Testing & Verification**
   - Run: `npm run test:server -- p0-public-link-integration.test.ts`
   - Verify cache isolation test passes (Group 5)
   - Regression tests on all related services

### Phase 2: HIGH (2-3 hours estimated)

**Impact**: Protects sensitive scraper output and trust scores

1. **firecrawlService.ts**
   - Add workspaceId to all cache keys
   - Verify context availability in callers
   - Update pattern: `firecrawl:${workspaceId}:${hash}`

2. **sourceTrustScoringEngine.ts**
   - Add workspaceId to all cache keys
   - Verify caller context (usually from audit or request)
   - Update pattern: `trust:${workspaceId}:${url}:score`

3. **Testing & Verification**
   - Integration tests for trust scoring
   - Regression tests for scraper caching
   - Monitor cache hit/miss ratio

### Phase 3: MEDIUM (1-2 hours estimated)

**Impact**: Ensures medium-priority services don't create subtle cross-tenant leaks

1. **realPlatformTests.ts**
   - Verify workspace context availability
   - Add workspaceId if available

2. **realtimeVisibilityEngine.ts**
   - Audit aggregation logic
   - Verify no incorrect cross-workspace combinations

3. **guestScanService.ts**
   - Verify IP-based quotas are isolation-safe
   - Confirm workspace-agnostic design is intentional

### Phase 4: Verification (1 hour)

**Impact**: Confirms cache safety across all layers

1. Run full test suite
2. Monitor cache behavior in staging
3. Verify no cross-workspace leakage
4. Alert on anomalies

---

## Execution Checklist

### Phase 1

- [ ] Read call sites in citationTester.ts (find workspace context)
- [ ] Update AnalysisCacheService.getCacheKey()
- [ ] Update citationTester cache keys
- [ ] Add workspaceId parameter to all callers
- [ ] Run tests: `npm run test:server -- p0-public-link-integration.test.ts`
- [ ] Commit: "refactor: migrate analysis cache to tenant scope"

### Phase 2

- [ ] Update firecrawlService cache patterns
- [ ] Update sourceTrustScoringEngine cache patterns
- [ ] Run regression tests
- [ ] Commit: "refactor: migrate sensitive caches to tenant scope"

### Phase 3

- [ ] Audit realPlatformTests, realtimeVisibilityEngine, guestScanService
- [ ] Update as needed
- [ ] Run tests
- [ ] Commit: "refactor: audit and verify medium-priority cache isolation"

### Phase 4

- [ ] Full test suite
- [ ] Staging verification
- [ ] Production monitoring setup
- [ ] Commit: "test: add cross-workspace cache isolation regression"

---

## Verification Strategy

### Local Verification

1. Run integration tests with fixtures
2. Create two workspaces with same entity
3. Verify cache keys differ
4. Verify hits don't cross workspaces

### Staging Verification

1. Deploy Phase 1 changes
2. Monitor cache hit/miss ratio
3. Verify no performance degradation
4. Run load test with multiple workspaces

### Production Monitoring

1. Alert on unusual cache patterns
2. Monitor latency impact
3. Track cross-workspace access attempts
4. Verify audit logs

---

## Dependencies

**Code Dependencies**:

- Audit context must carry workspace_id
- All cache callers must have workspace context
- Request objects must preserve workspace identity

**Test Dependencies**:

- Fixture module (Track A - DONE)
- Integration tests (Track A - DONE)
- Public link isolation tests (Track A - DONE)

**Timeline**:

- Track A complete: Fixtures + 12 tests passing
- Track B Phase 1: Build this matrix (NOW)
- Track B Phase 2: Map call sites (1-2 hours)
- Track B Phase 3: Execute Phase 1 migration (2-3 hours)

Next: Run tests, then start Phase 1 migration.
