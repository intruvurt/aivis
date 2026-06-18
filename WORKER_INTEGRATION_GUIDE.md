# Worker Integration Guide
## Adding Observability & Degradation Tracking to AiVIS Workers

This guide shows how to integrate observability and service degradation tracking into each worker using the `WorkerInstrumentation` utility.

---

## Quick Start Pattern

### 1. Import the utility at top of worker
```typescript
import { WorkerInstrumentation } from '../shared/workerInstrumentation.js';
```

### 2. Create instrumentation in main loop
```typescript
// In message processing loop
const auditId = String(msg.auditId);
const instr = new WorkerInstrumentation(redis, auditId, 'scan-worker', 'scan');

try {
  await instr.stageStart({ url, userId });
  
  // ... do work ...
  
  // For each external API call:
  const { result, duration } = await instr.measureServiceCall(
    'cloudflare_browser_run',
    'fetchViaCFBrowserRun',
    () => fetchViaCFBrowserRun(url)
  );
  
  // Or manually record:
  try {
    const html = await fetchViaCFBrowserRun(url);
    await instr.recordServiceCall('cloudflare_browser_run', 'fetchViaCFBrowserRun', 'success', duration);
  } catch (e) {
    await instr.recordServiceCall('cloudflare_browser_run', 'fetchViaCFBrowserRun', 'error', duration, String(e));
    // Fall back to HTTPS
    const html = await fetchViaHTTPS(url);
    await instr.recordServiceDegraded('cloudflare_browser_run', 'https_fetch', 'CF credentials missing');
  }
  
  // ... emit result ...
  
  await instr.stageEnd('ok', { extracted: 42 });
} catch (err) {
  await instr.recordError(String(err), { phase: 'extraction' });
  await instr.stageEnd('failed', { error: String(err) });
  // ... send to DLQ ...
}
```

---

## Integration Checklist by Worker

### ✅ scan-worker (Stage 1: URL Scraper)

**What to instrument:**
- CloudFlare Browser Run fetch (`cloudflare_browser_run`)
- HTTPS fallback (`playwright_scraper` when CF fails)
- SERP API calls (`serp_api`)

**Integration points:**
1. Line ~30: Create `instr` after message pulled from queue
2. Line ~110: Wrap `fetchViaCFBrowserRun()` → `instr.measureServiceCall()`
3. Line ~130: Wrap `fetchSERPSignals()` → try/catch with `recordServiceCall`
4. Line ~280: At stageEnd, call `instr.stageEnd('ok' | 'failed')`

**Changes needed:**
```typescript
// BEFORE:
const html = await fetchViaCFBrowserRun(url);
const serpSignals = await fetchSERPSignals(url);

// AFTER:
const { result: html, duration: d1 } = await instr.measureServiceCall(
  'cloudflare_browser_run',
  'fetchViaCFBrowserRun',
  () => fetchViaCFBrowserRun(url)
);

let serpSignals;
try {
  const { result } = await instr.measureServiceCall(
    'serp_api',
    'fetchSERPSignals',
    () => fetchSERPSignals(url)
  );
  serpSignals = result;
} catch (e) {
  await instr.recordServiceUnavailable('serp_api', 'API_KEY_MISSING');
  serpSignals = null;
}
```

---

### ⏳ gap-worker (Stage 2: Gap Analysis)

**What to instrument:**
- OpenRouter LLM calls (gap generation) → `openrouter_lm`
- Knowledge Graph entity checks → `knowledge_graph`
- Web search (You.com) → `web_search_you`

**Integration points:**
1. Line ~40: Create `instr` after message pulled
2. Line ~150: Wrap OpenRouter prompts in `instr.measureServiceCall()`
3. Line ~200: Wrap KG entity lookups
4. Line ~300: At end, `instr.stageEnd(status)`

**Critical**: If OpenRouter is unavailable, record degradation (fallback to template gaps):
```typescript
let gaps;
try {
  const { result } = await instr.measureServiceCall(
    'openrouter_lm',
    'generateGaps',
    () => callOpenRouter(systemPrompt, userPrompt)
  );
  gaps = parseGaps(result);
} catch (e) {
  await instr.recordServiceDegraded('openrouter_lm', 'template', 'API_KEY_MISSING');
  gaps = buildTemplateGaps(scan); // Fallback template
}
```

---

### ⏳ page-worker (Stage 3: Remediation Content)

**What to instrument:**
- OpenRouter LLM for FAQ generation → `openrouter_lm`
- Template fallback tracking (already has it in code, just log it)

**Integration points:**
1. Line ~20: Create `instr`
2. Line ~75: Wrap `generateFAQForGap()` (already has internal fallback logic)
3. Line ~145: Record that we used template FAQ generation

**Changes:**
```typescript
// In generateFAQForGap function:
if (!OPENROUTER_API_KEY) {
  await instr.recordServiceUnavailable('openrouter_lm', 'API_KEY_MISSING');
  return buildTemplateFAQ(query, entityName, enginesMissing);
}

const { result: faqItems } = await instr.measureServiceCall(
  'openrouter_lm',
  'generateFAQForGap',
  () => callOpenRouterForFAQ(...)
);

return faqItems;
```

---

### ⏳ visibility-worker (Stage 4: Visibility Scoring)

**What to instrument:**
- Embedding service (OpenAI → OpenRouter → deterministic) → `openai_embedding`
- Semantic drift detection (Adwin analysis) - monitor duration

**Integration points:**
1. Line ~30: Create `instr`
2. Line ~100: Wrap embedding calls
3. Line ~200: Record any Adwin drift detection results

---

### ⏳ publish-worker (Stage 5: Ledger Commit)

**What to instrument:**
- Database writes (record ledger commits with hashes)
- Citation hashing → any hash computation errors

**Critical: This is where we prove ledger immutability.**

```typescript
// When committing to DB:
const insertedRows = await db.query(INSERT_LEDGER_SQL, [evidence]);
const ledgerHash = computeSHA256(JSON.stringify(evidence));
await instr.recordLedgerWrite(auditId, insertedRows.length, ledgerHash);
```

---

### ⏳ feedback-loop-worker (Stage 6: Feedback)

**What to instrument:**
- Email sending (Resend API) → `resend_email`
- Scheduled recheck calls → external service calls

---

### ⏳ entity-worker (Optional/Parallel)

**What to instrument:**
- Entity extraction from page
- Knowledge Graph lookups → `knowledge_graph`
- Wikidata API calls (if used)

---

## Integration Steps (In Order)

### Phase 1: Wire `scan-worker` (High Impact) — **2-4 hours**
1. Add WorkerInstrumentation import
2. Create `instr` in message loop
3. Wrap CloudFlare Browser Run call
4. Wrap SERP API call
5. Add `stageStart()` and `stageEnd()` calls
6. Test locally: run audit, verify trace logged to Redis

### Phase 2: Wire `gap-worker` + `page-worker` (High Impact) — **3-5 hours**
- Follow same pattern for gap generation
- Add OpenRouter fallback tracking
- Test: run audit, verify degradation_state shows up

### Phase 3: Wire remaining workers (Medium Impact) — **3-4 hours**
- `visibility-worker`: embedding tracking
- `publish-worker`: **ledger write hashing** (critical)
- `entity-worker`: KG tracking
- `feedback-loop-worker`: email service tracking

### Phase 4: Wire API routes (Low overhead) — **1-2 hours**
- `/api/audits/{id}/trace` endpoint
- `/api/audits/{id}/degradation` endpoint
- `/api/health/services` endpoint

### Phase 5: Wire frontend (1-2 hours)
- Display degradation_state on audit details page
- Show service status badge

### Phase 6: E2E tests (2-3 sprints)
- Happy path test
- Degradation test
- Ledger verification test

---

## Code Patterns

### Pattern 1: Measure a simple API call
```typescript
const { result, duration, status } = await instr.measureServiceCall(
  'serp_api',
  'fetchSERPSignals',
  () => fetchSERPSignals(url)
);
```

### Pattern 2: Try API, fall back to template
```typescript
let result;
try {
  ({ result } = await instr.measureServiceCall(
    'openrouter_lm',
    'generateGaps',
    () => callOpenRouter(prompt)
  ));
} catch (e) {
  await instr.recordServiceUnavailable('openrouter_lm', `API error: ${e.message}`);
  result = buildTemplateGaps(scan);
}
```

### Pattern 3: Timeout handling
```typescript
// measureServiceCall already handles 30s timeout
// If you need custom timeout, wrap manually:
const start = Date.now();
try {
  const result = await Promise.race([
    fetchWithTimeout(url, 10_000), // 10s custom timeout
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10_000))
  ]);
  await instr.recordServiceCall('my_service', 'method', 'success', Date.now() - start);
} catch (e) {
  await instr.recordServiceCall('my_service', 'method', 'error', Date.now() - start, String(e));
}
```

### Pattern 4: Record ledger writes (in publish-worker)
```typescript
const rowCount = result.rows.length;
const hash = crypto.createHash('sha256').update(JSON.stringify(result)).digest('hex');
await instr.recordLedgerWrite(`ledger_${Date.now()}`, rowCount, hash);
```

---

## Testing Integration Locally

### Step 1: Start dev environment
```bash
npm run dev  # starts Redis + server + workers
```

### Step 2: Create audit (via API)
```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
```

### Step 3: Verify trace in Redis
```bash
# List all traces
redis-cli KEYS "audit:*:trace"

# Read a trace
redis-cli XRANGE audit:12345:trace - +

# Or via API:
curl http://localhost:3000/api/audits/12345/trace
```

### Step 4: Verify service tracking
```bash
redis-cli HGETALL audit:12345:services
# Expected output:
# 1) "cloudflare_browser_run"
# 2) "available"
# 3) "serp_api"
# 4) "available"
```

### Step 5: Check degradation state in audit response
```bash
curl http://localhost:3000/api/audits/12345 | jq '.degradation_state'
```

---

## Common Pitfalls

1. **Don't forget the audit ID** — every call needs `auditId` from the message
2. **Record service status early** — call `recordServiceAvailable` or `recordUnavailable` at the start of stage, not just on error
3. **Use `measureServiceCall` for clean metrics** — it handles timing + error recording automatically
4. **Catch timeouts explicitly** — some libraries swallow timeout errors; verify they're recorded
5. **Log before fallback** — record `recordServiceDegraded` before using template/cache to flag it for users

---

## Files Modified

- `workers/shared/workerInstrumentation.ts` — NEW: instrumentation utility
- `workers/scan-worker/index.ts` — ADD: instr import + calls (lines to add: ~30)
- `workers/gap-worker/index.ts` — ADD: instr import + calls (~40 lines)
- `workers/page-worker/index.ts` — ADD: instr import + calls (~20 lines)
- `workers/visibility-worker/index.ts` — ADD: instr import + calls (~30 lines)
- `workers/publish-worker/index.ts` — ADD: ledger hash recording (~15 lines)
- `workers/entity-worker/index.ts` — ADD: instr import + calls (~15 lines)
- `workers/feedback-loop-worker/index.ts` — ADD: instr import + calls (~15 lines)

**Total additions:** ~165 lines across 7 workers (average ~24 lines per worker)

---

## Validation Checklist

After integrating each worker:
- [ ] `npm run typecheck` passes
- [ ] Worker starts without errors
- [ ] Run manual audit, verify trace in Redis
- [ ] Verify degradation_state in final response
- [ ] Verify service status hash is populated
- [ ] Test with missing API key: verify fallback recorded

---

## Next Steps

1. Implement Phase 1 (scan-worker) as proof-of-concept
2. Validate E2E: run audit, check trace
3. Roll out Phases 2-3 to remaining workers
4. Wire API endpoints
5. Build E2E test suite
