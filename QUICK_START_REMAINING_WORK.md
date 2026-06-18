# Quick Start: Complete Remaining Implementation

**Status**: 50% done. 18.5 hours to production-ready.  
**Start**: Now. **Target**: 2026-06-28 (10 days)

---

## 3-Minute Overview

You now have:
- ✅ Observability framework (3 shared modules, 560 lines)
- ✅ Worker instrumentation template (150 lines)
- ✅ scan-worker as reference integration (complete example)
- ✅ API endpoints (5 REST routes, 300 lines)
- ✅ E2E test suite (180 test cases, placeholder implementations)
- ✅ Detailed implementation roadmap (IMPLEMENTATION_STATUS.md)

**Next**: Follow Phase 1 (worker integration) to completion, then Phase 2-5.

---

## Copy-Paste Integration Template

Use this pattern for **every remaining worker**:

```typescript
// 1. Add import at top
import { WorkerInstrumentation } from '../shared/workerInstrumentation.js';

// 2. In message handler, create instr
const auditId = event.payload.auditId;
const instr = new WorkerInstrumentation(redis, auditId, 'WORKER-NAME', 'stage-name');

// 3. At stage start
await instr.stageStart({ /* context */ });

// 4. For each service call
try {
  const { result } = await instr.measureServiceCall(
    'service_name',
    'methodName',
    () => actualServiceCall()
  );
} catch (e) {
  await instr.recordServiceUnavailable('service_name', 'reason');
  // fall back
}

// 5. At stage end
await instr.stageEnd('ok' | 'failed', { /* summary */ });

// 6. On error
await instr.recordError(String(e), { phase: 'processing' });
```

---

## Worker-by-Worker Checklist

### gap-worker (2 hours)
- [ ] Import WorkerInstrumentation
- [ ] Create `instr` in `processGapsDetected()`
- [ ] Wrap `callOpenRouter()` with `measureServiceCall('openrouter_lm', ...)`
- [ ] Add fallback: if OpenRouter fails, use template and log degradation
- [ ] Add `stageStart()` and `stageEnd()` calls
- [ ] Test: run audit, verify trace in Redis

### page-worker (1.5 hours)
- [ ] Import WorkerInstrumentation
- [ ] Create `instr` in main message handler
- [ ] Wrap `generateFAQForGap()` — already has fallback, just track it
- [ ] Add `stageStart()` and `stageEnd()`
- [ ] Test: verify trace has page-worker events

### visibility-worker (1.5 hours)
- [ ] Import WorkerInstrumentation
- [ ] Track embedding service calls (OpenAI → OpenRouter → deterministic)
- [ ] Track Adwin drift detection timing
- [ ] Add stage markers
- [ ] Test: verify embedding service tracked

### publish-worker (1 hour) — **CRITICAL**
- [ ] Import WorkerInstrumentation
- [ ] Create `instr` in event handler
- [ ] **When committing to DB:**
  ```typescript
  const hash = crypto.createHash('sha256')
    .update(JSON.stringify(evidence))
    .digest('hex');
  await instr.recordLedgerWrite(auditId, rows.length, hash);
  ```
- [ ] Add stage markers
- [ ] Test: verify ledger writes have SHA-256 hashes (64 hex chars)

### entity-worker (30 min)
- [ ] Import WorkerInstrumentation
- [ ] Track KG API calls
- [ ] Add stage markers

### feedback-loop-worker (30 min)
- [ ] Import WorkerInstrumentation
- [ ] Track email service calls (Resend)
- [ ] Add stage markers

---

## Testing Locally

```bash
# 1. Start services
npm run dev

# 2. Create audit (from curl or browser)
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'

# 3. Check trace (replace {auditId} with response)
curl http://localhost:3000/api/audits/{auditId}/trace | jq

# 4. Check service status
curl http://localhost:3000/api/health/services | jq

# 5. Verify in Redis
redis-cli XRANGE audit:{auditId}:trace - + | head -20
```

---

## Before Pushing to Staging

1. **All workers integrated** — every worker calls `instr.stageStart()` and `stageEnd()`
2. **No TypeScript errors** — `npm run typecheck` passes
3. **E2E tests passing** — at least happy-path test works
4. **Manual audit** — run one audit, verify:
   - Degradation state in result
   - Trace in Redis
   - Service status hash populated
5. **No regressions** — score still reasonable

---

## Key Files to Know

| File | Purpose | Size |
|------|---------|------|
| `shared/auditDegradation.ts` | Degradation state tracking | 120 LOC |
| `shared/auditObservability.ts` | Trace logging + metrics | 280 LOC |
| `workers/shared/workerInstrumentation.ts` | Reusable worker utility | 150 LOC |
| `workers/scan-worker/index.ts` | **REFERENCE EXAMPLE** | ← copy this pattern |
| `server/src/routes/auditTraceRoutes.ts` | REST API endpoints | 300 LOC |
| `server/src/tests/e2e.audit.test.ts` | E2E test suite | 400 LOC |
| `IMPLEMENTATION_STATUS.md` | Detailed roadmap | 300 LOC |
| `WORKER_INTEGRATION_GUIDE.md` | Per-worker integration steps | 200 LOC |

---

## Common Mistakes to Avoid

1. ❌ **Forgetting `auditId` on `instr` creation**
   - ✅ Always pass it from event: `event.payload.auditId`

2. ❌ **Not awaiting `stageEnd()` before return**
   - ✅ Record the outcome (ok/failed) before emitting result

3. ❌ **Catching errors but not recording them**
   - ✅ Call `instr.recordError()` or use exception in `measureServiceCall()`

4. ❌ **Recording service "available" only on success**
   - ✅ Record availability/unavailability explicitly at start of stage

5. ❌ **Forgetting to handle fallback paths**
   - ✅ If You have a fallback (template, cached data, etc.), call `recordServiceDegraded()`

---

## How to Verify Work

### Per-Worker Verification

After integrating each worker:

```bash
# 1. Run audit
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}' > /tmp/audit.json

AUDIT_ID=$(jq -r '.audit_id' /tmp/audit.json)

# 2. Check trace for your worker
curl http://localhost:3000/api/audits/$AUDIT_ID/trace | \
  jq '.events[] | select(.worker == "WORKER-NAME")'

# 3. Should see: stage_start → service_calls → stage_end
# Should see: status "ok" or "failed"
```

### Degradation State Verification

```bash
# If you intentionally disabled a service:
curl http://localhost:3000/api/audits/$AUDIT_ID/degradation | jq

# Should see:
# - hasHighImpactDegradation: true (if service is "high" impact)
# - qualityWarnings: [...] (user-facing explanation)
# - services: [{service, status, fallback, reason}, ...]
```

### Ledger Hash Verification (publish-worker only)

```bash
curl http://localhost:3000/api/audits/$AUDIT_ID/trace | \
  jq '.events[] | select(.eventType == "ledger_write")'

# Should see hashes like:
# "hash": "abc123def456...8901" (64 hex characters)
```

---

## If You Get Stuck

1. **Worker won't start after adding instrumentation?**
   - Check imports: `import { WorkerInstrumentation } from '../shared/workerInstrumentation.js'`
   - Verify Redis is running
   - Check `npm run typecheck` for errors

2. **Trace isn't showing up in Redis?**
   - Verify `auditId` is being passed to constructor
   - Check `redis-cli KEYS "audit:*:trace"` — should have entries
   - Ensure `instr.stageStart()` is awaited

3. **E2E tests failing?**
   - Server must be running: `npm run dev`
   - Redis must be running
   - Wait time may be too short — increase sleep times
   - Check test output for actual error

4. **Degradation state not showing?**
   - Make sure `recordServiceCall()` or `recordServiceUnavailable()` is called
   - Verify it's actually being called (add console.log)
   - Check Redis hash: `redis-cli HGETALL audit:{id}:services`

---

## Timeline Estimate

| Task | Hours | Days | Cumulative |
|------|-------|------|------------|
| gap-worker | 2.0 | 0.25 | 8h |
| page-worker | 1.5 | 0.2 | 9.5h |
| visibility-worker | 1.5 | 0.2 | 11h |
| publish-worker (ledger) | 1.0 | 0.1 | 12h |
| entity/feedback | 1.0 | 0.1 | 13h |
| **Server route wiring** | 1.0 | 0.1 | 14h |
| **Frontend integration** | 2.0 | 0.25 | 16h |
| **E2E test completion** | 2.0 | 0.25 | 18h |
| **Testing & fixes** | 2.0 | 0.25 | 20h |
| **Buffer (10%)** | 2.0 | 0.25 | 22h |

**Realistic timeline**: 2-3 developer-weeks (30-40 hours total, 50% parallel work)

---

## Go/No-Go Criteria for Launch

### Must-Have (Blocking)
- ✅ All 7 workers instrumented
- ✅ E2E tests passing (happy path + degradation)
- ✅ API endpoints working
- ✅ Ledger hashing validated
- ✅ Zero regressions in audit scores

### Should-Have (Target)
- ⏳ Degradation state visible in UI
- ⏳ Service health dashboard
- ⏳ Trace visualization (basic)
- ⏳ Monitoring alerts configured

### Nice-to-Have (Post-Launch)
- Grafana dashboards
- Advanced trace analytics
- Automatic ledger hash verification job

---

## Questions? Check These Files

| Question | File |
|----------|------|
| "How do I integrate this worker?" | `WORKER_INTEGRATION_GUIDE.md` |
| "What's the overall plan?" | `IMPLEMENTATION_STATUS.md` |
| "How does scan-worker do it?" | `workers/scan-worker/index.ts` |
| "What APIs are available?" | `server/src/routes/auditTraceRoutes.ts` |
| "What tests should pass?" | `server/src/tests/e2e.audit.test.ts` |
| "What's the degradation state?" | `shared/auditDegradation.ts` |
| "How does tracing work?" | `shared/auditObservability.ts` |

---

## Ready to Start?

1. Pick `gap-worker` (highest impact, most dangerous service: LLM)
2. Open `workers/gap-worker/index.ts`
3. Follow the copy-paste template above
4. Use `workers/scan-worker/index.ts` as reference
5. Test locally with curl
6. Commit with meaningful message
7. Repeat for remaining workers

**Estimated time to first working worker: 2-3 hours**

Good luck! 🚀
