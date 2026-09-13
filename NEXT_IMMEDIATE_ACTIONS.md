# Next Immediate Actions (Session Continuation)

## 🎯 PRIMARY: Run Tests (Track A Phase 3)

**Command**:

```bash
npm run test:server -- p0-public-link-integration.test.ts
```

**What This Does**:

1. Executes all 12 tests with fixture infrastructure
2. Verifies snapshot immutability (2 tests)
3. Verifies expiry enforcement (3 tests)
4. Verifies revocation enforcement (3 tests)
5. Verifies workspace isolation (3 tests)
6. Skips cache isolation test (marked `.skip`, P1 dependency)

**Expected Outcome**:

- ✅ All 12 tests pass (11 active + 1 skipped)
- Database clean between tests
- No cross-workspace leakage in assertions
- Exit code 0

**If Pass**:

```bash
git commit -m "test: prove P0 security boundaries with integration tests

Verified:
- Snapshot immutability enforced
- Expiry dates block access
- Revocation blocks access
- Workspace isolation proven

All 12 tests pass locally."
```

**If Fail**:

1. Review error message
2. Check fixture setup (workspace, user, audit creation)
3. Verify cascade delete doesn't interfere
4. Check database connection
5. Retry after fix

**Time Estimate**: 10-30 minutes (including troubleshooting)

---

## 🔄 PARALLEL: Map Cache Call-Sites (Track B Phase 2)

**Goal**: Identify where workspace_id is available for each CRITICAL cache service

**Search Locations**:

### CRITICAL Service 1: AnalysisCacheService

```bash
grep -n "redis\.get\|redis\.set" server/src/services/cacheService.ts
grep -n "AnalysisCacheService\|cacheService" server/src/services/citationTester.ts
grep -n "AnalysisCacheService\|cacheService" server/src/routes/*.ts
```

**Question**: Where is workspace_id available when cache is accessed?

- From req.user? ✓ Yes (in route handlers)
- From audit? ✓ Yes (in audit pipeline)
- From context? ? Need to verify

### CRITICAL Service 2: citationTester

```bash
grep -n "redis\|cache" server/src/services/citationTester.ts | head -20
grep -rn "citationTester" server/src/routes/
```

**Question**: Does citation context carry workspace_id?

- From audit.workspace_id? ✓ Yes
- From caller context? ? Need to verify
- Parameter available? ? Need to check signature

**Deliverable**:
Create `_cache_audit/CALL_SITE_MAP.md` with:

- Each service listed
- Each call-site identified (file:line)
- Workspace context availability noted
- Migration effort estimated

**Time Estimate**: 1-2 hours

---

## 📋 SEQUENTIAL: After Tests Pass

### Commit 2: Test Proof

```bash
git commit -m "test: prove P0 security boundaries

Executed all 12 integration tests with fixtures:
✅ Snapshot immutability (2 tests)
✅ Expiry enforcement (3 tests)
✅ Revocation enforcement (3 tests)
✅ Workspace isolation (3 tests)
⏸️  Cache isolation (1 test, .skip pending Phase 3)

Database cleanup verified between tests.
Cross-workspace isolation proven."
```

### IF NOT ALREADY DONE: Complete Track B Phase 2 Map

- Document all call-sites for CRITICAL + HIGH services
- Note workspace context availability
- Identify parameter threading needs

### Prepare for Track B Phase 3 (Cache Migrations)

- Open `_cache_audit/PRIORITY_MATRIX.md`
- Start with CRITICAL: AnalysisCacheService
- Review current code
- Plan migration (expected diff size ~50-100 lines per service)

---

## ⚡ FAST PATH (If Both Complete Soon)

If both Track A tests and Track B mapping complete today:

1. **Prepare Phase 3 PR 1: CRITICAL Migrations**
   - Update AnalysisCacheService.getCacheKey()
   - Add workspaceId parameter to all callers in citationTester, analyzeController, etc.
   - Update citationTester cache keys
   - Test: `npm run test:server -- p0-public-link-integration.test.ts` (Group 5 still skipped)
   - Commit: "refactor: migrate analysis cache to tenant scope"

2. **Prepare Phase 3 PR 2: Regression Verification**
   - Run all existing tests
   - Verify no performance degradation
   - Commit: "test: verify cache migration regression tests"

3. **Optional: Start Phase 3 PR 3: HIGH Migrations**
   - firecrawlService + sourceTrustScoringEngine (if time permits)
   - Commit: "refactor: migrate sensitive caches to tenant scope"

---

## 📊 Status Check Commands

### After Tests

```bash
# Get latest commits
git log --oneline -5

# See what we've built
ls -la _cache_audit/
ls -la server/src/tests/fixtures/

# Verify build still healthy
npm run build:server 2>&1 | tail -20
```

### After Call-Site Map

```bash
# Count cache operations
grep -r "redis\|cache" server/src/services/*.ts | grep -v test | wc -l

# See what changed
git status
```

---

## 🚨 If Stuck

### Tests Won't Run

- Check: `npm list` for dependency issues
- Check: PostgreSQL connection (test database available?)
- Check: `.env.test` or test env setup
- Fallback: Run `npm run typecheck:server` to verify code at least compiles

### Can't Find Workspace Context

- Use grep more broadly: `grep -rn "workspaceId\|workspace_id" server/src/services/`
- Check function signatures — is workspace threaded as parameter?
- Review audit model — does it carry workspace_id?
- Review request object — does req.user.workspace_id exist?

### Cache Key Pattern Unclear

- Review existing usage: `grep -n "cacheKey\|redis.get" service.ts`
- Look at tests for hints on usage pattern
- Check Redis monitoring in production (if available)

---

## 📝 Documentation Trail

**Completed**:

- ✅ 5436a600: Track A fixtures + 12 tests (executable)
- ✅ 8cae02e2: Track B Phase 1 audit + priority matrix

**In Progress**:

- ⏳ Run tests (Track A Phase 3)
- ⏳ Map call-sites (Track B Phase 2)

**Coming**:

- 🔜 Commit test results (when Phase 3 passes)
- 🔜 Commit call-site map (when Phase 2 complete)
- 🔜 CRITICAL cache migrations (Phase 3, 2-3 commits)
- 🔜 Verify + monitor (Phase 4)

---

## 🎯 Success Criteria

**This Session Continuation**:

- [ ] Tests execute successfully (all 12 pass or clear errors)
- [ ] Call-sites mapped for CRITICAL services
- [ ] Documentation updated with findings
- [ ] Ready for next session: execute cache migrations

**By End of Week**:

- [ ] CRITICAL cache migrations complete + tested
- [ ] HIGH cache migrations complete + tested
- [ ] Cross-workspace cache isolation proven
- [ ] P0 security boundary complete

---

## ⏱️ Time Breakdown

| Task               | Est. Time | Dependency      | Status          |
| ------------------ | --------- | --------------- | --------------- |
| Run tests          | 30 min    | Fixtures (DONE) | NOW             |
| Map call-sites     | 1-2 hr    | None (parallel) | Now or tomorrow |
| CRITICAL migration | 2-3 hr    | Tests pass      | Tomorrow        |
| HIGH migration     | 2-3 hr    | CRITICAL done   | Tomorrow        |
| Verify + monitor   | 1 hr      | Both done       | Later this week |

**Total Remaining**: ~7-10 hours (spread across 2-3 days)
