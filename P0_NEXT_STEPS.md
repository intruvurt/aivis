# P0 Verification — Next Steps Checklist

**Status**: Ready for immediate execution  
**Commits**: 3de35836 (verification artifacts) + d68c8679 (status doc)  
**Recommendation**: Start with **Option A (Fixtures)** for fastest proof of security boundaries

---

## Option A: Implement Test Fixtures (2-3 hours) — FASTEST PROOF

### Goal

Convert placeholder integration tests into executable tests. Prove 4 security boundaries hold.

### Deliverable

- Workspace A + B with users
- Audit + public link test data
- JWT token generation
- All integration tests executable

### Steps

#### Step 1: Create Fixtures Directory Structure

```bash
mkdir -p server/src/tests/fixtures
touch server/src/tests/fixtures/{index.ts,workspace.fixture.ts,audit.fixture.ts,auth.fixture.ts}
```

#### Step 2: Implement `auth.fixture.ts`

Generate test JWT tokens for workspace A/B users.

**Template**:

```typescript
// server/src/tests/fixtures/auth.fixture.ts
import jwt from "jsonwebtoken";

export async function generateTestToken(userId: string, workspaceId: string) {
  return jwt.sign(
    { sub: userId, workspace_id: workspaceId },
    process.env.JWT_SECRET || "test-secret",
    { expiresIn: "1h" },
  );
}

export const TEST_AUTH = {
  workspaceA: {
    userId: "user-a-123",
    workspaceId: "workspace-a-uuid",
  },
  workspaceB: {
    userId: "user-b-456",
    workspaceId: "workspace-b-uuid",
  },
};
```

#### Step 3: Implement `workspace.fixture.ts`

Create test workspaces and users in database.

**Template**:

```typescript
// server/src/tests/fixtures/workspace.fixture.ts
import { getPool } from "../../services/postgresql.js";

export async function createTestWorkspaces() {
  const pool = getPool();

  // Create workspace A
  const {
    rows: [wsA],
  } = await pool.query(
    `INSERT INTO workspaces (name, org_id)
     VALUES ($1, $2)
     RETURNING id, name`,
    ["test-workspace-a", "org-123"],
  );

  // Create workspace B
  const {
    rows: [wsB],
  } = await pool.query(
    `INSERT INTO workspaces (name, org_id)
     VALUES ($1, $2)
     RETURNING id, name`,
    ["test-workspace-b", "org-456"],
  );

  // Create user A in workspace A
  const {
    rows: [userA],
  } = await pool.query(
    `INSERT INTO users (email, workspace_id)
     VALUES ($1, $2)
     RETURNING id, email`,
    ["user-a@test.local", wsA.id],
  );

  // Create user B in workspace B
  const {
    rows: [userB],
  } = await pool.query(
    `INSERT INTO users (email, workspace_id)
     VALUES ($1, $2)
     RETURNING id, email`,
    ["user-b@test.local", wsB.id],
  );

  return { wsA, wsB, userA, userB };
}

export async function cleanupTestWorkspaces(workspaceIds: string[]) {
  const pool = getPool();
  for (const id of workspaceIds) {
    await pool.query(`DELETE FROM workspaces WHERE id = $1`, [id]);
  }
}
```

#### Step 4: Implement `audit.fixture.ts`

Create test audit records with visibility scores.

**Template**:

```typescript
// server/src/tests/fixtures/audit.fixture.ts
import { getPool } from "../../services/postgresql.js";

export async function createTestAudit(
  workspaceId: string,
  userId: string,
  targetUrl: string = "https://test-entity.com",
  score: number = 75,
) {
  const pool = getPool();

  const {
    rows: [audit],
  } = await pool.query(
    `INSERT INTO audits 
     (workspace_id, user_id, target_url, visibility_score, tier_at_analysis)
     VALUES ($1, $2, $3, $4, 'observer')
     RETURNING id, visibility_score, created_at`,
    [workspaceId, userId, targetUrl, score],
  );

  return audit;
}

export async function updateAuditScore(auditId: string, newScore: number) {
  const pool = getPool();

  const {
    rows: [audit],
  } = await pool.query(
    `UPDATE audits 
     SET visibility_score = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING id, visibility_score, updated_at`,
    [newScore, auditId],
  );

  return audit;
}
```

#### Step 5: Implement `index.ts`

Export all fixtures and cleanup helpers.

**Template**:

```typescript
// server/src/tests/fixtures/index.ts
export * from "./auth.fixture.js";
export * from "./workspace.fixture.js";
export * from "./audit.fixture.js";

export async function setupP0TestEnvironment() {
  const workspaces = await createTestWorkspaces();
  return workspaces;
}

export async function cleanupP0TestEnvironment(workspaceIds: string[]) {
  await cleanupTestWorkspaces(workspaceIds);
}
```

#### Step 6: Convert Test Placeholders to Executable

Open `server/src/tests/p0-public-link-integration.test.ts` and replace placeholder `expect(true).toBe(true)` with actual test bodies.

**Example — Group 1, Test 1**:

```typescript
it("captures immutable snapshot at publication time", async () => {
  // Given: An audit with score = 75
  const { wsA, userA } = await setupP0TestEnvironment();
  const audit = await createTestAudit(wsA.id, userA.id, "https://test.com", 75);

  const auditData = {
    entityName: "test-entity.com",
    score: 75,
    citationRate: 50,
    topGap: "brand_signals",
    topModel: "ChatGPT",
  };

  // When: We create a public link
  const result = await createOrRefreshPublicReportLink({
    auditId: audit.id,
    workspaceId: wsA.id,
    userId: userA.id,
    targetUrl: "https://test.com",
    auditData,
  });

  // Then: The snapshot_json captures the exact state
  const { rows } = await pool.query(
    `SELECT snapshot_json FROM public_report_links WHERE audit_id = $1`,
    [audit.id],
  );
  expect(rows[0].snapshot_json.score).toBe(75);
  expect(rows[0].snapshot_json.publishedAt).toBeDefined();

  // Cleanup
  await cleanupP0TestEnvironment([wsA.id]);
});
```

#### Step 7: Run Tests Locally

```bash
npm run test:server -- p0-public-link-integration.test.ts
```

**Expected Output**:

```
✓ p0-public-link-integration.test.ts (12 tests)
  ✓ P0 Integration: Snapshot Immutability
    ✓ captures immutable snapshot at publication time
    ✓ preserves snapshot even after audit score modified
  ✓ P0 Integration: Expiry Enforcement
    ✓ returns null when resolving expired token
    ✓ returns null when resolving expired slug
    ✓ GET /export/shared/:token returns 403 for expired link
  ✓ P0 Integration: Revocation Enforcement
    ✓ returns null when resolving revoked token
    ✓ returns null when resolving revoked slug
    ✓ revocation prevents access to public endpoint
  ✓ P0 Integration: Workspace Isolation
    ✓ workspace B cannot resolve workspace A token
    ✓ workspace B cannot access workspace A share
    ✓ cross-workspace token does not leak data
```

### Time Estimate

- Auth fixture: 20 mins
- Workspace fixture: 30 mins
- Audit fixture: 20 mins
- Test body conversion: 45 mins
- Test execution + debugging: 15 mins
- **Total**: 2 hours

### Success Criteria

- All 12 tests pass
- No cross-workspace data visible
- Snapshots proven immutable
- Expiry/revocation enforced

---

## Option B: Audit Cache Call Sites (1-2 hours) — P1 PLANNING

### Goal

Identify all cache operations that need workspace scoping. Prepare P1 migration PRs.

### Deliverable

- Complete list of cache keys by service
- Workspace context required for each
- Migration PRs ready to execute

### Steps

#### Step 1: Run Cache Key Discovery

```bash
# Find all cache key construction patterns
grep -rn "redis\.get\|redis\.set\|cache\.get\|cache\.set\|cacheKey" \
  server/src --include="*.ts" \
  | grep -v test | grep -v ".spec" \
  | tee /tmp/cache-patterns.txt

# Find all string patterns matching cache namespace
grep -rn "analysis:\|citation:\|firecrawl:\|trust:\|real_test:\|dayKey" \
  server/src --include="*.ts" \
  | grep -v test | tee /tmp/cache-namespaces.txt
```

#### Step 2: Map Each Pattern to Call Site

For each cache operation, document:

1. Current pattern
2. Service/file
3. Workspace context available?
4. Data sensitivity
5. Priority (CRITICAL / HIGH / MEDIUM / LOW)

**Example Template**:

````markdown
### Pattern: analysis:${urlHash}

**Service**: AnalysisCacheService (cacheService.ts)

**Current Code**:

```typescript
const cacheKey = `analysis:${hashUrl(url)}`;
```
````

**Call Sites**:

- citationTester.ts:142 → cache.get(url)
- realPlatformTests.ts:67 → cache.set(url, result)
- analyzeController.ts:89 → cache.get(url)

**Workspace Context**: ✅ Available (from req.user.workspace_id)

**Data Sensitivity**: CRITICAL (analysis results are audit-specific)

**Migration Required**:

```typescript
const cacheKey = buildTenantScopedCacheKey(
  workspaceId,
  `${hashUrl(url)}:citation_scan`,
);
```

**Priority**: P1-CRITICAL

````

#### Step 3: Create Migration PRs
For each high-priority pattern:
1. Create feature branch
2. Update cache key construction
3. Add workspace_id to all callers
4. Run tests to verify behavior unchanged
5. Monitor cache hit ratio

**PR Template**:
```markdown
# P1: Scope [ServiceName] cache to workspace

Migrates [ServiceName] cache keys from workspace-agnostic to workspace-scoped.

**Before**: `analysis:${hash}`
**After**: `analysis:${workspaceId}:${hash}`

**Risk**: Cache hit ratio may drop 10-15% during transition (expected)
**Verification**:
- [ ] Cache tests pass
- [ ] Hit ratio monitored
- [ ] No cross-workspace data visible
- [ ] Performance acceptable
````

### Time Estimate

- Discovery: 30 mins
- Mapping: 45 mins
- PR preparation: 30 mins
- **Total**: 1.5 hours

### Success Criteria

- All 8 patterns documented
- Workspace context confirmed for each
- Migration PRs ready to execute
- Call sites clearly marked

---

## Option C: Production Verification (15 mins) — POST-DEPLOY

### Goal

Confirm schema migration executed in production.

### Steps

#### Step 1: SSH to Railway App

```bash
# After deployment
railway shell
```

#### Step 2: Run Verification Script

```bash
cd /app && npx ts-node server/src/scripts/verify-p0-schema.ts
```

#### Step 3: Check Output

**Success**:

```
[P0] Verifying schema migrations...
Checking table: public_report_links
  ✅ EXISTS: snapshot_json (jsonb, nullable=YES)
Checking table: audits
  ✅ EXISTS: workspace_id (uuid, nullable=NO)
  ✅ EXISTS: tier_at_analysis (text, nullable=YES)
[P0] Schema verification PASSED.
```

**Failure**: If any column missing, rollback migration and debug.

#### Step 4: Document Migration Success

```bash
echo "[P0] Schema migration verified at $(date)" >> DEPLOYMENT_NOTES.md
```

### Time Estimate: 15 minutes

### Success Criteria

- All 3 columns exist
- Migration rollback/forward cycle tested
- Documented in deployment notes

---

## Recommended Execution Path

### Scenario: Single Developer

1. **Start Option A** (fixtures) — 2 hours for full proof
2. **Run Option C** (verification) — 15 mins post-deploy
3. **Queue Option B** (cache audit) — P1 sprint planning

### Scenario: Two Developers (Parallel)

**Developer 1**:

1. Start Option A (fixtures) — 2 hours
2. Submit PR with 12 passing tests

**Developer 2**:

1. Start Option B (cache audit) — 1.5 hours
2. Prepare 4 migration PRs (P1 sprint queue)

**Together**: 3. Option C post-deploy — 15 mins 4. Verify production security boundary complete

### Timeline

**This Session** (now):

- [ ] Pick Option A or B (or both)
- [ ] Estimate dev time available

**Before Deploy**:

- [ ] Complete chosen option(s)
- [ ] All tests pass locally

**After Deploy**:

- [ ] Run Option C (verification)
- [ ] Confirm schema in production
- [ ] Monitor cache effectiveness

**P1 Sprint**:

- [ ] Execute cache migration PRs
- [ ] Verify cross-workspace isolation
- [ ] Mark P0 security boundary COMPLETE ✅

---

## Critical Path to "P0 Complete"

1. ✅ Code implementation (done)
2. ⏳ Fixture implementation (Option A)
3. ⏳ Integration tests pass (Option A outcome)
4. ⏳ Schema verified in production (Option C)
5. ❌ Cache migration (Option B → P1 execution)
6. ❌ Final verification (P1 outcome)

**Blockers**: None — all options executable immediately

**Recommendation**: Start with **Option A for fastest proof**, parallel **Option B for P1 planning**

---

## Files Ready to Edit

| File                                                  | Purpose           | Action                      |
| ----------------------------------------------------- | ----------------- | --------------------------- |
| `server/src/tests/fixtures/index.ts`                  | Fixture exports   | CREATE (new)                |
| `server/src/tests/fixtures/auth.fixture.ts`           | Token generation  | CREATE (new)                |
| `server/src/tests/fixtures/workspace.fixture.ts`      | DB setup          | CREATE (new)                |
| `server/src/tests/fixtures/audit.fixture.ts`          | Audit records     | CREATE (new)                |
| `server/src/tests/p0-public-link-integration.test.ts` | Test bodies       | EDIT (replace placeholders) |
| `server/src/scripts/verify-p0-schema.ts`              | Production verify | READY TO RUN                |
| `server/src/scripts/audit-cache-call-sites.md`        | Cache audit       | READY TO EXECUTE            |

---

## Go/No-Go Checklist Before Starting

- [x] Build passes (exit code 0 confirmed)
- [x] All commits pushed (3de35836, d68c8679)
- [x] Verification artifacts created
- [x] Test contracts defined
- [x] Cache audit guide complete
- [x] Production verification script ready

**Status**: ✅ ALL CLEAR — Ready to execute any option immediately

**Next**: Choose your starting option above and begin!
