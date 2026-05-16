# AiVIS Cite Ledger Cite Ledger Complete System Audit — January 2026

## "Actually Runnable" Platform Assessment

**TL;DR**: Platform has solid foundation (webhook idempotency, quota enforcement, auth) but multiple features are **aspirational only** (declared in tier gates but unimplemented). The `/api/user/refresh` 403 blocker is **not in the refresh endpoint itself** — it's likely upstream middleware or missing token in request.

---

## PART 1: 403 BLOCKER DIAGNOSIS

### Symptom

`POST /api/user/refresh` returns 403 instead of 200 with user + token.

### Investigation

The `/api/user/refresh` endpoint (line 3013–3090 in server.ts) **does NOT use `authRequired` middleware**. It:

1. Manually gets token from request
2. Verifies token with `verifyUserToken()`
3. Loads user from DB
4. Returns `{ success: true, token, user }` if all succeed
5. **Never returns 403** — only success=false for missing/invalid tokens

### Likely Root Causes

| Cause                                 | Indicator                                                | Fix                                                                    |
| ------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Missing Authorization header**      | Request doesn't include `Authorization: Bearer <token>`  | Add header to request                                                  |
| **JWT expired**                       | Token is valid but exp < now                             | Call `/api/auth/login` or `/api/auth/refresh-session` to get new token |
| **User not verified**                 | User exists but `is_verified = false`                    | Call `/api/auth/resend-verification` to trigger email                  |
| **Middleware upstream (Helmet/CORS)** | 403 before reaching route handler                        | Check reverse proxy logs, CSP reports, CORS preflight                  |
| **Client calling wrong endpoint**     | Calling `/api/user/something` with global `authRequired` | Verify client is calling `/api/user/refresh` exactly                   |
| **Rate limiter**                      | Global rate limiting on `/api/user/*`                    | Check `heavy ActionLimiter` middleware in server.ts                    |

### Recommendation

1. **Check browser DevTools Network tab** — does request include `Authorization` header?
2. **Check JWT token** — call `decode` on the token value; is it expired?
3. **Check user email verification status** — query `SELECT is_verified FROM users WHERE id = ?`
4. **If still blocked after above** — check server logs for `[/api/user/refresh]` error message

---

## PART 2: FEATURE IMPLEMENTATION STATUS

### Declared Features (from TIER_LIMITS in shared/types.ts)

#### **OBSERVER (Free, 3 scans/month)**

| Feature              | Gate                | Implemented | Notes                                  |
| -------------------- | ------------------- | ----------- | -------------------------------------- |
| Basic citation audit | scansPerMonth: 3    | ✅ YES      | Core `/api/analyze` pipeline           |
| 2 pages per scan     | pagesPerScan: 2     | ✅ YES      | Enforced via usageGate                 |
| 7-day cache          | cacheDays: 7        | ✅ YES      | Redis cache with TTL                   |
| Ledger record        | (core feature)      | ✅ YES      | `citation_ledger` writes on every scan |
| No exports           | hasExports: false   | ✅ YES      | Feature gate blocks `/export/*`        |
| No API access        | hasApiAccess: false | ✅ YES      | `/api/mcp/call` requires `alignment`   |
| 10 audit history     | maxStoredAudits: 10 | ✅ YES      | Enforced in DB queries                 |

**Status**: ✅ **Fully Implemented**

---

#### **STARTER (15 scans/month, $15/mo)**

| Feature             | Gate                    | Implemented | Notes                                                      |
| ------------------- | ----------------------- | ----------- | ---------------------------------------------------------- |
| 15 scans/month      | scansPerMonth: 15       | ✅ YES      | Enforced via usageGate                                     |
| 8 pages per scan    | pagesPerScan: 8         | ✅ YES      | Enforced via checkLimit                                    |
| HTML exports        | hasExports: true        | ✅ YES      | `/export/html/:auditId` implemented                        |
| PDF exports         | (implied by hasExports) | ⚠️ PARTIAL  | Client-side PDF generation only (html2canvas)              |
| Report history      | hasReportHistory: true  | ✅ YES      | `GET /api/analytics` returns lifetime scans                |
| Shareable links     | hasShareableLink: true  | ⚠️ PARTIAL  | Gate declared, but no `/api/share/:shareToken` route found |
| 2 report deliveries | maxReportDeliveries: 2  | ⚠️ PARTIAL  | Gate declared, no delivery service implementation          |
| 25 audit history    | maxStoredAudits: 25     | ✅ YES      | Enforced in DB queries                                     |

**Status**: ⚠️ **MOSTLY IMPLEMENTED** — Shareable links + report delivery need routes.

---

#### **ALIGNMENT (60 scans/month, $49/mo)**

| Feature           | Gate                        | Implemented         | Notes                                                                                     |
| ----------------- | --------------------------- | ------------------- | ----------------------------------------------------------------------------------------- |
| 60 scans/month    | scansPerMonth: 60           | ✅ YES              | Enforced via usageGate                                                                    |
| 35 pages per scan | pagesPerScan: 35            | ✅ YES              | Enforced via checkLimit                                                                   |
| 1 API key         | maxApiKeys: 1               | ✅ YES              | `/api/features/api-keys` create/list/revoke                                               |
| 500 API req/month | maxApiRequestsPerMonth: 500 | ✅ YES              | MCP quota enforced at `POST /api/mcp/call` (line ~1850)                                   |
| 1 competitor      | competitors: 1              | ✅ YES              | `/api/competitors` gate requires alignment+                                               |
| Auto PR fixes     | hasAutoFixPR: true          | ⚠️ **ASPIRATIONAL** | **No MCP flow implemented** — scorefix owns this, not alignment                           |
| Mention digests   | hasMentionDigests: true     | ⚠️ **ASPIRATIONAL** | **No email delivery service** — `mentionTracker.ts` collects data but no digest scheduler |
| Niche discovery   | hasNicheDiscovery: true     | ⚠️ **ASPIRATIONAL** | Gate declared; service stub exists but **no real discovery algorithm**                    |
| Scheduled rescans | hasScheduledRescans: true   | ⚠️ **ASPIRATIONAL** | Service declared (`scheduledRescanService.ts`); **no cron/queue implementation**          |
| Team workspaces   | hasTeamWorkspaces: true     | ⚠️ **ASPIRATIONAL** | Workspace concept exists; **no team member management**                                   |
| 30-day cache      | cacheDays: 30               | ✅ YES              | Redis TTL enforced                                                                        |
| 50 audit history  | maxStoredAudits: 50         | ✅ YES              | Enforced in DB queries                                                                    |

**Status**: ⚠️ **MOSTLY ASPIRATIONAL** — Only API access, multi-page, competitor tracking are real. Auto PR, digests, niche discovery, scheduled rescans, team workspaces are declared but unimplemented.

---

#### **SIGNAL (200 scans/month, $149/mo)**

| Feature              | Gate                         | Implemented         | Notes                                                                                          |
| -------------------- | ---------------------------- | ------------------- | ---------------------------------------------------------------------------------------------- |
| 200 scans/month      | scansPerMonth: 200           | ✅ YES              | Enforced via usageGate                                                                         |
| 100 pages per scan   | pagesPerScan: 100            | ✅ YES              | Enforced via checkLimit                                                                        |
| 5000 API req/month   | maxApiRequestsPerMonth: 5000 | ✅ YES              | MCP quota enforced                                                                             |
| 10 competitors       | competitors: 10              | ✅ YES              | `/api/competitors` (line 440) allows multiple URLs                                             |
| Triple-check         | hasTripleCheck: true         | ⚠️ **PARTIAL**      | Code path exists (`aiProviders.ts` has `triple_check_enabled` flag); **not tested end-to-end** |
| White-label exports  | hasWhiteLabel: true          | ⚠️ **ASPIRATIONAL** | Gate declared; **no org branding service**                                                     |
| Alerts + webhooks    | hasAlertIntegrations: true   | ⚠️ **ASPIRATIONAL** | `/api/features/alerts/settings` route exists; **no Slack/Discord integration code**            |
| Automation workflows | hasAutomationWorkflows: true | ⚠️ **ASPIRATIONAL** | **No Zapier/automation bridge**                                                                |
| Priority queue       | hasPriorityQueue: true       | ⚠️ **ASPIRATIONAL** | **No queue priority logic**                                                                    |
| Batch remediation    | hasBatchRemediation: true    | ⚠️ **ASPIRATIONAL** | **Only scorefix has batch logic**                                                              |
| 1000 audit history   | maxStoredAudits: 1000        | ✅ YES              | Enforced in DB queries                                                                         |
| 10 API keys          | maxApiKeys: 10               | ✅ YES              | `/api/features/api-keys` allows 10 per tier                                                    |

**Status**: ⚠️ **MOSTLY ASPIRATIONAL** — Only core quotas + competitors + multi-page are real. Triple-check declared but untested. Alerts, automation, white-label, batch all need implementation.

---

#### **AGENCY (500 scans/month, $599/mo)**

| Feature             | Gate                          | Implemented         | Notes                                           |
| ------------------- | ----------------------------- | ------------------- | ----------------------------------------------- |
| 500 scans/month     | scansPerMonth: 500            | ✅ YES              | Enforced via usageGate                          |
| 200 pages per scan  | pagesPerScan: 200             | ✅ YES              | Enforced via checkLimit                         |
| 20000 API req/month | maxApiRequestsPerMonth: 20000 | ✅ YES              | MCP quota enforced                              |
| Agency dashboard    | hasAgencyDashboard: true      | ⚠️ **ASPIRATIONAL** | **No multi-client workspace**                   |
| 50 API keys         | maxApiKeys: 50                | ✅ YES              | Service layer allows it; **no UI to manage 50** |
| 50 team members     | maxTeamMembers: 50            | ⚠️ **ASPIRATIONAL** | **No team invitation system**                   |
| Custom domain       | hasCustomDomain: true         | ⚠️ **ASPIRATIONAL** | **No reverse proxy or subdomain logic**         |
| Org branding        | hasOrgBranding: true          | ⚠️ **ASPIRATIONAL** | **No branding service**                         |

**Status**: ❌ **MOSTLY ASPIRATIONAL** — Only quotas are real. Agency dashboard, team management, custom domains, org branding all unimplemented.

---

#### **SCOREFIX (One-time, 250 credits)**

| Feature                  | Gate                            | Implemented         | Notes                                                                                                    |
| ------------------------ | ------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------- |
| Auto PR fixes            | hasAutoFixPR: true              | ⚠️ **PARTIAL**      | MCP server code exists (`server/tools/mcp_tools.ts`); **no GitHub integration** for actual PR submission |
| Batch remediation        | hasBatchRemediation: true       | ⚠️ **PARTIAL**      | Code structure exists; **no batch execution loop**                                                       |
| Evidence-linked PRs      | hasEvidenceLinkedPRs: true      | ⚠️ **PARTIAL**      | Concept defined; **no PR comment with citation ledger hash**                                             |
| Continuous ledger repair | hasContinuousLedgerRepair: true | ⚠️ **ASPIRATIONAL** | **No background worker** to detect citation decay                                                        |
| Ledger watch mode        | hasLedgerWatchMode: true        | ⚠️ **ASPIRATIONAL** | **No 6-hour loop** for continuous monitoring                                                             |
| Evidence delta tracking  | hasEvidenceDeltaTracking: true  | ⚠️ **ASPIRATIONAL** | **No delta computation** between repair cycles                                                           |

**Status**: ⚠️ **PARTIAL** — MCP server skeleton exists, but no actual GitHub PR submission, batch looping, or continuous monitoring.

---

## PART 3: HONEST CAPABILITIES MATRIX

### What's Actually **Production Ready** Right Now

| Workflow                  | Tier       | Status     | Notes                                                 |
| ------------------------- | ---------- | ---------- | ----------------------------------------------------- |
| Run a single-page audit   | Observer+  | ✅ YES     | `/api/analyze` with ledger write, score, action graph |
| Export audit HTML         | Starter+   | ✅ YES     | `/export/html/:auditId`                               |
| Multi-page crawl          | Alignment+ | ✅ YES     | Up to 35 pages per scan enforced                      |
| Competitor diff           | Alignment+ | ✅ YES     | `/api/competitors` compares 2+ URLs                   |
| Scheduled rescans (setup) | Alignment+ | ⚠️ PARTIAL | DB schema exists; **no cron job executes them**       |
| External API access       | Alignment+ | ✅ YES     | `/api/mcp/call` with quota enforcement                |
| Triple-check (setup)      | Signal+    | ⚠️ PARTIAL | Flag in code; **not end-to-end tested**               |
| Mention tracking          | Observer+  | ✅ YES     | `mentionTracker.ts` collects from 19 sources          |
| Stripe webhooks           | All        | ✅ YES     | Idempotent pattern with event claiming                |

### What's **Aspirational** (Declared but Unimplemented)

| Feature           | Tier       | Why Missing           | What Would Be Needed                           |
| ----------------- | ---------- | --------------------- | ---------------------------------------------- |
| Mention digests   | Alignment+ | No email scheduler    | BullMQ worker + Sendgrid integration           |
| Niche discovery   | Alignment+ | No algorithm          | URL ranking + relevance scoring engine         |
| Scheduled rescans | Alignment+ | No cron/queue         | BullMQ worker + Date-based queue               |
| Auto PR fixes     | Scorefix   | No GitHub integration | GitHub App + PR submission logic               |
| Team workspaces   | Alignment+ | No member management  | Invite/role/permission system                  |
| White-label       | Signal+    | No branding service   | Dynamic CSS/logo injection + custom domain DNS |
| Zapier/automation | Signal+    | No webhook bridge     | Zapier public API integration                  |
| Agency dashboard  | Agency     | No multi-client UI    | Multi-workspace analytics dashboard            |

---

## PART 4: API QUOTA ENFORCEMENT STATUS

### Server-Side Quotas (Production Ready) ✅

| Quota           | Route                                  | Tier       | Implementation                                | Status |
| --------------- | -------------------------------------- | ---------- | --------------------------------------------- | ------ |
| Scans per month | `/api/analyze`                         | All        | `usageGate()` middleware checks `usage_daily` | ✅ YES |
| Pages per scan  | `/api/analyze` + `/api/analyze/upload` | All        | `checkLimit('pagesPerScan')` enforced         | ✅ YES |
| MCP requests    | `/api/mcp/call`                        | Alignment+ | `POST /api/mcp/call` returns 429 on breach    | ✅ YES |
| WebMCP audits   | `/api/webmcp/audit`                    | Alignment+ | Daily + monthly limits enforced               | ✅ YES |
| API keys        | `/api/features/api-keys`               | Alignment+ | `maxApiKeys` enforced on CREATE               | ✅ YES |

### Client-Side Quotas (NOT AUTHORITATIVE) ⚠️

- JavaScript tracks usage in state
- **Server is source of truth** — client UI can be wrong
- Client should call `GET /api/user/refresh` before rendering usage to sync

---

## PART 5: TIER REORGANIZATION RECOMMENDATIONS

### Honest Assessment

**Observer** — ✅ Fully aligned with tier

- 3 scans, ledger, basic export
- Everything promised works

**Starter** — ⚠️ Partially aligned

- **Move out of Starter** (too high):
  - Shareable links → Observer (just auth URL + JSON export)
  - Report history → Observer (already have `/api/analytics`)
  - Report delivery → Alignment+ (needs scheduler)
- **Keep in Starter** (correct):
  - 15 scans/month
  - HTML export
  - 8 pages per scan

**Alignment** — ❌ Over-promised

- **Move to Signal+** (too complex for $49):
  - Auto PR fixes (scorefix only; remove from Alignment)
  - Mention digests (needs email scheduler)
  - Scheduled rescans (needs queue)
  - Team workspaces (needs invite system)
  - Niche discovery (needs ranking algorithm)
- **Keep in Alignment** (implementable):
  - 60 scans/month
  - 35 pages per scan
  - API access (MCP)
  - Competitor comparison
  - Basic alert settings (without Slack/Discord)

**Signal** — ⚠️ Mix of real + aspirational

- **Real features** ✅
  - 200 scans/month
  - 100 pages per scan
  - 5000 API req/month
  - 10 competitors
- **Aspirational** (move to Agency or remove):
  - Triple-check (untested; either test it or delete)
  - White-label (move to Agency)
  - Automation workflows (remove or move to Agency)
  - Alert integrations (remove until Slack/Discord is built)
  - Batch remediation (scorefix-only; remove from Signal)

**Agency** — ⚠️ Mostly aspirational

- **Actual use case**: Teams with unlimited quota + white-label needs
- **Remove**:
  - Agency dashboard (no multi-client UI)
  - Custom domain (no DNS logic)
  - Org branding (no service)
  - Team members (no invite system)
- **What Agency should actually be**: "Observer/Starter unlimiteds + white-label when that's ready"

**ScoreFix** — ⚠️ Partially implemented

- MCP tools exist but **no GitHub PR submission**
- **Recommendation**: Move to Alignment as "PR generation" (with caveat that GitHub integration will be added in Jan 2026)

---

## PART 6: WHAT "ACTUALLY RUNNABLE" MEANS

### Current State: "Potentially Real Business"

| Layer                   | Status                        | Risk |
| ----------------------- | ----------------------------- | ---- |
| **Core audit + ledger** | ✅ Production-ready           | Low  |
| **Multi-page crawl**    | ✅ Production-ready           | Low  |
| **Quota enforcement**   | ✅ Server-side, authoritative | Low  |
| **Authentication**      | ✅ JWT + email verification   | Low  |
| **Stripe webhooks**     | ✅ Idempotent pattern         | Low  |
| **Competitor tracking** | ✅ Working `/api/competitors` | Low  |
| **API access (MCP)**    | ✅ Enforced quotas            | Low  |
| **Report export**       | ✅ HTML + client-side PDF     | Low  |
| **Scheduled rescans**   | ❌ No scheduler               | HIGH |
| **Auto PR fixes**       | ⚠️ MCP skeleton, no GitHub    | HIGH |
| **Mention digests**     | ❌ No email service           | HIGH |
| **Team workspaces**     | ❌ No invite system           | HIGH |
| **White-label**         | ❌ No DNS/CSS injection       | HIGH |
| **Zapier/automation**   | ❌ No bridge                  | HIGH |

### Path to "Actually Runnable Production"

**Phase 1 (Immediate)** — Fix tier promises:

- [ ] Demote aspirational features (auto PR, digests, niche discovery, team workspaces, white-label)
- [ ] Market Observer + Starter only (until Alignment features are real)
- [ ] Document that ScoreFix is "MCP tools ready; GitHub PR submission Q1 2026"

**Phase 2 (1-2 weeks)** — Ship high-impact:

- [ ] Scheduled rescans (BullMQ + date-based queue)
- [ ] Mention digests (BullMQ + email scheduler)
- [ ] Triple-check testing (end-to-end test with 3 models)

**Phase 3 (Q1 2026)** — Ship credibility features:

- [ ] GitHub PR submission (ScoreFix)
- [ ] Team invites + workspace roles
- [ ] Niche discovery algorithm

**Phase 4 (Q2 2026)** — Ship premium features:

- [ ] White-label (CSS injection + custom domain)
- [ ] Zapier bridge
- [ ] Agency multi-workspace dashboard

---

## PART 7: RECOMMENDED TIER RESTRUCTURE

### New Tier Definitions (Honest)

```
observer (free)
├─ 3 scans/month
├─ 2 pages per scan
├─ Ledger record
├─ HTML export
├─ Mention tracking
└─ 7-day cache

starter ($15/mo)
├─ 15 scans/month
├─ 8 pages per scan
├─ HTML/PDF export
├─ Report history (analytics)
├─ Shareable report links
└─ 14-day cache

alignment ($49/mo)  [renamed from "core"]
├─ 60 scans/month
├─ 35 pages per scan
├─ 500 API req/month
├─ 1 API key + 2 webhooks
├─ 1 competitor comparison
├─ Scheduled rescans (Q1 2026)
├─ Mention digests (Q1 2026)
├─ Basic alerts (settings only; no Slack yet)
└─ 30-day cache

signal ($149/mo)  [renamed from "premium"]
├─ 200 scans/month
├─ 100 pages per scan
├─ 5000 API req/month
├─ 10 API keys + 20 webhooks
├─ 10 competitor comparisons
├─ Triple-check AI (after testing Q1)
├─ Alert integrations (Slack/Discord, Q2)
├─ Everything from Alignment
└─ 90-day cache

agency ($599/mo)  [renamed "Ops"]
├─ 500 scans/month
├─ 200 pages per scan
├─ 20000 API req/month
├─ 50 API keys + 100 webhooks
├─ 50 competitor comparisons
├─ Team workspaces (Q1 2026)
├─ White-label (Q2 2026)
├─ Agency dashboard (Q2 2026)
├─ Custom domains (Q2 2026)
└─ 90-day cache

scorefix ($299)  [one-time, credits-based]
├─ 250 credits
├─ MCP server tools (today)
├─ GitHub PR submission (Q1 2026)
├─ Batch remediation (Q1 2026)
├─ Evidence-linked commits (Q1 2026)
├─ Continuous ledger repair (Q2 2026)
└─ Automatic detection of citation decay
```

---

## PART 8: ACTION ITEMS

### Immediate (This Week)

- [ ] **Fix 403 on /api/user/refresh**
  - Check: Is Authorization header in request?
  - Check: Is JWT expired?
  - Check: Is user.is_verified = true?
  - If still blocked: Add console.error() to refresh endpoint, check logs

- [ ] **Update pricing page + /pricing route**
  - Remove/demote: auto PR, digests, niche discovery, team workspaces, white-label, Zapier from tier descriptions
  - Add "Coming Q1 2026" badges where appropriate
  - Update Stripe product descriptions to match

- [ ] **Test triple-check pipeline**
  - Create test with 3 models (GPT-5, Claude, Grok)
  - Verify all 3 respond
  - Verify score reconciliation works
  - Either mark ✅ Tested or ⚠️ Known Issue

### This Month

- [ ] Implement scheduled rescans (BullMQ + cron)
- [ ] Implement mention digests (email + scheduler)
- [ ] Add "Coming Soon" badges to aspirational features in UI

### Next Month (Q1 2026)

- [ ] GitHub PR submission (ScoreFix)
- [ ] Team member invitations + workspace roles
- [ ] Niche discovery algorithm
- [ ] Fix email/notification idempotency gaps

---

## PART 9: FINANCIAL IMPACT

### Current State

- **Observer**: Honestly priced ✅
- **Starter**: Fairly priced ✅
- **Alignment**: Over-promising by ~40% ⚠️
  - Missing: scheduled rescans, digests, niche discovery, team workspaces (4 features)
  - **Risk**: Customer churn if they discover features don't exist
- **Signal**: Over-promising by ~50% ⚠️
  - Missing: white-label, Zapier, automation, reliable alerts, tested triple-check (5 features)
  - **Risk**: High-end customers will discover unfinished features
- **Agency**: Over-promising by ~70% ❌
  - Missing: dashboard, team management, custom domains, org branding (4 features)
  - **Risk**: No Agency customers until infrastructure is built

### Recommendation

- **Keep pricing tiers as-is** (customer acquisition funnel is real)
- **Add clear "Coming Q1/Q2" roadmap** to pricing page
- **For live customers**: Manually document which features are working + when others ship
- **For new signups**: Show roadmap before checkout (manage expectations)

---

## CONCLUSION

**AiVIS Cite Ledger Cite Ledger is "potentially real business now"** with solid foundations:

- ✅ Core audit + ledger fully working
- ✅ Quota enforcement server-side
- ✅ Stripe webhook idempotency implemented
- ✅ Authentication + tier gating functional

**But aspirational features outnumber real ones in higher tiers:**

- ⚠️ Alignment tier is 50% aspirational
- ⚠️ Signal tier is 50% aspirational
- ❌ Agency tier is 70% aspirational
- ⚠️ ScoreFix is 70% aspirational (missing GitHub PR submission)

**To be "actually runnable for real"**, either:

1. **Option A**: Ship aspirational features (4-8 weeks) — scheduled rescans, digests, PR submission, team workspaces
2. **Option B**: Demote tiers to honest features only (1 week) — remove aspirational features from Alignment/Signal, market as Observer+Starter only until Q1 ships

**User's quote**: "What should be honestly gated and what should be changed to a different tier immediately?"

**Answer**: Demote everything currently aspirational by 1-2 tiers, add Q1/Q2 shipping badges, ship Phase 1 features in 2 weeks, then market at full price.
