# PgBouncer Deployment Checklist

## Status: ✅ VERIFICATION COMPLETE — READY FOR PRODUCTION

All codebase checks passed. Environment template refined. Ready to move to Railway configuration phase.

---

## Pre-Deployment Verification (COMPLETED)

### ✅ Pool Configuration
- File: `server/src/services/postgresql.ts` (lines 485–510)
- `statement_timeout: 120000` (2 min) — safe for long audit scans
- `idleTimeoutMillis: 45000` (45s) — graceful connection recycling
- `allowExitOnIdle: false` — pool persistence
- Verdict: **SAFE for AiVIS workload**

### ✅ Query Safety Audit
- **51 matches** for `pool.query` — ALL use parameterized template literals
- **0 matches** for named prepared statements
- Verdict: **100% PgBouncer-safe** (no statement caching conflicts)

### ✅ Environment Template
- File: `.env.example`
- Pattern: Empty values with Railway references in comments
- Commits: `5fc182d4` + `198bda2a`
- Verdict: **Portable and maintainable**

---

## Immediate Actions (P0 — Before Deployment)

### 1. Credential Rotation (SECURITY CRITICAL)
**Context**: Initial `.env.example` message exposed database password.

**Steps**:
1. Open Railway dashboard: https://railway.app
2. Navigate to PostgreSQL service
3. Go to "Settings" → "Database" → "Reset Database"
4. Regenerate `${{ PgBouncer.DATABASE_URL }}` (get new connection string)
5. Regenerate `${{ Postgres.DATABASE_URL }}` (direct connection for migrations)
6. Note new URLs

**Validation**:
```bash
# Verify new URL structure
# Should contain PgBouncer endpoint (*.pgbouncer.railway.internal) for pooled URL
# Should contain Postgres endpoint (*.postgres.railway.internal) for direct URL
```

### 2. Configure Railway Service Variables
**For each service** (API, Workers, Automation, MCP):

1. Open service → "Variables"
2. Update `DATABASE_URL` → `${{ PgBouncer.DATABASE_URL }}` (reference generated in step 1)
3. Update `DATABASE_DIRECT_URL` → `${{ Postgres.DATABASE_URL }}` (reference generated in step 1)
4. Redeploy service
5. Monitor Railway logs for connection success

**Expected Logs**:
```
[DB SSL] Internal Railway Postgres, connecting without SSL (private network)
```
(This confirms PgBouncer pooler is being used correctly)

### 3. Verify Pool Connection Count
**In Railway dashboard**:
1. Navigate to PostgreSQL service
2. Open "Logs" or monitoring dashboard
3. Look for connection count: should see **5–10 actual connections** vs. service connection count
4. PgBouncer is multiplexing: N client connections → 5–10 pooled connections

**Healthy Metrics**:
- API service: 5–10 connections via PgBouncer
- Workers: 3–5 connections via PgBouncer
- Automation: 3–5 connections via PgBouncer
- MCP: 3–5 connections via PgBouncer
- **Total actual Postgres connections: ~15–25** (vs. ~100+ without pooling)

---

## Validation Phase (P0 — Confirm Before Full Rollout)

### Run P0 Integration Tests in Production
**Goal**: Prove PgBouncer + query patterns work end-to-end

**Tests**:
1. `server/src/tests/verify-p0-database.test.ts` (8 schema checks)
2. `server/src/tests/p0-public-link-integration.test.ts` (11 integration tests)

**Execution** (in Railway CI/CD or production environment):
```bash
npm.cmd test -- verify-p0-database.test.ts    # 8 checks pass
npm.cmd test -- p0-public-link-integration.test.ts  # 11 tests pass, 1 skipped (P1)
```

**Expected Outcome**:
- ✅ All schema validations pass
- ✅ All integration tests pass
- ✅ Connection pooling transparent to application code
- ✅ Long-running audits complete without connection timeout

**Failure Handling**:
- If tests fail with "connection timeout", check `statement_timeout` in pool config (should be 120000 ms)
- If tests fail with "idle connection discarded", check `allowExitOnIdle: false` in pool config
- If tests fail with "prepared statement not found", verify all queries are parameterized (grep search passed ✅)

---

## Monitoring & Observability

### Key Metrics to Track Post-Deployment
1. **Connection Pool Health**:
   - Actual PostgreSQL connection count (should drop 80–90% vs. pre-pooling)
   - PgBouncer connection state: `idle`, `used`, `login_in_progress`

2. **Query Performance**:
   - Long-running audit scans (should stay within 2-minute timeout)
   - Average query response time (should improve due to connection reuse)

3. **Error Rates**:
   - Connection timeout errors (should be 0)
   - Idle connection discarded (should be minimal with 45s threshold)
   - Prepared statement errors (should be 0 — we verified safe queries ✅)

### Railway Logs to Watch
```
# Healthy state:
[DB SSL] Internal Railway Postgres, connecting without SSL
pool.query() [parameterized]

# Problem signs:
connection timeout (statement_timeout exceeded)
prepared statement 'xyz' not found (unsafe prepared statement conflict)
idle in transaction (long-held connections)
```

---

## Rollback Plan

If issues arise after deployment:

1. **Revert to direct PostgreSQL** (temporary):
   - In Railway service variables, set `DATABASE_URL` → `${{ Postgres.DATABASE_URL }}`
   - Remove PgBouncer reference temporarily
   - Test: confirm app works with direct connection
   - This bypasses pooling but should work (confirms PgBouncer is the issue, not app code)

2. **Check Pool Configuration**:
   - Verify `.env.example` was loaded correctly
   - Verify `statement_timeout: 120000` is in effect
   - Verify `allowExitOnIdle: false` is in effect

3. **Re-enable PgBouncer** after confirming issue:
   - If pool config is correct and queries are parameterized ✅, issue is likely Railway-specific
   - Contact Railway support with PgBouncer connection details

---

## Documentation Artifacts

**Verification Evidence**:
- ✅ Pool config: `server/src/services/postgresql.ts` (lines 485–510)
- ✅ Query safety: 51 parameterized queries, 0 prepared statements (grep_search)
- ✅ Environment template: `.env.example` (commit `198bda2a`)
- ✅ Architecture: `/memories/repo/pgbouncer-integration-aivis.md`
- ✅ Verification: `/memories/session/pgbouncer-verification-complete.md`

**Git Commits**:
- `5fc182d4`: Initial PgBouncer dual-URL configuration
- `198bda2a`: Empty template values with Railway references in comments

**Next Steps**:
1. Rotate credentials in Railway
2. Update service variables in Railway dashboard
3. Redeploy services
4. Verify connection pool count in Railway monitoring
5. Run P0 tests in production
6. Monitor error rates for 24 hours
7. Success: Lock configuration and document for team

---

## Success Criteria

✅ All criteria must pass before declaring PgBouncer deployment complete:

- [ ] Credentials rotated in Railway
- [ ] All services updated with `DATABASE_URL` → `${{ PgBouncer.DATABASE_URL }}`
- [ ] All services updated with `DATABASE_DIRECT_URL` → `${{ Postgres.DATABASE_URL }}`
- [ ] Services deployed and reachable via API
- [ ] P0 schema tests pass (8 checks)
- [ ] P0 integration tests pass (11 tests)
- [ ] Connection pool count in Railway: 5–25 actual connections (vs. 100+ before)
- [ ] Error rate remains 0 for 24+ hours
- [ ] Long audit scans complete within 2 minutes (no timeout)
- [ ] No "idle in transaction" warnings in logs

---

**Deployment Owner**: [Your name/team]  
**Deployment Date**: [YYYY-MM-DD]  
**Sign-off**: [ ] Ready to proceed
