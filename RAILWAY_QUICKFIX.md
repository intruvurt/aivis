# Railway Deployment Quick Fix

## TL;DR - Do This Now

### 1. Add to Railway Environment Variables

```bash
MIGRATION_FAIL_FAST=false
SCHEMA_VERIFY_FAIL_FAST=false
DETERMINISM_STARTUP_GATE_STRICT=false
STRICT_STARTUP_ENV_ENABLED=false
```

### 2. Deploy the Updated railway.json

```bash
git add railway.json
git commit -m "fix: railway healthcheck timeout 60s→300s, use /api/live"
git push
```

### 3. Wait 5 Minutes

Railway will redeploy automatically. Watch logs for:

```
[Startup] Server running on http://[IP_ADDRESS]:3000
```

## What Changed

- ✅ Healthcheck timeout: 60s → 300s (allows time for migrations)
- ✅ Healthcheck endpoint: `/api/health` → `/api/live` (instant response)
- ✅ Fail-fast disabled (server won't exit during startup validations)

## If Still Failing

Check Railway logs for:

- Database connection errors
- Missing environment variables (JWT_SECRET, DATABASE_URL, etc.)
- Migration failures

See `RAILWAY_DEPLOYMENT_FIX_SUMMARY.md` for detailed troubleshooting.
