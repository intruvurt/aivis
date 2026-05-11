# 🚨 AUDIT PIPELINE RECOVERY GUIDE

## Problem Summary
The audit pipeline (`/api/analyze`) is failing with "connection lost" errors because the database connection pool cannot establish connections to Supabase.

## Implemented Fixes ✅

### 1. Enhanced Error Handling
- Added graceful database error detection in `intelligenceAnalyzeController.ts`
- Automatic pool reset on connection failures
- User-friendly error messages explaining the issue
- Clear recovery time estimates (2-5 minutes)

### 2. Better Error Classification
The system now distinguishes between:
- **Database connectivity errors** (503 Service Unavailable)
- **Timeout errors** (504 Gateway Timeout) 
- **Analysis errors** (500 Internal Error)

### 3. Automatic Recovery
- Pre-flight database availability check before queries
- Automatic connection pool reset on failures
- Graceful degradation with informative responses

---

## Recovery Procedure

### Step 1: Diagnose the Issue
Run the diagnostic utility to identify the exact problem:

```bash
cd server
npx ts-node src/utils/dbDiagnostic.ts
```

This will tell you:
- ✅ If DNS can resolve Supabase host
- ✅ If TCP connection succeeds
- ✅ If database authentication works
- ✅ If required tables exist

### Step 2: Check Supabase Status
1. Go to https://supabase.com/dashboard
2. Select your project
3. Check **Settings → Database** for:
   - Service status (should be green)
   - Connection pool availability
   - Active connections

### Step 3: Verify Credentials
Ensure `server/.env` has the correct DATABASE_URL:
- URL format: `postgresql://user:pass@host:port/db?sslmode=require`
- User credentials haven't expired
- Password hasn't been changed

### Step 4: Test Manual Connection
```bash
psql $DATABASE_URL -c "SELECT 1"
```

If this fails, the issue is external to the application.

### Step 5: Reset and Restart
Once the database is reachable:

```bash
# Option A: Run migrations (if schema is missing)
npm.cmd --prefix server run migrations

# Option B: Restart server normally
npm.cmd --prefix server run dev
```

Monitor logs for:
```
[Startup] Database ready
[DB Pool] Warmup successful, pool ready
```

---

## Common Issues & Solutions

### 🔴 DNS Resolution Failed
**Cause:** Network can't resolve Supabase hostname
**Solutions:**
1. Check internet connectivity: `ping 8.8.8.8`
2. Try different DNS: `nslookup aws-1-us-west-2.pooler.supabase.com`
3. Check firewall/VPN blocking DNS

### 🔴 Connection Refused (ECONNREFUSED)
**Cause:** Supabase database is down or port is blocked
**Solutions:**
1. Check Supabase status page for incidents
2. Verify firewall allows port 6543 (Supabase pooler)
3. Test with: `nc -zv aws-1-us-west-2.pooler.supabase.com 6543`

### 🔴 Connection Timeout
**Cause:** Network latency too high or credentials wrong
**Solutions:**
1. Increase timeout: Edit `server/src/services/postgresql.ts` line ~140
   ```typescript
   connectionTimeoutMillis: 15_000, // increase from 8000
   ```
2. Check credentials are 100% correct
3. Review network latency to Supabase region

### 🔴 Certificate/SSL Error
**Cause:** Certificate validation failing
**Solutions:**
1. Verify DATABASE_CA_CERT env var is set (if using Railway)
2. In production: ensure sslmode=require in URL
3. Development: temporarily set `rejectUnauthorized: false`

### 🔴 FATAL: Cannot find required table
**Cause:** Database migrations haven't run
**Solutions:**
```bash
npm.cmd --prefix server run migrations
```

---

## Monitoring After Recovery

### Check Health Endpoint
```bash
curl -H "X-Admin-Key: $ADMIN_API_KEY" \
  https://api.aivis.biz/api/health-extended
```

Response should show:
```json
{
  "status": "healthy",
  "database": {
    "connected": true,
    "poolStats": {
      "totalConnections": 30,
      "idleConnections": 28,
      "activeConnections": 2
    }
  }
}
```

### Watch Server Logs
```bash
# For development:
npm.cmd --prefix server run dev 2>&1 | grep -E "Pool|DB|database"

# For production (Railway/Render):
# Check your deployment dashboard's log viewer
```

---

## Preventive Measures

### 1. Set Up Alerts
- Monitor pool idle count → if consistently 0, DB is overloaded
- Track connection errors → set threshold at 5+ per minute
- Monitor query response times → flag if >5s consistently

### 2. Implement Circuit Breaker
The system already has:
- `isDatabaseAvailable()` - checks DB health
- `resetPool()` - clears bad connections
- Automatic retry after 60s

Ensure these functions are called on all DB operations.

### 3. Upgrade Pool Settings
For high-traffic periods:
```typescript
max: 50,           // Increase from 30
min: 5,            // Increase from 2
idleTimeoutMillis: 300_000, // Increase from 180_000
connectionTimeoutMillis: 10_000, // Increase from 8_000
```

---

## Rollback (if needed)
If new error handling breaks analysis:

1. Revert `intelligenceAnalyzeController.ts`:
```bash
git checkout server/src/controllers/intelligenceAnalyzeController.ts
```

2. Restart server:
```bash
npm.cmd --prefix server run dev
```

---

## Emergency Contact
If database is down and needs immediate attention:
- Supabase: https://status.supabase.com
- Your cloud provider dashboard: Railway/Render/Vercel
- Check infrastructure logs for hardware/network issues

---

**Last Updated:** May 11, 2026
**Status:** Recovery in progress ✅
