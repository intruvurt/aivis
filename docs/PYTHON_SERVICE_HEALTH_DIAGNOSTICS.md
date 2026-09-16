# Python Citation Service — Health Diagnostics Guide

## Quick Summary

The **python-citation-service** is a FastAPI-based microservice deployed on Railway that provides NLP-powered content analysis, evidence ledger operations, and document parsing to the main Node.js backend.

- **Primary Health Endpoint:** `GET /health` (also `/ready`, `/live`)
- **Service URL (Railway):** `http://python.railway.internal:8000`
- **Service URL (Local Dev):** `http://localhost:8000` (if running locally)
- **Configuration:** `server/src/config/pythonEngine.ts`

---

## Health Endpoint Details

### GET /health (Recommended)

**Purpose:** Verify service is running, NLP model loaded, and Redis connected.

**URL:** `GET http://python.railway.internal:8000/health`

**Response (200 OK):**
```json
{
  "status": "ok",
  "service": "aivis-deep-analysis",
  "timestamp": "2026-09-15T14:32:45.123456+00:00",
  "nlp_ready": true,
  "redis": true
}
```

**Response Fields:**
| Field | Type | Meaning |
|-------|------|---------|
| `status` | string | Always "ok" if uvicorn is running (no degradation messaging) |
| `service` | string | Service identifier |
| `timestamp` | ISO 8601 | UTC time of check |
| `nlp_ready` | boolean | NLP model initialized and ready for inference |
| `redis` | boolean | Redis client can ping (requires REDIS_URL to be set) |

**Status Codes:**
- `200 OK` — Service healthy
- `500` — Service error (uvicorn crashed, fatal exception)

### GET /ready (Kubernetes Readiness)

**Purpose:** Kubernetes-style readiness probe; identical to `/health`.

**Response:** Same as `/health`

### GET /live (Kubernetes Liveness)

**Purpose:** Kubernetes-style liveness probe; identical to `/health`.

**Response:** Same as `/health`

---

## How to Verify from Node.js Backend

### Option A: Simple Fetch Call

```typescript
import { buildPythonEndpoint, getPythonEngineConfig } from './config/pythonEngine.js';

async function checkPythonService() {
  const config = getPythonEngineConfig();
  const healthUrl = buildPythonEndpoint('/health', config);
  
  try {
    const response = await fetch(healthUrl, { timeout: 5000 });
    if (!response.ok) {
      console.error(`Health check failed: HTTP ${response.status}`);
      return false;
    }
    
    const health = await response.json();
    console.log('Python service health:', health);
    return health.nlp_ready && health.redis;
  } catch (err) {
    console.error('Python service unreachable:', err);
    return false;
  }
}
```

### Option B: Integration Test

```typescript
// server/src/tests/pythonServiceHealth.test.ts
import { describe, it, expect } from 'vitest';
import { buildPythonEndpoint, getPythonEngineConfig } from '../config/pythonEngine.js';

describe('Python Citation Service', () => {
  it('should respond to health check', async () => {
    const config = getPythonEngineConfig();
    const url = buildPythonEndpoint('/health', config);
    
    const response = await fetch(url, { timeout: 5000 });
    expect(response.status).toBe(200);
    
    const body = await response.json();
    expect(body).toHaveProperty('status', 'ok');
    expect(body).toHaveProperty('service', 'aivis-deep-analysis');
    expect(body).toHaveProperty('nlp_ready');
    expect(body).toHaveProperty('redis');
  });
});
```

---

## How to Verify from Command Line

### Option A: cURL (Local Dev or Railway SSH)

```bash
# Direct curl
curl -v http://python.railway.internal:8000/health

# With internal key header (if configured)
curl -v \
  -H "X-Internal-Key: your-secret-key" \
  http://python.railway.internal:8000/health

# Pretty-print JSON response
curl -s http://python.railway.internal:8000/health | jq .
```

### Option B: Node.js CLI Script

```bash
# Using the verification script
npm.cmd run verify:python-service

# Or directly with ts-node
npx.cmd ts-node tools/verify-python-service-health.ts

# With load test (100 concurrent requests)
npx.cmd ts-node tools/verify-python-service-health.ts --load-test

# With custom timeout (10 seconds)
npx.cmd ts-node tools/verify-python-service-health.ts --timeout=10000
```

### Option C: Railway CLI

```bash
# View python service logs (last 50 lines)
railway logs -s python --limit 50

# Follow logs in real-time
railway logs -s python --follow

# SSH into python service container
railway shell -s python

# Once inside, test locally:
curl -v http://localhost:8000/health
```

---

## Health Check Interpretation

### All Green ✅

```json
{
  "status": "ok",
  "nlp_ready": true,
  "redis": true
}
```

**Meaning:** Service is fully operational. All systems go.

**Action:** None required.

---

### NLP Not Ready ⚠️

```json
{
  "status": "ok",
  "nlp_ready": false,
  "redis": true
}
```

**Meaning:** Service is running, but NLP model is still loading.

**Causes:**
- Service just started (cold boot)
- NLP model file missing or corrupted
- Insufficient memory to load model

**Duration:** Usually resolves in 20-40 seconds. If persistent (> 2 min), service needs restart.

**Action:**
1. Wait 30 seconds and retry
2. Check logs: `railway logs -s python --follow`
3. If still failing, restart: Railway dashboard → python → Restart

---

### Redis Not Available ⚠️

```json
{
  "status": "ok",
  "nlp_ready": true,
  "redis": false
}
```

**Meaning:** NLP is ready, but Redis is unavailable. Deduplication won't work.

**Causes:**
- `REDIS_URL` not set in environment
- Redis service down or unreachable
- Network policy blocks connection

**Impact:** Audit deduplication won't prevent duplicate processing. Audits may run twice for concurrent identical requests.

**Action:**
1. Verify `REDIS_URL` is set: Railway dashboard → python → Variables
2. Verify Redis service is running: Railway dashboard → Redis service
3. Check network linking: Ensure python service is linked to Redis

---

### Service Down ❌

```
Error: connect ECONNREFUSED / fetch failed / HTTP 500
```

**Meaning:** Python service is not responding to HTTP requests.

**Causes:**
- Service crashed or failed to start
- Port not exposed correctly
- Network unreachable
- uvicorn process died

**Action:**
1. Check service status: Railway dashboard → python → status indicator
2. View logs: `railway logs -s python --limit 100`
3. Restart service: Railway dashboard → python → Restart
4. Check recent deploys for build errors

---

## Performance Baselines

| Scenario | Response Time | Status |
|----------|---|---|
| Healthy, full boot | < 100ms | ✅ Excellent |
| Healthy, warm response | < 50ms | ✅ Excellent |
| NLP loading | < 500ms | ⚠️ Expected (temporary) |
| Redis timeout (optional) | < 1000ms | ⚠️ Acceptable |
| Network latency | < 200ms | ✅ Good |
| Slow/overloaded | 500-2000ms | ⚠️ Degrade gracefully |
| Timeout | > 5000ms | ❌ Service down |

---

## Environment Variables Reference

| Variable | Required | Default | Example |
|----------|----------|---------|---------|
| `PORT` | No | `8000` | `8000` |
| `PYTHON_SERVICE_URL` | No* | Auto-discovered | `http://python.railway.internal:8000` |
| `PYTHON_INTERNAL_KEY` | No | Empty | `your-secret-key` |
| `REDIS_URL` | No | Empty | `redis://localhost:6379` |
| `REDIS_PRIVATE_URL` | No | Empty | `redis://redis.railway.internal:6379` |
| `PYTHON_HEALTH_CHECK_INTERVAL_MS` | No | `60000` | `30000` |
| `PYTHON_REQUEST_TIMEOUT_MS` | No | `15000` | `20000` |
| `ALLOWED_ORIGINS` | No | `http://localhost:3001` | `https://api.aivis.biz,https://aivis.biz` |

\* On Railway, auto-discovery works if python service is linked to node service.

---

## Railway Integration Points

### 1. Health Check Configuration

**File:** `python/railway.json`

```json
{
  "deploy": {
    "healthcheckPath": "/health",
    "healthcheckTimeout": 300,
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 10
  }
}
```

**Meaning:**
- Railway polls `GET /health` every 30 seconds (default)
- If no response within 300ms, considered unhealthy
- Service restarts up to 10 times if it crashes

### 2. Service Linking

To enable automatic DNS resolution (`python.railway.internal`):

1. Railway dashboard → Node.js service
2. **Deployments** tab → Currently active deployment
3. **Settings** → **Links** section
4. Add link to python service
5. Redeploy Node.js service

After linking, `python.railway.internal` is resolvable from Node.js service.

### 3. Environment Variable Injection

Railway automatically injects:
- `RAILWAY_ENVIRONMENT` (e.g., "production")
- `RAILWAY_STATIC_URL` (public URL if configured)
- `PORT` (container port)

Custom variables configured in Railway dashboard are available to service.

---

## Monitoring & Alerting Setup

### Real-time Log Monitoring

```bash
# Follow python service logs (requires Railway CLI)
railway logs -s python --follow

# Filter for errors
railway logs -s python --follow | grep -i "error\|failed\|exception"

# Filter for health checks
railway logs -s python --follow | grep "/health"
```

### Periodic Health Check Script

Create a cron job or scheduled task:

```bash
#!/bin/bash
# check-python-health.sh

HEALTH_URL="http://python.railway.internal:8000/health"
RESPONSE=$(curl -s -w "%{http_code}" "$HEALTH_URL")
HTTP_CODE="${RESPONSE: -3}"

if [ "$HTTP_CODE" != "200" ]; then
  echo "⚠️  Python service health check failed: HTTP $HTTP_CODE"
  # Send alert (email, Slack, etc.)
fi
```

**Schedule:** Run every 5 minutes

### Application Insights Integration

In your Node.js backend:

```typescript
import { trackEvent } from '@microsoft/applicationinsights-web';

async function monitorPythonHealth() {
  const config = getPythonEngineConfig();
  const healthUrl = buildPythonEndpoint('/health', config);
  
  try {
    const response = await fetch(healthUrl, { timeout: 5000 });
    const health = await response.json();
    
    trackEvent({
      name: 'PythonServiceHealth',
      properties: {
        status: health.status,
        nlp_ready: health.nlp_ready,
        redis: health.redis,
        http_code: response.status,
      },
    });
  } catch (err) {
    trackEvent({
      name: 'PythonServiceHealthFailed',
      properties: {
        error: err.message,
      },
    });
  }
}

// Run every 60 seconds
setInterval(monitorPythonHealth, 60_000);
```

---

## Troubleshooting Flowchart

```
Health Check Failed?
│
├─ HTTP 500 / Exception?
│  ├─ Check logs: railway logs -s python --limit 100
│  ├─ Is NLP model path correct?
│  ├─ Is uvicorn process running?
│  └─ Restart: railway up (rebuild from scratch)
│
├─ Timeout / Connection Refused?
│  ├─ Is python service running? (Railway dashboard)
│  ├─ Is port 8000 exposed?
│  ├─ Is DNS resolving? (railway run bash → nslookup python.railway.internal)
│  └─ Restart: Railway dashboard → python → Restart
│
├─ nlp_ready: false (> 60 seconds)?
│  ├─ Check logs for model loading errors
│  ├─ Verify model file exists in container
│  ├─ Check available memory
│  └─ Increase container memory if needed
│
├─ redis: false?
│  ├─ Check REDIS_URL environment variable
│  ├─ Is Redis service running?
│  ├─ Is python service linked to Redis?
│  └─ Update environment and redeploy
│
└─ Still failing?
   └─ Escalate: Check Railway infrastructure status
```

---

## References

- **Service Code:** `python/app.py` (FastAPI application)
- **Config:** `server/src/config/pythonEngine.ts` (Discovery, timeout, retry logic)
- **Health Route:** `server/src/routes/healthRoutes.ts` (Node.js `/api/health`)
- **Consumer:** `server/src/services/deepAnalysisClient.ts` (Makes requests to python)
- **Tests:** `server/src/tests/pythonServiceHealth.test.ts` (Verification tests)
- **Railway Config:** `python/railway.json` (Deployment, health check policy)
- **Verification Script:** `tools/verify-python-service-health.ts` (Automated checker)
- **DNS Script:** `scripts/verify-python-railway-dns.sh` (Railway DNS verification)
