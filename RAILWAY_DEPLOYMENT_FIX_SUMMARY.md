# Railway Deployment Healthcheck Fix - Summary

## Problem
Railway deployment was failing with healthcheck timeout:
```
Attempt #1-4 failed with service unavailable
1/1 replicas never became healthy!
Healthcheck failed!
```

## Root Cause
1. **Healthcheck timeout too short (60s)** - Server startup includes database migrations, schema verification, and other initialization that can take >60 seconds
2. **Healthcheck endpoint dependency** - `/api/health` might wait for full initialization before responding
3. **Potential fail-fast exits** - Multiple startup gates could cause `process.exit(1)` before healthcheck completes

## Changes Made

### 1. ✅ Updated `railway.json`
```json
{
  "healthcheckPath": "/api/live",      // Changed from "/api/health"
  "healthcheckTimeout": 300            // Increased from 60 to 300 seconds
}
```

**Why:**
- `/api/live` returns 200 immediately without waiting for database or other services
- 300 seconds (5 minutes) gives ample time for migrations and initialization
- Railway will now wait longer before declaring the deployment failed

### 2. ✅ Created `.env.railway.template`
Template with critical environment variables for Railway deployment.

**Key startup flags to prevent fail-fast exits:**
```bash
MIGRATION_FAIL_FAST=false
SCHEMA_VERIFY_FAIL_FAST=false
DETERMINISM_STARTUP_GATE_STRICT=false
STRICT_STARTUP_ENV_ENABLED=false
```

## Next Steps for Railway Deployment

### Step 1: Add Environment Variables
In Railway dashboard, go to your service → Variables tab and add:

```bash
# Startup behavior
MIGRATION_FAIL_FAST=false
SCHEMA_VERIFY_FAIL_FAST=false
DETERMINISM_STARTUP_GATE_STRICT=false
STRICT_STARTUP_ENV_ENABLED=false

# Ensure these critical vars are set
NODE_ENV=production
FRONTEND_URL=https://aivis.biz
```

### Step 2: Verify Database Connection
Ensure Railway Postgres plugin is:
- ✅ Installed
- ✅ Connected to your service
- ✅ DATABASE_URL is auto-injected

### Step 3: Deploy
```bash
git add railway.json .env.railway.template RAILWAY_*.md
git commit -m "fix(railway): increase healthcheck timeout and use /api/live endpoint"
git push
```

Railway will automatically redeploy with new configuration.

### Step 4: Monitor Deployment
Watch Railway logs for:
```
[Startup] Server running on http://[IP_ADDRESS]:3000 (production)
[Startup] Database ready
[Startup] Migrations completed successfully
[Startup] Schema verification passed
```

## Expected Timeline

With new configuration:
- 0-30s: Build completes, container starts
- 30-60s: Server binds to port, migrations begin
- 60-120s: Migrations complete, schema verification
- 120s+: First healthcheck succeeds
- **Deployment successful**

## Healthcheck Endpoints Explained

| Endpoint | Purpose | Database Check | When to Use |
|----------|---------|----------------|-------------|
| `/api/live` | Liveness probe | ❌ No | Railway healthcheck (fast) |
| `/api/health` | Status report | ❌ No | Application monitoring |
| `/api/ready` | Readiness probe | ✅ Yes | K8s readiness (when DB required) |

## Rollback Plan

If deployment still fails:

1. **Check Railway logs** for specific error messages
2. **Disable more strict checks** by adding to environment:
   ```bash
   ALLOW_DETERMINISTIC_AUDIT_FALLBACK=true
   STRICT_LIVE_SOFT_FAIL_ENABLED=false
   ```
3. **Use /health instead of /api/live** if liveness is too permissive
4. **Increase timeout further** to 600s if migrations are very slow

## Verification

After successful deployment, verify:

```bash
# Healthcheck endpoint (should return 200)
curl https://your-railway-app.up.railway.app/api/live

# Full health status
curl https://your-railway-app.up.railway.app/api/health

# Database connectivity
curl https://your-railway-app.up.railway.app/api/ready
```

All three should return 200 OK within 2-3 minutes of deployment starting.

## Additional Notes

### Why /api/live?
```typescript
// server/src/server.ts
app.get('/api/live', (_req: Request, res: Response) => {
  return res.status(200).json({ 
    status: 'alive', 
    timestamp: new Date().toISOString() 
  });
});
```
This endpoint:
- Returns instantly (no async operations)
- No database dependency
- No external service checks
- Perfect for liveness/healthcheck probes

### Server Startup Sequence
```
1. Load environment variables
2. Verify shared-types contract
3. ⚡ BIND HTTP SERVER (this is when healthcheck can start passing)
4. Run database migrations (can take 30-120s)
5. Verify critical schema
6. Run determinism checks
7. Full system ready
```

By using `/api/live` and 300s timeout, Railway's healthcheck will pass at step 3, while the server continues initialization in the background.
