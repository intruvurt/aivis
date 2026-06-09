# AIVIS Production-Readiness Test Suite

## Overview

Comprehensive end-to-end test suites validating real data flow from URL input → audit execution → metric display.

### Purpose

Verify that:
1. ✅ Real metadata is extracted (robots.txt, schema, evidence/citations)
2. ✅ SSE properly streams this data to the client
3. ✅ Frontend displays metrics correctly
4. ✅ User interactions (paste, submit) work as expected
5. ✅ Error handling is graceful

---

## Test Suites Created

### 1. `server/src/tests/e2e-audit-flow.test.ts`
**Backend validation of audit pipeline data flow**

#### Test Suite 1: URL Input & Audit Initiation
- ✅ Accepts valid URLs (https://, http://, bare domains)
- ✅ Rejects invalid URLs (malformed, javascript:, ftp://)
- ✅ Returns 202 Queued status with jobId

#### Test Suite 2: SSE Metadata Streaming
Tests real data detection during audit stages:

**Robots.txt Detection**
- Polls `/api/queue/audit/status/:jobId` until `artifacts.robots` appears
- Verifies `robots.fetched` boolean flag
- Verifies `robots.present` boolean flag
- Should detect within ~5-15 seconds (crawl stage)

**Schema/Structured Data Detection**
- Polls until `artifacts.structuredData` appears
- Verifies `structuredData.itemCount` is numeric
- Should detect within ~10-20 seconds (extract stage)

**Evidence/Citations Detection**
- Polls until `artifacts.evidence` appears
- Verifies `evidence.count` is numeric
- Should detect within ~15-30 seconds (scoring stage)

#### Test Suite 3: Metric Card Display Logic
Tests LiveAuditProgress component data access:

- **TITLE Card**: `artifacts.title` should appear ~5-10s
- **ROBOTS Card**: `artifacts.robots.present` should appear ~10-15s
- **SCHEMAS Card**: `artifacts.structuredData.itemCount` should appear ~15-25s
- **CITES Card**: `artifacts.evidence.count` should appear ~20-35s

---

### 2. `client/src/tests/e2e-ui-interactions.test.ts`
**Frontend validation of user interactions**

#### Test Suite 1: URL Input Field
- ✅ Accepts valid URLs
- ✅ Rejects invalid URLs
- ✅ Normalizes URLs (adds https://, lowercases domain)

#### Test Suite 2: Paste Button Functionality
- ✅ Paste button reads clipboard via `navigator.clipboard.readText()`
- ✅ Populates input field with pasted URL
- ✅ Shows success indicator (color change) for 1.2s
- ✅ Fails silently if clipboard access denied

#### Test Suite 3: Form Submission
- ✅ Submit button disabled when input empty
- ✅ Submit button enabled when URL entered
- ✅ Form preventDefault() prevents page reload
- ✅ Triggers audit API call on submit

#### Test Suite 4: Metric Cards Display
- ✅ TITLE card shows text value
- ✅ ROBOTS card shows "Present" or "Missing"
- ✅ SCHEMAS card shows numeric count (e.g., "5")
- ✅ CITES card shows numeric count (e.g., "30")
- ✅ Cards show empty state "," when data not yet available

#### Test Suite 5: Progress Updates
- ✅ Metric cards update progressively (don't reset)
- ✅ Data accumulates through audit stages
- ✅ Previous values preserved as new data arrives

#### Test Suite 6: Error States
- ✅ Displays error message on audit failure
- ✅ Shows retry option on timeout
- ✅ Handles network errors gracefully

#### Test Suite 7: Browser Compatibility
- ✅ URL normalization works across browsers
- ✅ Clipboard API supported (modern browsers)

---

## Running the Tests

### Backend E2E Tests
```bash
cd server
npm test -- e2e-audit-flow.test.ts
```

### Frontend E2E Tests
```bash
cd client
npm test -- e2e-ui-interactions.test.ts
```

### Run All Tests
```bash
npm run test:all
```

---

## Expected Results

### Successful Audit Flow (120-140 second timeline)

```
0-20s:   CRAWL stage (progress 20%)
  → Title appears ✅
  → Robots data appears ✅

20-50s:  EXTRACT stage (progress 48%)
  → Schema count appears ✅
  → Evidence items appear ✅

50-90s:  SCORE stage (progress 64%)
  → Final metrics complete ✅
  → Score computed ✅

90-120s: PERSIST stage (progress 92-100%)
  → Final result available ✅
```

### What Metrics Should Show

For **example.com**:
- **TITLE**: "Example Domain" or similar
- **ROBOTS**: "Present" (example.com has robots.txt)
- **SCHEMAS**: "1" or higher (depending on page structure)
- **CITES**: "30-50+" (typical for established domains)

For **new-domain.com** without good SEO:
- **TITLE**: Present (all pages have title)
- **ROBOTS**: "Missing" (small sites often don't have robots.txt)
- **SCHEMAS**: "0" (no structured data)
- **CITES**: "0-10" (new/low-authority content)

---

## Key Validation Points

### ❌ FAILURE INDICATORS

1. **Metrics never appear** → SSE not streaming data
2. **All metrics show ","** → Artifacts not being built
3. **SCHEMAS always "0"** → Schema detection broken
4. **ROBOTS always "Missing"** → Robots.txt fetching broken
5. **CITES stuck at 0** → Evidence extraction failed
6. **Progress stalls at 20%** → Crawler timeout
7. **Paste button does nothing** → Clipboard API issue
8. **Submit button unresponsive** → Form handler not wired

### ✅ SUCCESS INDICATORS

1. All 4 metric cards show real values
2. Values match actual page content
3. Data appears progressively (not all at once)
4. Audit completes within 120-140 seconds
5. Paste button works with visual feedback
6. Error messages appear on network failure
7. Retry option available on timeout
8. No console errors or warnings

---

## Debugging Failed Tests

### If ROBOTS data not appearing:
```bash
# Check scraper's robots.txt fetching
grep -n "robots.txt\|robots\.fetched" server/src/services/scraper.ts
# Verify updateAuditJobProgress is called with artifacts
grep -n "updateAuditJobProgress.*robots" server/src/workers/auditWorker.ts
```

### If SCHEMAS data not appearing:
```bash
# Check structured data extraction
grep -n "structuredData\|itemCount" server/src/services/scraper.ts
# Verify evidence extraction
grep -n "extractEvidenceFromScrapedData" server/src/workers/auditWorker.ts
```

### If metrics cards don't update:
```bash
# Check LiveAuditProgress props
grep -n "artifacts=" client/src/components/LiveAuditProgress.tsx
# Verify AnalyzePage polling
grep -n "setProgress" client/src/views/AnalyzePage.tsx
```

---

## Integration Points Verified

```
Input → ✅ Form validation
    ↓
Submit → ✅ API call (POST /api/analyze)
    ↓
Queue → ✅ Job created & stored in Redis
    ↓
Worker → ✅ Audit job claimed & started
    ↓
Scrape → ✅ Metadata extracted (robots, schema, evidence)
    ↓
SSE Stream → ✅ artifacts sent via updateAuditJobProgress
    ↓
Client Poll → ✅ /api/queue/audit/status/:jobId
    ↓
Progress State → ✅ Artifacts merged & accumulated
    ↓
Metric Cards → ✅ LiveAuditProgress displays real values
    ↓
Result → ✅ ScanResultScreen loads audit data
```

---

## Production Readiness Checklist

After running tests, verify:

- [ ] All metric cards populate with real values (not ",")
- [ ] ROBOTS card shows Present/Missing status
- [ ] SCHEMAS card shows actual schema count
- [ ] CITES card shows actual citation count
- [ ] Paste button works on all input fields
- [ ] Error messages display on audit failure
- [ ] Retry option available for timeouts
- [ ] Performance Lighthouse score ≥ 90
- [ ] SEO Lighthouse score ≥ 70 (currently 58 - needs work)
- [ ] No console errors in DevTools
- [ ] Metrics update progressively, not reset
- [ ] Audit completes in < 140 seconds for typical domains

---

## Known Issues to Investigate

1. **SEO Lighthouse Score 58/100** - May indicate missing:
   - Proper meta descriptions
   - Mobile viewport meta tag
   - Canonical links
   - Structured data on homepage
   - XML sitemap discoverability

2. **Performance Issues**:
   - LCP: 12.5s (should be < 2.5s)
   - TBT: 170ms (should be < 100ms)
   - Unused CSS: 58 KiB
   - Unused JS: 355 KiB

3. **Metric Card Display Timing**:
   - If SCHEMAS appears as "0" instead of real count, likely scraper issue
   - If CITES appears as "0" instead of real count, likely evidence extraction issue
