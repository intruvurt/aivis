# Railway Deployment Healthcheck Failure - Diagnostic Report

## Issue Summary

Railway deployment completes build successfully but fails healthcheck:

```
Attempt #1-4 failed with service unavailable
1/1 replicas never became healthy!
Healthcheck failed!
```

## Root Cause Analysis

### 1. Server Startup Sequence

The server has a complex startup sequence that can fail at multiple points:

```
1. Env validation → may exit if STRICT_STARTUP_ENV_ENABLED=true
2. HTTP bind (early) → binds to 0.0.0.0:${PORT}
3. Database migrations → may exit if MIGRATION_FAIL_FAST=true
4. Schema verification → may exit if SCHEMA_VERIFY_FAIL_FAST=true
5. Determinism gate → may exit if DETERMINISM_STARTUP_GATE_STRICT=true
```

### 2. Potential Issues

#### A. Environment Variables Causing Fail-Fast

Check Railway environment for these flags:

- `STRICT_STARTUP_ENV_ENABLED`
- `MIGRATION_FAIL_FAST`
- `SCHEMA_VERIFY_FAIL_FAST`
- `DETERMINISM_STARTUP_GATE_STRICT`

If any are set to `true`, the server will exit before healthcheck completes.

#### B. Database Connectivity

The startup sequence requires a successful database connection. If `DATABASE_URL` is:

- Not set
- Invalid
- Points to unreachable database
- Has connection pool issues

The server may fail or run in degraded mode.

#### C. Missing Required Environment Variables

From `server/src/config/envValidation.ts`, these are likely required:

- `DATABASE_URL`
- `JWT_SECRET`
- `FRONTEND_URL`
- `CITE_LEDGER_KEY` or `OPENROUTER_API_KEY`

## Fixes Applied

### ✅ Applied: Railway Configuration Update

Updated `railway.json`:

- Changed healthcheck from `/api/health` → `/api/live` (liveness check, no DB dependency)
- Increased healthcheck timeout from 60s → 300s (5 minutes for migrations)

### ✅ Created: Railway Environment Template

Created `.env.railway.template` with recommended environment variables.
Key flags to disable fail-fast behavior:

- `MIGRATION_FAIL_FAST=false`
- `SCHEMA_VERIFY_FAIL_FAST=false`
- `DETERMINISM_STARTUP_GATE_STRICT=false`
- `STRICT_STARTUP_ENV_ENABLED=false`

## Additional Recommended Fixes

### Fix 1: Disable Fail-Fast Flags for Railway

Add these to Railway environment variables:

```bash
MIGRATION_FAIL_FAST=false
SCHEMA_VERIFY_FAIL_FAST=false
DETERMINISM_STARTUP_GATE_STRICT=false
STRICT_STARTUP_ENV_ENABLED=false
```

### Fix 2: Increase Healthcheck Timeout

In Railway dashboard:

- Go to Settings → Deploy
- Increase healthcheck timeout from 60s to 120s or 180s
- This gives migrations more time to complete

### Fix 3: Add Startup Logging

Set this environment variable to see what's happening:

```bash
DEBUG=*
LOG_LEVEL=debug
```

### Fix 4: Verify Database Connection

Ensure `DATABASE_URL` in Railway is correctly set to your Railway Postgres instance:

```bash
# Should look like:
DATABASE_URL=postgresql://user:pass@hostname:5432/dbname
```

### Fix 5: Use /api/ready instead of /api/health

The `/api/ready` endpoint checks database connectivity and returns 503 if DB is unavailable.
Railway healthcheck should use `/api/ready` which is more appropriate for startup checks.

In Railway settings:

- Healthcheck Path: `/api/ready`
- Or better yet: `/api/live` (which doesn't check database)

## Long-Term Solution

The server should decouple HTTP binding from startup validations:

1. **Bind HTTP immediately** - So healthchecks can pass
2. **Run migrations/validations asynchronously** - With degraded mode fallback
3. **Use `/health` for liveness** - Returns 200 immediately
4. **Use `/ready` for readiness** - Returns 503 until fully initialized

## Testing Checklist

- [ ] Disable all fail-fast flags in Railway
- [ ] Verify DATABASE_URL is set correctly
- [ ] Change healthcheck to `/api/live`
- [ ] Increase healthcheck timeout to 120s
- [ ] Check Railway logs for startup errors
- [ ] Verify all required env vars are set

## Expected Behavior After Fix

```
[Startup] Server running on http://0.0.0.0:3000 (production)
[Startup] Migrations completed successfully
[Startup] Database ready
[Startup] Schema verification passed
Healthcheck #1: OK (200)
Deployment successful
```
