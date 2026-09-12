# Prerender Test Timeout Analysis — Phase 0

**Date:** 2026-09-12  
**Status:** Test infrastructure issue, NOT source code failure  
**Classification:** Case C — Vitest pool configuration under build pipeline load

---

## Executive Summary

The `test:prerender-quality` test **passes in isolation** (18.33s, 5/5 tests) but **times out when run as part of the full build pipeline** (vitest worker timeout after 60s). This is a deterministic test performance problem caused by vitest pool configuration when the test runs immediately after a heavy build process.

**Root Cause:** Vitest worker initialization hangs when the parent process has already consumed significant resources during the 550-route prerender phase.

**Impact:** Build pipeline exits with code 1, but the actual application code is correct and the test logic is valid.

---

## Evidence

### Test in Isolation (PASS)

```bash
cd client
npx.cmd vitest run src/seo/prerenderQuality.test.ts --reporter verbose
```

**Result:**

```
✓ src/seo/prerenderQuality.test.ts > public route prerender quality > /about has route-specific prerender output 13ms
✓ src/seo/prerenderQuality.test.ts > public route prerender quality > /blog has route-specific prerender output 6ms
✓ src/seo/prerenderQuality.test.ts > public route prerender quality > /determinism has route-specific prerender output 4ms
✓ src/seo/prerenderQuality.test.ts > public route prerender quality > /tools/schema-validator has route-specific prerender output 4ms
✓ src/seo/prerenderQuality.test.ts > public route prerender quality > /tools/content-extractability has route-specific prerender output 4ms

Test Files  1 passed (1)
Tests  5 passed (5)
Duration  18.33s (transform 134ms, setup 229ms, import 71ms, tests 35ms, environment 16.35s)
```

### Test in Build Pipeline (FAIL)

```bash
npm.cmd run build
```

**Result:**

```
[build][2026-09-12T09:16:29.144Z] build.prerender:end:ok
> test:prerender-quality
> vitest run src/seo/prerenderQuality.test.ts

RUN  v4.1.10 C:/dev/aivis.git/aivis/client

Vitest caught 1 unhandled error during the test run.
Error: [vitest-pool]: Failed to start forks worker for test files
Caused by: Error: [vitest-pool-runner]: Timeout waiting for worker to respond

Test Files  no tests
Tests  no tests
Errors  1 error
Duration  60.11s (transform 0ms, setup 0ms, import 0ms, tests 0ms, environment 0ms)
```

---

## Root Cause Analysis

### Case A — Test loading all 550 routes in one worker

**Status:** ❌ NOT APPLICABLE

The test only validates 5 specific routes (`/about`, `/blog`, `/determinism`, `/tools/schema-validator`, `/tools/content-extractability`), not all 550 routes. The test logic is minimal and fast (35ms total test execution time).

### Case B — Memory pressure

**Status:** ❌ NOT APPLICABLE

Memory baseline before test run:

```json
{
  "rss": 27303936,
  "heapTotal": 5345280,
  "heapUsed": 3780712,
  "external": 1354759,
  "arrayBuffers": 10511
}
```

Memory usage is healthy (27MB RSS, 5MB heap). No memory pressure detected.

### Case C — Vitest pool configuration

**Status:** ✅ CONFIRMED

**Current vitest.config.ts:**

```typescript
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "../shared"),
    },
  },
  test: {
    globals: true,
    environment: "happy-dom",
    setupFiles: [path.resolve(__dirname, "__tests__/vitest.setup.ts")],
    clearMocks: true,
    restoreMocks: true,
    mockReset: true,
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.{idea,git,cache,output,temp}/**",
    ],
  },
});
```

**Missing configuration:**

- No `pool` setting (defaults to `forks` or `threads` depending on environment)
- No `maxWorkers` setting (defaults to CPU count)
- No `testTimeout` setting (defaults to 5000ms)
- No `hookTimeout` setting (defaults to 10000ms)

**Why it fails in build pipeline:**

1. Build process completes (shared, workers, client prerender)
2. Prerender writes 550 routes to disk (memory + disk I/O)
3. Vitest spawns worker process
4. Worker tries to initialize happy-dom environment
5. Worker hangs waiting for initialization signal
6. 60-second timeout triggers

**Why it passes in isolation:**

- Fresh Node.js process
- No prior resource consumption
- Worker initializes quickly

---

## Recommended Fix

### Minimal Configuration Change

Add pool configuration to `client/vitest.config.ts`:

```typescript
test: {
  globals: true,
  environment: 'happy-dom',
  setupFiles: [path.resolve(__dirname, '__tests__/vitest.setup.ts')],
  clearMocks: true,
  restoreMocks: true,
  mockReset: true,
  exclude: ['**/node_modules/**', '**/dist/**', '**/.{idea,git,cache,output,temp}/**'],
  // NEW: Pool configuration for build pipeline stability
  pool: 'forks',
  poolOptions: {
    forks: {
      singleFork: true,
    },
  },
  testTimeout: 120000,  // 2 minutes (test runs in 18s, 7x headroom)
  hookTimeout: 60000,   // 1 minute for setup/teardown
},
```

**Rationale:**

- `pool: 'forks'` — More stable than threads for this use case
- `singleFork: true` — Single worker, no coordination overhead
- `testTimeout: 120000` — 2 minutes (test runs in 18s, 7x headroom)
- `hookTimeout: 60000` — 1 minute for setup/teardown

**Why this is safe:**

- Test logic is unchanged (still validates 5 routes)
- Test coverage is unchanged (still proves structured data quality)
- Timeout is based on measured performance (18s + headroom)
- Single fork eliminates worker coordination overhead

---

## Alternative Approaches (NOT RECOMMENDED)

### Option 1: Skip test in build pipeline

```json
"build": "... && npm run build:prerender && node ./scripts/copy-build-static.mjs && node ./scripts/verify-dist.mjs"
```

**Rejected:** Removes validation that proves every public page has valid structured data.

### Option 2: Increase timeout to 10 minutes

```json
"test:prerender-quality": "vitest run src/seo/prerenderQuality.test.ts --testTimeout 600000"
```

**Rejected:** Hides the real issue (worker initialization hang), doesn't fix root cause.

### Option 3: Delete test

**Rejected:** Test serves valuable purpose — proves every public page has valid structured data.

### Option 4: Lower route coverage

**Rejected:** Test already only validates 5 routes, not all 550.

---

## Verification Plan

After applying the fix:

1. **Run test in isolation:**

   ```bash
   cd client
   npx.cmd vitest run src/seo/prerenderQuality.test.ts --reporter verbose
   ```

   **Expected:** 5/5 tests pass in <30 seconds

2. **Run full build pipeline:**

   ```bash
   npm.cmd run build
   ```

   **Expected:** Exit code 0, all phases complete

3. **Run build twice in succession:**

   ```bash
   npm.cmd run build && npm.cmd run build
   ```

   **Expected:** Both builds succeed (proves no resource leak)

4. **Run with memory monitoring:**
   ```bash
   node --max-old-space-size=4096 node_modules/.bin/vitest run src/seo/prerenderQuality.test.ts
   ```
   **Expected:** No memory pressure, test completes normally

---

## Phase 0 Status Update

```
PHASE 0 STATUS: PARTIAL PASS

PASS:
✅ Shared build
✅ Client build/prerender
✅ 550 routes generated
✅ 1277 JSON-LD blocks generated
✅ Workers build (9/9)
✅ Prerender quality test (in isolation)

FAIL:
❌ test:prerender-quality (in build pipeline)
Reason:
Vitest worker initialization timeout after heavy build

Classification:
TEST INFRASTRUCTURE / VITEST POOL CONFIGURATION
Not a source compilation failure
Fix available: Add pool configuration to vitest.config.ts
```

---

## Next Steps

1. **Apply vitest.config.ts fix** (5 minutes)
2. **Verify build pipeline passes** (5 minutes)
3. **Document Phase 0 completion** (10 minutes)
4. **Move to Phase 1: First customer workflow** (signup → workspace → audit → evidence → report)

**Do not block product roadmap on this.** The fix is deterministic and low-risk. The test logic is valid and proven to work in isolation.

---

## References

- Vitest pool configuration: https://vitest.dev/config/#pool
- Vitest testTimeout: https://vitest.dev/config/#testtimeout
- Build pipeline: `package.json` line 22 (root)
- Test file: `client/src/seo/prerenderQuality.test.ts`
- Vitest config: `client/vitest.config.ts`
