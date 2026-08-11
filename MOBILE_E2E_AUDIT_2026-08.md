# AiVIS Cite Ledger — Mobile E2E Audit

**Date:** 2026-08-11
**Scope:** Mobile visitor journey, authenticated journey, upload/document audit, AI visibility results, pricing/payment, desktop parity, cross-device regression.
**Method:** Static code audit of the client (Vite + React 19) and server (Express 5) against the 10-point mobile audit order. Evidence is file/line-referenced. No live device run was performed; findings are code-grounded and should be confirmed with the `ui-test-agent` Playwright suite at mobile viewport sizes.

---

## Executive Summary

The mobile experience is **structurally strong** in the areas that matter most for conversion:

- ✅ Hero CTA is above the fold and full-width on mobile (`Landing.tsx` `@media(max-width:540px)`).
- ✅ Auth form is mobile-first (`max-w-md`, full-width inputs, correct `autoComplete`).
- ✅ AI visibility results use a **What happened → Why → What next** narrative, not raw metrics first.
- ✅ `PromptIntelligenceTable` has a dedicated mobile stacked layout (not a clipped table).
- ✅ Scan result bottom action bar is mobile-aware (scrollable tab pills, stacked buttons).
- ✅ Authenticated `TopNav` locks body scroll when the mobile menu is open.

However, **5 concrete mobile bugs** were found, including one **P1** that directly matches the document-vs-website mismatch you flagged, and one **P2** that clips the dashboard's core data table on narrow screens.

---

## Bug Classification Report

### MOBILE-001 — Upload audit reuses website-oriented SSE progress language  ⚠️ P1

| Field | Value |
|---|---|
| **Area** | Audit Upload / SSE progress |
| **Severity** | **P1** |
| **Device** | All (mobile + desktop) |
| **Steps** | 1. Sign in (Alignment+ tier). 2. Open `/app/analyze?mode=upload`. 3. Upload `Quarterly AI Strategy Report.pdf`. 4. Watch the progress overlay. |
| **Expected** | Document-appropriate steps: `Reading document…` → `Extracting evidence…` → `Analyzing citation readiness…` → `Generating recommendations…` |
| **Actual** | Website-oriented steps: `Checking your website` / `Reading your page` / `Checking brand clarity` / `Checking trust signals` / `Comparing against live AI conversations` |
| **Root Cause** | The upload handler in `server/src/server.ts` calls `emitProgress(requestId, "extract", 20)`, `emitProgress(requestId, "schema", 35)`, `emitProgress(requestId, "ai1", 55)`, `emitProgress(requestId, "complete", 100)` — the **exact same step keys** as the URL-scan flow. The client maps these keys to website copy in `client/src/views/AnalyzePage.tsx` `PROGRESS_LABELS` (lines 400–417) and `PIPELINE_STEPS` (lines 419–433). There is no upload-specific label set. |
| **Fix** | Introduce an upload-specific step namespace (e.g. `upload_extract`, `upload_schema`, `upload_ai`) emitted by the server upload handler, and add matching `PROGRESS_LABELS` entries (`Reading document…`, `Extracting evidence…`, `Analyzing citation readiness…`, `Generating recommendations…`). The client already routes through `toProgressLabel()` so only the label map needs extending. |

**Integration map:**
```
Upload button
  ↓
POST /api/analyze/upload  (server.ts:20645)
  ↓
emitProgress("extract"|"schema"|"ai1"|"complete")  (server.ts:20885, 20958, 21172)
  ↓
SSE /api/audit/progress/:requestId  (auditQueueRoutes.ts)
  ↓
client openProgressStream → PROGRESS_LABELS  (AnalyzePage.tsx:400)
  ↓
LiveAuditProgress overlay shows website copy for a document
```

---

### MOBILE-002 — Landing mobile menu does not lock body scroll  ⚠️ P2

| Field | Value |
|---|---|
| **Area** | Mobile Navigation |
| **Severity** | **P2** |
| **Device** | Mobile |
| **Steps** | 1. Visit `/` on mobile. 2. Tap the hamburger. 3. Scroll. |
| **Expected** | Body scroll is locked while the menu is open (menu is `position: fixed`). |
| **Actual** | Body scrolls behind the open menu. The menu is `position: fixed` (`Landing.tsx` CSS line 614) but there is **no `document.body.style.overflow = 'hidden'`** effect. |
| **Root Cause** | `Landing.tsx` has a `navOpen` effect (lines 424–454) that only handles click-outside / Escape / link-click. It never sets body overflow. Contrast: the authenticated `TopNav.tsx` (lines 516–527) correctly locks scroll. |
| **Fix** | Add the same scroll-lock effect to `Landing.tsx`'s `navOpen` effect: set `document.body.style.overflow = 'hidden'` on open, restore on close/unmount. |

---

### MOBILE-003 — Dashboard "Priority pages" table clipped on narrow screens  ⚠️ P2

| Field | Value |
|---|---|
| **Area** | Dashboard Mobile Usability |
| **Severity** | **P2** |
| **Device** | Mobile (<640px) |
| **Steps** | 1. Sign in. 2. Open Dashboard. 3. Switch to the "activity" tab. 4. View "Priority pages". |
| **Expected** | The 5-column table (Site / Status / Score / Created / Open) is horizontally scrollable or reflows. |
| **Actual** | The table is wrapped in `<div className="mt-6 overflow-hidden rounded-3xl …">` (`Dashboard.tsx` line 823) with **no `overflow-x-auto`**. On a 360–390px viewport the 5 columns exceed the container and get clipped with no way to scroll. |
| **Root Cause** | `overflow-hidden` clips the table; the table has `min-w-full` but no horizontal scroll container. |
| **Fix** | Change the wrapper to `overflow-x-auto` (keep `rounded-3xl`), or add a mobile card layout like `PromptIntelligenceTable` does. |

---

### MOBILE-004 — Landing primary CTA hidden behind hamburger on mobile  ⚠️ P3

| Field | Value |
|---|---|
| **Area** | Landing / Mobile Navigation |
| **Severity** | **P3** |
| **Device** | Mobile |
| **Steps** | 1. Visit `/` on mobile. 2. Look at the nav bar. |
| **Expected** | A visible "Run Free Audit" CTA in the nav (or the hero CTA is clearly the primary action). |
| **Actual** | The nav CTA `Run Free Audit` (`Landing.tsx` line 965) lives inside `.pg-nav-links`, which is `display: none` on mobile (`@media(max-width:768px)` line 613). It is only reachable after opening the hamburger. |
| **Root Cause** | The CTA is a child of the collapsed nav-links container rather than a sibling that stays visible on mobile. |
| **Mitigation** | The hero CTA (`Scan Website` button + URL input) is above the fold and full-width on mobile, so conversion is not blocked — this is a nav-level polish issue, not a conversion blocker. |
| **Fix** | Move the CTA out of `.pg-nav-links` so it remains visible beside the hamburger on mobile, or accept the hero CTA as the primary mobile action. |

---

### MOBILE-005 — Large uploads base64-encode fully in memory on the client  ⚠️ P3

| Field | Value |
|---|---|
| **Area** | Upload / Mobile Performance |
| **Severity** | **P3** |
| **Device** | Mobile (memory-constrained) |
| **Steps** | 1. Upload a large PDF (up to 50 MB on Score Fix tier). 2. Observe client memory. |
| **Expected** | Streaming upload or chunked transfer to avoid freezing the UI. |
| **Actual** | `fileToBase64()` (`AnalyzePage.tsx` lines 1390–1400) reads the whole file via `file.arrayBuffer()` then builds a base64 string in memory. On a low-memory phone this can freeze the tab. |
| **Root Cause** | Whole-file in-memory base64 encoding; no streaming. |
| **Fix** | Use `FileReader.readAsDataURL` in chunks, or stream via `fetch` with a `ReadableStream` body. Lower priority since the server caps sizes per tier. |

---

## Audit Area Findings

### 1. First Impression / Landing Flow — ✅ PASS
- **Hero clarity:** The H1 ("Measure AI Answers. Understand why AI ignores your site…") is clear and problem-first. A TL;DR block (lines 1020–1028) gives a 10-second understanding.
- **CTA above fold:** Yes — `Scan Website` button + URL input are in `.hero-actions`, full-width on mobile (`@media(max-width:540px)`).
- **Problem before solution:** The H1 states the problem ("why AI ignores your site") before the solution. ✅
- **Trust signals:** Hero chips (ChatGPT/Perplexity/Claude/Gemini), "No Credit-card", "Less than ~60 seconds". ✅
- **Animation blocking:** `slideUp` animations are `both` fill-mode with delays up to 0.32s; they don't block interaction (CSS-only, `pointer-events` not disabled). ✅
- **Mobile nav:** Hamburger present; see MOBILE-002 (scroll lock) and MOBILE-004 (CTA).
- **Screenshots/demo:** The `.hero-visual` audit card is hidden on mobile (`@media(max-width:900px){.hero-visual{display:none}}`) — acceptable trade-off for load speed, but mobile users lose the visual proof. Consider a lightweight static score card.

### 2. Mobile Navigation — ⚠️ PARTIAL
- **Authenticated `TopNav`:** Correctly locks body scroll (lines 516–527), closes on route change, has Escape/outside-click handling. ✅
- **Authenticated `AppShell` sidebar:** Mobile drawer with overlay, closes on route change (handles back/forward), safe-area padding, 44px touch targets. ✅
- **Landing menu:** No scroll lock (MOBILE-002). ⚠️
- **Sticky headers:** `AppShell` immersive top bar is `sticky top-0` with `env(safe-area-inset-top)`. ✅
- **CTA behind sticky header:** The scan result bottom action bar is `fixed bottom-0` and does not overlap the sticky top bar. ✅

### 3. Authentication E2E — ✅ PASS
- **Keyboard/autofill:** Inputs use `autoComplete="email"` / `autoComplete="current-password"` / `autoComplete="new-password"` (AuthPage.tsx). ✅
- **Password manager:** Correct `name`/`autoComplete` attributes. ✅
- **Error messages:** Inline error banner with icon. ✅
- **Loading states:** Submit buttons show spinners (`Loader2`). ✅
- **Session persistence:** Handled by `authStore`; refresh cookie flow documented in repo memory. ✅
- **Layout:** `max-w-md` centered card, full-width inputs — mobile-first. ✅

### 4. Upload / Audit Experience — ⚠️ FAIL (MOBILE-001)
- **File picker:** Present in `AnalyzeCognitionView.tsx` (lines 700–720) with `accept` covering txt/md/html/pdf/docx/images/code. ✅
- **Input type detection:** Server detects upload kind (html/markdown/text/pdf/docx/image) via `resolveUploadKind`. ✅
- **SSE progress language:** **WRONG for uploads** — reuses website copy (MOBILE-001). ❌
- **Large files:** In-memory base64 (MOBILE-005). ⚠️
- **SSE reconnect:** `PROGRESS_SSE_RETRY_LIMIT = 6` with exponential backoff (AnalyzePage.tsx lines 99–100, 860–880). ✅
- **Progress matches backend:** The client maps backend `step` keys to labels; the mismatch is that the backend emits website keys for uploads. ✅ (mechanism) / ❌ (copy).

### 5. Dashboard Mobile Usability — ⚠️ PARTIAL
- **Cards:** Responsive grids (`sm:grid-cols-2 lg:grid-cols-3`, `md:grid-cols-2 xl:grid-cols-4`). ✅
- **Charts:** `CitationEngineTrendChart`, `ScoreDecayChart` — need live verification for mobile width, but no obvious clipping in code.
- **Tables:** "Priority pages" table clipped (MOBILE-003). ❌
- **Empty states:** `EmptyStateScanHistory` present. ✅
- **Information hierarchy:** Cards stack vertically on mobile; the score/trend/citation/authority hierarchy is preserved via stacked sections. ✅

### 6. AI Visibility Results — ✅ PASS
- **What happened:** "Interpretation Failure Profile" explains observed citation rate vs. score (ScanResultScreen.tsx lines 340–365). ✅
- **Why:** Hard blockers + immediate actions with evidence. ✅
- **What next:** "Semantic remediation targets" with numbered actions and projected score improvement. ✅
- **Not raw-metrics-first:** The narrative leads with the gap explanation before metrics. ✅
- **Mobile layout:** `grid-cols-1 md:grid-cols-2` stacks on mobile. ✅
- **Bottom action bar:** Scrollable tab pills + stacked Re-scan/Share buttons on mobile. ✅

### 7. Mobile Performance — ⚠️ PARTIAL
- **Code splitting:** All routes lazy-loaded via `React.lazy` (App.tsx). ✅
- **Images:** `fetchPriority="high"` on hero logo; brand images are `.webp`. ✅
- **Large uploads:** In-memory base64 (MOBILE-005). ⚠️
- **SSE stability:** Retry logic present. ✅
- **Note:** No live Lighthouse/Core Web Vitals run was performed. Recommend running the `ui-test-agent` at mobile viewport + Lighthouse mobile preset.

### 8. Mobile Browser Matrix — ⚠️ NOT VERIFIED LIVE
- iOS Safari / Chrome Android / Samsung Internet not tested live. The code uses `100dvh`, `env(safe-area-inset-*)`, `-webkit-overflow-scrolling: touch` — good Safari/Android support signals. Recommend a device-matrix run.

### 9. Bug Classification System — ✅ ADOPTED
- The MOBILE-001…005 format above follows the requested BUG-ID / Area / Severity / Device / Steps / Expected / Actual / Root Cause / Fix schema.

### 10. Deep Integration Pass — ✅ DONE (see MOBILE-001 map)
- MOBILE-001 traced end-to-end: Button → `POST /api/analyze/upload` → `emitProgress` → SSE → `PROGRESS_LABELS` → overlay. The fix must touch both server (step keys) and client (label map).

---

## Recommended Sequence (from the audit order)

1. **Mobile visitor journey audit** — ✅ done (Landing, nav, hero).
2. **Mobile authenticated user journey** — ✅ done (AppShell, TopNav, Dashboard).
3. **Mobile upload/document audit** — ⚠️ **MOBILE-001 is the priority fix.**
4. **Mobile AI visibility results** — ✅ done (ScanResultScreen).
5. **Mobile pricing/payment** — ✅ done (PricingPage responsive grids, `overflow-x-auto` on tables).
6. **Desktop parity audit** — ⚠️ not fully run; the mobile findings (MOBILE-001) also affect desktop.
7. **Cross-device regression** — ⚠️ recommend `ui-test-agent` at mobile viewports.

---

## Priority Fix Order

| Priority | Bug | Effort | Impact |
|---|---|---|---|
| **P1** | MOBILE-001 Upload SSE progress language | Small (label map + server step keys) | High — directly addresses the document-vs-website mismatch |
| **P2** | MOBILE-002 Landing menu scroll lock | Tiny | Medium — mobile UX polish |
| **P2** | MOBILE-003 Dashboard table clipping | Tiny | Medium — core data visibility |
| **P3** | MOBILE-004 Nav CTA behind hamburger | Small | Low — hero CTA covers it |
| **P3** | MOBILE-005 Large upload memory | Medium | Low — tier caps mitigate |

---

## Verification Commands

```bash
# Run the deterministic UI test agent (needs dev server on :3001)
cd testing-agent
python aivis_testing_agent.py --mode deterministic --test-url https://example.com

# Mobile viewport regression (Playwright)
npx playwright test --project=mobile  # if a mobile project is configured
```

---

## Files Referenced

- `client/src/pages/Landing.tsx` — hero, nav, mobile menu
- `client/src/components/TopNav.tsx` — authenticated nav scroll lock
- `client/src/components/AppShell.tsx` / `AppSidebar.tsx` — mobile drawer
- `client/src/views/AnalyzePage.tsx` — upload handler, SSE progress, `PROGRESS_LABELS`
- `client/src/views/AnalyzeCognitionView.tsx` — upload file picker
- `client/src/components/LiveAuditProgress.tsx` — progress overlay
- `client/src/components/ScanResultScreen.tsx` — results narrative, bottom action bar
- `client/src/components/PromptIntelligenceTable.tsx` — mobile stacked table (reference pattern)
- `client/src/views/Dashboard.tsx` — priority pages table
- `client/src/views/AuthPage.tsx` — auth form
- `client/src/views/PricingPage.tsx` — pricing grids
- `server/src/server.ts` — upload handler, `emitProgress` step keys
- `server/src/routes/auditQueueRoutes.ts` — SSE progress endpoint