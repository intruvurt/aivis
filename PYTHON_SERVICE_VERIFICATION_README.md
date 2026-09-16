# Python Citation Service Verification — Quick Start

## What is This?

Complete verification suite for the **python-citation-service** (FastAPI microservice on Railway) that provides NLP analysis, evidence ledger operations, and document parsing to the AiVIS platform.

## Files Added

| File | Purpose | Usage |
|------|---------|-------|
| **`tools/verify-python-service-health.ts`** | TypeScript health check script | Run verification from Node.js backend |
| **`scripts/verify-python-railway-dns.sh`** | Bash DNS + connectivity test | Run from Railway SSH or internal shell |
| **`docs/PYTHON_SERVICE_HEALTH_DIAGNOSTICS.md`** | Full diagnostic guide | Reference for interpretation, troubleshooting |
| **`/memories/repo/python-citation-service-health-check.md`** | Detailed architecture & integration | Repository knowledge base |
| **This file** | Quick start guide | You are here |

---

## Quick Commands

### From Node.js Backend (Recommended)

```bash
# Run health check
npm.cmd run verify:python-service

# Or with ts-node
npx.cmd ts-node tools/verify-python-service-health.ts

# Run with load test (100 concurrent requests)
npx.cmd ts-node tools/verify-python-service-health.ts --load-test

# Run with custom timeout (e.g., 10 seconds)
npx.cmd ts-node tools/verify-python-service-health.ts --timeout=10000
```

### From Railway SSH Shell

```bash
# SSH into the Railway environment
railway shell

# Inside the shell, run DNS verification
bash scripts/verify-python-railway-dns.sh

# Or use curl directly
curl -v http://python.railway.internal:8000/health

# Verify DNS resolution
nslookup python.railway.internal
```

### From Railway CLI (Any Machine)

```bash
# Install Railway CLI
npm install -g @railway/cli

# Login
railway login

# View live logs
railway logs -s python --follow

# SSH into python service container
railway shell -s python

# Inside container:
curl http://localhost:8000/health
```

---

## What Gets Checked?

### Health Endpoint Response
```json
{
  "status": "ok",
  "service": "aivis-deep-analysis",
  "timestamp": "2026-09-15T14:32:45.123456+00:00",
  "nlp_ready": true,
  "redis": true
}
```

### Verification Points
- ✅ Service is running (HTTP 200)
- ✅ NLP model loaded (`nlp_ready: true`)
- ✅ Redis connected (`redis: true`)
- ✅ Response latency < 200ms
- ✅ Concurrent requests succeed (load test)

### Exit Codes
- `0` — All checks passed ✅
- `1` — Service degraded or down ❌

---

## Typical Output

**Healthy Service:**
```
🔍 Python Citation Service Health Check Verification
============================================================

Configuration:
  Base URL: http://python.railway.internal:8000
  Health Endpoint: http://python.railway.internal:8000/health
  Timeout: 5000ms
  Internal Key: ✓ Set

📡 Single Health Check:
✅ OK (45ms) — NLP: ✓, Redis: ✓

📊 Service Details:
  Status: ok
  Service: aivis-deep-analysis
  Timestamp: 2026-09-15T14:32:45.123456+00:00
  NLP Ready: ✓ Yes
  Redis: ✓ Connected

============================================================
✅ ALL CHECKS PASSED — Service is healthy
```

**Service Down:**
```
🔍 Python Citation Service Health Check Verification
============================================================

Configuration:
  Base URL: http://python.railway.internal:8000
  Health Endpoint: http://python.railway.internal:8000/health
  Timeout: 5000ms
  Internal Key: ✗ Not set

📡 Single Health Check:
❌ FAILED (5005ms) — connect ECONNREFUSED 127.0.0.1:8000

============================================================
❌ SERVICE UNREACHABLE — Health check failed
```

---

## Integration in CI/CD

### GitHub Actions Workflow

```yaml
# .github/workflows/python-service-health-check.yml
name: Python Service Health Check

on:
  schedule:
    - cron: '*/5 * * * *'  # Every 5 minutes
  workflow_dispatch:

jobs:
  health-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      
      - run: npm.cmd ci
      
      - run: npx.cmd ts-node tools/verify-python-service-health.ts
        env:
          # Override to point to production if needed
          PYTHON_SERVICE_URL: http://python.railway.internal:8000
```

### Local Pre-deployment Check

```bash
#!/bin/bash
# Before deploying Node.js backend, verify python service is up

echo "Verifying python service..."
npx ts-node tools/verify-python-service-health.ts

if [ $? -ne 0 ]; then
  echo "❌ Python service is not healthy. Deployment aborted."
  exit 1
fi

echo "✅ Python service is healthy. Proceeding with deployment..."
```

---

## Common Issues & Solutions

### Issue: "connect ECONNREFUSED"

**Problem:** Python service is not running or not listening on port 8000.

**Solution:**
1. Check Railway dashboard — is python service running? (green status)
2. Check recent logs: `railway logs -s python --limit 100`
3. Restart service: Railway dashboard → python service → **Restart**

---

### Issue: "nlp_ready: false" (persistent)

**Problem:** NLP model is not loading. Usually temporary on cold boot, but if persistent (> 2 min):

**Solution:**
1. Check logs: `railway logs -s python --follow`
2. Look for model loading errors
3. Verify model file exists in container
4. Restart or redeploy: `railway up`

---

### Issue: "redis: false"

**Problem:** Redis is not available. Deduplication won't work, but service continues.

**Solution:**
1. Check `REDIS_URL` environment variable is set
2. Verify Redis service is running in Railway
3. Ensure python service is linked to Redis service in Railway

---

### Issue: Timeout (> 5 seconds)

**Problem:** Python service is slow to respond or unresponsive.

**Solution:**
1. Increase timeout: `--timeout=10000` for 10 second timeout
2. Check service logs for slow queries or errors
3. Verify python service has sufficient CPU/memory
4. Check network latency to python service

---

## Architecture Overview

```
Node.js Backend
    ↓
GET /health
    ↓
Python Service (Railway)
    ├─ Uvicorn HTTP server (port 8000)
    ├─ FastAPI app
    ├─ NLP Analyzer (spaCy, transformers)
    ├─ Evidence Ledger
    └─ Redis client (optional dedup)
```

### Discovery
- **Node.js Config:** `server/src/config/pythonEngine.ts`
- **Resolution:** `PYTHON_SERVICE_URL` environment variable
- **Default (Railway):** `http://python.railway.internal:8000`
- **Default (Local):** `http://localhost:8000`

### Health Polling
- **Endpoint:** `GET /health`
- **Interval:** 60 seconds (configurable via `PYTHON_HEALTH_CHECK_INTERVAL_MS`)
- **Timeout:** 5 seconds (configurable via `PYTHON_REQUEST_TIMEOUT_MS`)

### Graceful Degradation
If python service is unavailable:
- Node.js backend continues to work
- Endpoints that depend on python (NLP analysis, BRAG validation) return degraded response
- No request fails entirely

---

## Advanced Usage

### Custom Configuration

```typescript
import { getPythonEngineConfig, buildPythonEndpoint } from './server/src/config/pythonEngine.js';

// Override configuration
const config = getPythonEngineConfig({
  baseUrl: 'http://custom-python-host:9000',
  requestTimeoutMs: 20_000,
  healthCheckIntervalMs: 30_000,
});

const url = buildPythonEndpoint('/health', config);
console.log('Health URL:', url);
```

### Load Test (100 Concurrent Requests)

```bash
npx.cmd ts-node tools/verify-python-service-health.ts --load-test

# Output:
# ⚡ Load Test (100 concurrent requests):
#   Successful: 100/100 (100.0%)
#   Failed: 0/100
#   Avg Latency: 52ms
#   Min Latency: 35ms
#   Max Latency: 128ms
#   ✅ Load test PASSED
```

### Monitoring Script (Run Every 5 Minutes)

```typescript
// server/src/workers/pythonServiceMonitor.ts
import { getPythonEngineConfig, buildPythonEndpoint } from '../config/pythonEngine.js';

async function monitorPythonService() {
  const config = getPythonEngineConfig();
  const url = buildPythonEndpoint('/health', config);
  
  try {
    const response = await fetch(url, { timeout: 5000 });
    const health = await response.json();
    
    // Log to monitoring system (Application Insights, Datadog, etc.)
    console.log('Python service health:', {
      status: health.status,
      nlp_ready: health.nlp_ready,
      redis: health.redis,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Python service monitoring failed:', err);
  }
}

// Run every 5 minutes
setInterval(monitorPythonService, 5 * 60 * 1000);
```

---

## Documentation References

| Document | Contents |
|----------|----------|
| **`docs/PYTHON_SERVICE_HEALTH_DIAGNOSTICS.md`** | Full diagnostic guide with troubleshooting flowchart |
| **`/memories/repo/python-citation-service-health-check.md`** | Architecture, integration, Railway DNS details |
| **`python/railway.json`** | Railway deployment config (health check path, restart policy) |
| **`python/app.py`** | FastAPI application (health endpoint implementation) |
| **`python/entrypoint.sh`** | Container startup (uvicorn configuration) |
| **`server/src/config/pythonEngine.ts`** | Node.js discovery and configuration |

---

## Support

### Questions?
- Check the [full diagnostic guide](docs/PYTHON_SERVICE_HEALTH_DIAGNOSTICS.md)
- Review [architecture notes](/memories/repo/python-citation-service-health-check.md)
- Check python service logs: `railway logs -s python --follow`

### Issues?
- Run verification script with `--load-test` to get more details
- Check Railway dashboard for service status
- SSH into container to debug: `railway shell -s python`

### Need to Restart?
- Railway dashboard → python service → **Restart** button
- Or: `railway up` to rebuild from source
