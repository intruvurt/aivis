# P0 Security Boundary Testing Guide

**Status:** Code implementation ✅ | Syntax validation ✅ | **Database verification ⏳** (NEXT STEP)

This document describes how to execute the P0 security boundary integration tests and verify all 4 boundaries are proven.

---

## What We're Testing

The P0 security boundaries are implemented in:

- **Service:** `server/src/services/publicReportLinks.ts`
- **Table:** `public_report_links` (with `snapshot_json` JSONB immutability column)
- **Route:** `server/src/routes/exportRoutes.ts` (GET `/export/shared/:token`)

### The 4 P0 Boundaries

| Boundary                   | Evidence                                                                                           | Test File               | Location                           |
| -------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------- |
| **Snapshot Immutability**  | Published JSONB snapshot captures state at link creation; audit updates don't alter published view | Group 1 (lines 50-135)  | p0-public-link-integration.test.ts |
| **Expiry Enforcement**     | Expired token/slug cannot retrieve snapshot; returns null                                          | Group 2 (lines 137-233) | p0-public-link-integration.test.ts |
| **Revocation Enforcement** | Revoked link (`is_active=false`) cannot retrieve snapshot; returns null                            | Group 3 (lines 235-325) | p0-public-link-integration.test.ts |
| **Workspace Isolation**    | Workspace B cannot resolve Workspace A's public link token; explicit workspace context check       | Group 4 (lines 327-415) | p0-public-link-integration.test.ts |

**Total Tests:** 12 (11 active, 1 skipped)

- Group 1: 2 tests
- Group 2: 3 tests
- Group 3: 3 tests
- Group 4: 3 tests
- Group 5: 1 test (skipped, P1 cache isolation dependency)

---

## Prerequisites: Database Setup

### Step 1: Identify Test Database

**DO NOT use production.** Use one of:

- **Option A (Recommended):** Dedicated test database in staging

  ```
  postgres://user:password@staging-db.railway.internal/test_aivis
  ```

- **Option B:** Local PostgreSQL instance (if available)

  ```
  postgres://postgres:password@localhost:5432/test_aivis
  ```

- **Option C:** Railway test database (create a new private database)
  ```
  postgres://user:password@postgres.railway.internal/test_db
  ```

### Step 2: Verify Schema is Initialized

The schema bootstrap happens on server startup. Verify by running the database verification test:

```powershell
cd c:\dev\aivis.git\aivis\server
$env:DATABASE_URL = "postgres://user:password@host:port/db"
npm.cmd test -- verify-p0-database.test.ts
```

**Expected output:**

```
✓ database is connected and accessible
✓ public_report_links table exists with required columns
✓ audits table has workspace_id and tier_at_analysis columns
✓ workspaces table exists with required structure
✓ users table has workspace_id reference
✓ foreign key constraints enforce cascade deletes
✓ test user can create and delete test data
✓ snapshot_json column can store and retrieve JSONB data

8 passed
```

If any check fails, see **Troubleshooting** section below.

### Step 3: Verify Environment Variables

Required for test execution:

```powershell
$env:DATABASE_URL = "postgres://user:password@host:port/db"
$env:JWT_SECRET = "your-jwt-secret-or-signing-key"  # Already set in .env typically
$env:NODE_ENV = "test"                               # Optional but recommended
```

---

## Execution: Run P0 Integration Tests

### Full P0 Test Suite

```powershell
cd c:\dev\aivis.git\aivis\server
$env:DATABASE_URL = "postgres://user:password@host:port/db"
npm.cmd test -- p0-public-link-integration.test.ts
```

### Expected Output

```
✓ P0 Integration: Snapshot Immutability (95ms)
  ✓ captures immutable snapshot at publication time (34ms)
  ✓ preserves snapshot even after audit score is modified (45ms)

✓ P0 Integration: Expiry Enforcement (87ms)
  ✓ returns null when resolving expired token (28ms)
  ✓ returns null when resolving expired slug (29ms)
  ✓ validatePublicLinkAuthorization throws on expired link (30ms)

✓ P0 Integration: Revocation Enforcement (92ms)
  ✓ returns null when resolving revoked token (31ms)
  ✓ returns null when resolving revoked slug (30ms)
  ✓ validatePublicLinkAuthorization throws on revoked link (31ms)

✓ P0 Integration: Workspace Isolation (115ms)
  ✓ workspace B cannot resolve workspace A public link token (38ms)
  ✓ public link snapshot carries workspace identity (39ms)
  ✓ cross-workspace isolation requires explicit workspace context check (38ms)

⊘ P0 Integration: Cache Isolation (SKIPPED - Phase 3 cache migration required)
  ⊘ workspace A cache does not serve workspace B requests

11 passed | 1 skipped
```

### Run Individual Test Groups

```powershell
# Test only snapshot immutability
npm.cmd test -- p0-public-link-integration.test.ts -t "Snapshot Immutability"

# Test only expiry enforcement
npm.cmd test -- p0-public-link-integration.test.ts -t "Expiry Enforcement"

# Test only revocation enforcement
npm.cmd test -- p0-public-link-integration.test.ts -t "Revocation Enforcement"

# Test only workspace isolation
npm.cmd test -- p0-public-link-integration.test.ts -t "Workspace Isolation"
```

---

## Test Architecture

### Fixture Pattern

All tests use **real services** (not mocks) and **real database operations**:

```typescript
// Fixtures create deterministic test state
const wsA = await setupWorkspaceA();           // Create workspace + user in DB
const audit = await createTestAudit(...);       // Create audit in DB
const link = await createTestPublicLink(...);   // Call real service to capture snapshot
```

### Database Isolation

Each test runs in its own workspace context:

- **Workspace A:** Lines 50-325 (Snapshot, Expiry, Revocation tests)
- **Workspace B:** Lines 327-415 (Isolation tests)
- **Cleanup:** `afterEach()` deletes test data via cascade deletes

### Snapshot Verification

The `snapshot_json` column is verified at assertion time:

```typescript
expect(linkFixture.snapshotJson).toBeDefined();
expect(linkFixture.snapshotJson.score).toBe(75); // ← Immutable at publication
```

Then audit is modified to prove snapshot stays frozen:

```typescript
await updateAuditScore(testAuditId, 95); // Change live audit
const link2 = await getPublicLink(testLinkId);
expect(link2.snapshotJson.score).toBe(75); // ← Snapshot unchanged ✓
```

---

## Troubleshooting

### Error: "DATABASE_URL not configured"

**Cause:** Environment variable not set

**Fix:**

```powershell
$env:DATABASE_URL = "postgres://user:password@host:port/db"
npm.cmd test -- verify-p0-database.test.ts
```

### Error: "public_report_links table not found"

**Cause:** Schema bootstrap has not run

**Fix:**

```powershell
# Option 1: Run server startup (triggers schema init)
npm.cmd run server:dev

# Wait for log: "[DB] Schema bootstrap complete"

# Then stop server and run tests
npm.cmd test -- verify-p0-database.test.ts
```

### Error: "snapshot_json column not found"

**Cause:** Schema is old; ALTER TABLE has not been applied

**Fix:**

```sql
-- Manually apply the migration (in psql or client)
ALTER TABLE public_report_links ADD COLUMN IF NOT EXISTS snapshot_json JSONB;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE;
ALTER TABLE audits ADD COLUMN IF NOT EXISTS tier_at_analysis VARCHAR(40);
```

### Error: "permission denied for schema public"

**Cause:** Test user does not have sufficient permissions

**Fix:**

```sql
-- Grant permissions in admin session
GRANT ALL ON SCHEMA public TO test_user;
GRANT ALL ON ALL TABLES IN SCHEMA public TO test_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO test_user;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO test_user;
```

### Error: "audit does not exist" (FK violation)

**Cause:** Workspace ID mismatch between audit and public_report_links

**Fix:** Verify fixture creates audit and link in same workspace:

```typescript
const audit = await createTestAudit(wsA.workspaceId, wsA.userId, ...);
const link = await createTestPublicLink(audit.id, wsA.workspaceId, wsA.userId, ...);
```

### Tests timeout (> 30 seconds)

**Cause:** Database connection is slow or pooling misconfigured

**Fix:**

```powershell
$env:DB_POOL_CONNECTION_TIMEOUT_MS = "60000"  # Increase to 60s
$env:DB_POOL_IDLE_TIMEOUT_MS = "90000"         # Increase idle timeout
npm.cmd test -- p0-public-link-integration.test.ts
```

---

## Verification Checklist

Before marking P0 complete, verify:

- [ ] Database verification test passes (8/8 checks)
- [ ] Snapshot immutability tests pass (2/2)
- [ ] Expiry enforcement tests pass (3/3)
- [ ] Revocation enforcement tests pass (3/3)
- [ ] Workspace isolation tests pass (3/3)
- [ ] All 11 active tests pass
- [ ] Fixtures create deterministic state (same workspace ID across tests)
- [ ] Snapshot JSON is captured at link creation time
- [ ] Audit modifications don't alter published snapshot
- [ ] Expired/revoked links return null gracefully
- [ ] Workspace B cannot access Workspace A links
- [ ] Cascade deletes clean up test data (no orphaned rows)

---

## After Tests Pass: Git Commit

```powershell
cd c:\dev\aivis.git\aivis

git.exe add -A
git.exe commit -m "test: Prove P0 security boundaries with integration tests — 11/11 pass

- Snapshot immutability: Published JSONB captures state at publication, unaffected by audit updates
- Expiry enforcement: Expired token/slug cannot retrieve snapshot
- Revocation enforcement: Revoked link (is_active=false) cannot retrieve snapshot
- Workspace isolation: Workspace B cannot resolve Workspace A public link token
- Workspace context explicitly verified at route layer

All 11 active P0 integration tests execute against real database with real services (not mocks).
Fixtures create isolated test workspaces with cascade cleanup.
Expected: 11 passed, 1 skipped (cache isolation P1 dependency).
"
```

---

## Next Steps After P0 Proof

### Phase 3: Cache Isolation (Optional, P1 dependency)

Once P0 integration tests pass and are committed:

1. **Unskip Group 5 test:** Change `.skip` → `.only` to enable cache isolation test
2. **Verify cache misses cross-workspace:** Confirm Workspace A cache doesn't serve Workspace B requests
3. **Implement tenant-scoped cache keys** (if currently missing):
   - Pattern: `analysis:${workspaceId}:${hash}:${operation}`
   - Call-sites: All `cacheService.get()` / `cacheService.set()` operations in `server/src/services/`

### After All Phases: Deployment

1. Schema migrations are automatic on server startup
2. Public report links are live at: `GET /reports/:slug`, `GET /export/shared/:token`
3. Production verification: Test with real link generation and expiry/revocation

---

## Key Files Reference

| File                                                  | Purpose                                                        |
| ----------------------------------------------------- | -------------------------------------------------------------- |
| `server/src/tests/verify-p0-database.test.ts`         | Database assumptions verification (run first)                  |
| `server/src/tests/p0-public-link-integration.test.ts` | P0 security boundary integration tests (run after DB verified) |
| `server/src/tests/fixtures/index.ts`                  | Central fixture export                                         |
| `server/src/tests/fixtures/workspace.fixture.ts`      | Workspace + user CRUD                                          |
| `server/src/tests/fixtures/audit.fixture.ts`          | Audit CRUD with score manipulation                             |
| `server/src/tests/fixtures/publiclink.fixture.ts`     | Public link creation + expiry/revocation                       |
| `server/src/tests/fixtures/auth.fixture.ts`           | JWT token generation for test users                            |
| `server/src/services/publicReportLinks.ts`            | Service implementation (real, not mocked)                      |
| `server/src/services/postgresql.ts`                   | Schema bootstrap + database connection (lines 7992, 8011)      |
| `server/vitest.config.ts`                             | Test runner configuration                                      |

---

## Questions?

Consult the conversation history or the AIVIS Cite Ledger constitution files:

- `AIVIS_UNIFIED_FOUNDATION_PROMPT.md` — Brand voice and evidence requirements
- `AGENTS.md` — Architecture principles
- `copilot-instructions.md` — System definition and critical pipeline rules
