# Production Readiness: 100/100 Verification Checklist

**Last Updated**: 2026-06-12  
**Target**: Bring all 8 categories from current scores (95, 90, 90, 92, 80, 92, 88, 85) → 100/100

---

## Category 1: Core Audit Pipeline (95→100)

**Current State**: LangGraph state machine with 6 deterministic stages (init, crawl, extract, evidence, score, graphrag, persist)

**Gaps to 100**:

- [ ] **Error Recovery in All Stages**
  - Status: Each stage wraps in try/catch and returns error info
  - Verification: Run audit on unavailable URL → verify each stage gracefully degrades
  - Code: `server/src/services/auditLangGraph.ts` (stage nodes, scoreNode, persistTraceNode)

- [ ] **Timeout Handling per Stage**
  - Status: No per-stage timeouts currently defined
  - Fix: Add `Promise.race([stagePromise, timeout(30000)])` to each stage
  - Code: Wrap each node invocation in auditLangGraph.ts with timeout wrapper

- [ ] **Partial Failure Recovery**
  - Status: If a stage fails, are previous results persisted?
  - Verification: Kill DB connection mid-persist → verify earlier stages' results saved
  - Code: Ensure each stage writes its own results to audits.result JSONB

- [ ] **Audit Cancellation Flow**
  - Status: Can a running audit be cancelled?
  - Verification: Start audit, call /api/audits/{id}/cancel within 30s → verify stops
  - Code: Add cancellation handler that sets audit status='cancelled' and stops worker

- [ ] **Rollback Mechanism for Schema Mutations**
  - Status: No rollback if entity linking fails
  - Fix: Add transaction savepoints before entity graph writes
  - Code: `server/src/services/citeLedgerService.ts`

**Action Items**:

1. Add explicit per-stage timeout (30s each) with circuit breaker fallback
2. Test cancellation via new DELETE /api/audits/{id}/cancel endpoint
3. Add transaction rollback for entity graph failures

---

## Category 2: Multi-Tenant Isolation (90→100)

**Current State**: workspace_id column exists in audits, competitors, citation_tests, etc. App-level filtering via WHERE user_id AND workspace_id

**Fixes Applied**:

- ✅ Fixed competitor URL audit matching (added user_id filtering)
- ✅ Fixed LATERAL subquery in getCompetitorComparison (added user_id filtering)

**Remaining Gaps to 100**:

- [ ] **RLS Policy Enforcement Verification**
  - Status: RLS policies defined but need verification they're actually enforced
  - Verification: Test 5 critical queries:
    1. SELECT audits WHERE workspace_id differs from current context
    2. SELECT competitors without workspace filtering (should fail)
    3. SELECT citation_tests across workspaces (should fail)
    4. SELECT api_keys from other user (should fail)
    5. SELECT webhooks from other workspace (should fail)
  - Code: Check that `SET app.current_workspace_id` is called before queries

- [ ] **Cache Key Isolation**
  - Status: Cache keys are `analysis:{urlHash}` (no user/workspace context)
  - Risk: Low (same analysis result for same URL is OK), but non-ideal
  - Fix: Change cache key to `analysis:{workspaceId}:{urlHash}` in cacheService.ts
  - Code: `server/src/services/cacheService.ts:buildCacheIdentity()`

- [ ] **Redis Key Isolation for Lockout**
  - Status: Credential lockout uses IP-based keys `lockout:cred:{ip}`
  - Risk: Low (IP tracking is correct), check if workspace matters
  - Verification: Same user in 2 workspaces → verify lockout is IP-scoped, not workspace-scoped
  - Code: `server/src/middleware/authRequired.ts` (credential failure tracking)

- [ ] **Vector Store Isolation (if used)**
  - Status: Need to check if QDRANT or similar is used
  - Verification: Search QDRANT setup, ensure collections are workspace-scoped
  - Code: Search for `qdrant\|vector\|embed` in server/src/services

- [ ] **File Storage Isolation**
  - Status: Audit artifacts, screenshots, exports stored where?
  - Verification: Audit files in S3/Cloudflare? Check if bucket keys include workspace_id
  - Code: Search `s3\|upload\|storage` in server/src/services

- [ ] **Comprehensive Audit Query Audit**
  - Status: Need to verify all pool.query() calls have proper workspace filtering
  - High-risk files:
    - `server/src/controllers/aiController.ts` (audit analysis)
    - `server/src/controllers/competitors.controllers.ts` (competitor tracking)
    - `server/src/controllers/citations.controllers.ts` (citation tests)
  - Verification: grep for `FROM audits\|FROM competitors\|FROM citation_tests` and verify all have workspace_id or user_id+workspace filter

**Action Items**:

1. Test RLS policies with sqlsplain: `SELECT * FROM audits; SET app.current_workspace_id = 'wrong-id'; SELECT * FROM audits;` (should return different results)
2. Update cacheService.ts to include workspace_id in cache keys
3. Verify all workspace-scoped tables in PostgreSQL schema have workspace_id column and index
4. Add pre-deployment check: grep audit to find queries without workspace_id

---

## Category 3: API Security (90→100)

**Current State**: CSRF protection enabled globally, rate limiting per endpoint, input validation on auth routes

**Fixes Applied**:

- ✅ Added input validation to audit PUT endpoint

**Remaining Gaps to 100**:

- [ ] **CORS Configuration Audit**
  - Status: Check if CORS is restrictive
  - Verification: Check server.ts for `app.use(cors(...))` and verify allowed origins
  - Code: `server/src/server.ts` (search for cors config)

- [ ] **Input Validation Coverage**
  - Status: Audit endpoints have validation, but need comprehensive check
  - Check: All POST/PUT/DELETE endpoints should use express-validator or Zod
  - High-risk endpoints (verify have validation):
    - [ ] POST /api/audits (create) ✅
    - [ ] PUT /api/audits/:id (update) ✅
    - [ ] POST /api/payment/checkout
    - [ ] POST /api/score-fix/run
    - [ ] POST /api/agent/deploy
    - [ ] POST /api/webhooks (setup)
  - Action: Add body/param validation to any missing endpoints

- [ ] **SQL Injection Prevention**
  - Status: All queries use parameterized statements (pool.query with $1, $2, etc.)
  - Verification: grep for any string concatenation in queries
  - Code: Verify no `query(\`...${ }\`...)` patterns

- [ ] **XSS Prevention in Returned Data**
  - Status: Check if audit results are HTML-escaped before returning
  - Risk: Audit results might contain HTML if scraped from website
  - Verification: Return audit with HTML in result → check if escaped in API response
  - Code: Check if citeContentService or similar sanitizes HTML

- [ ] **Error Message Sanitization**
  - Status: Review error messages for information leakage
  - Check: Are SQL errors, stack traces, file paths exposed?
  - Verification: Trigger 500 error → verify error message doesn't expose internals
  - Code: Add error sanitizer middleware that strips stack traces in production

- [ ] **Dependency Vulnerability Scan**
  - Status: Run npm audit and snyk
  - Action: `npm audit` → fix critical/high severity issues
  - Code: Check for any CVE warnings in package.json

- [ ] **Rate Limiting Extensiveness**
  - Status: Rate limiting on auth, payment, MCP endpoints
  - Check: Are ALL public endpoints rate-limited?
  - Verification: Verify tieredRateLimit or ipRateLimit applied to:
    - [ ] All audit endpoints
    - [ ] All citation endpoints
    - [ ] All competitor endpoints
    - [ ] All public APIs
  - Code: `server/src/server.ts` (search for rate limiter middleware applications)

**Action Items**:

1. Run `npm audit` and address any CVE findings
2. Add error sanitizer middleware to strip stack traces in production
3. Verify all public POST/PUT/DELETE endpoints have input validation
4. Review CORS config and ensure it's restrictive (not `*`)

---

## Category 4: User Outcomes (92→100)

**Current State**: All features implemented, but end-to-end flows need manual verification

**Gaps to 100** (Require Manual Testing):

- [ ] **End-to-End: Create Audit → View Results**
  - Steps:
    1. Login to app
    2. Enter URL and click "Analyze"
    3. Wait for audit to complete
    4. Verify result page shows score, dimensions, evidence
    5. Verify audit appears in audit list
  - Verification Points:
    - Score between 0-100 ✓
    - All 10 dimensions (avs-v3) have scores ✓
    - Evidence list populated ✓
    - Timestamp correct ✓

- [ ] **End-to-End: Access Evidence Graph**
  - Steps:
    1. From audit result, click "Evidence Graph"
    2. Verify graph loads with nodes/edges
    3. Click nodes to see evidence details
    4. Verify selectors, rules, screenshots load
  - Verification Points:
    - Graph renders without errors ✓
    - Node count matches DB ✓
    - Links are clickable ✓

- [ ] **End-to-End: Run Citation Test**
  - Steps:
    1. From audit result, click "Test Citations"
    2. Select citation test type (DDG or LLM)
    3. Wait for test to complete
    4. Verify results show pass/fail per citation
  - Verification Points:
    - Both DDG and LLM modes work ✓
    - Results display correctly ✓
    - Score changes based on results ✓

- [ ] **End-to-End: Generate Score Fix**
  - Steps:
    1. From audit result, click "Fix Score"
    2. Authorize GitHub App (if not already)
    3. Click "Generate PR"
    4. Verify PR created on GitHub
    5. Verify PR contains evidence receipt and selectors
  - Verification Points:
    - PR created with correct title ✓
    - Evidence IDs in PR body ✓
    - DOM patches are valid HTML ✓
    - PR can be merged without conflicts ✓

- [ ] **End-to-End: Export User Data (GDPR)**
  - Steps:
    1. Go to account settings → "Download My Data"
    2. Click "Request Export"
    3. Verify email received
    4. Download ZIP file
    5. Verify ZIP contains audits, competitors, tests, api_keys, etc.
  - Verification Points:
    - Only user's data in export ✓
    - Only current workspace data ✓
    - All expected tables present ✓
    - JSON valid and complete ✓

- [ ] **End-to-End: Workspace Switching**
  - Steps (if user has 2+ workspaces):
    1. Login
    2. Click workspace switcher
    3. Switch to other workspace
    4. Verify audits shown are from that workspace
    5. Verify competitor list is workspace-scoped
  - Verification Points:
    - Correct audits shown ✓
    - Correct competitors shown ✓
    - User can switch back ✓

- [ ] **End-to-End: Session Timeout & Re-auth**
  - Steps:
    1. Login
    2. Wait 30+ minutes of inactivity
    3. Try to navigate or run audit
    4. Verify redirected to login
    5. Login again
    6. Verify previous page/audit loads
  - Verification Points:
    - Session actually times out ✓
    - Redirect to login works ✓
    - Re-auth successful ✓

- [ ] **Concurrent Audit Runs**
  - Steps:
    1. Start audit on URL1
    2. Immediately start audit on URL2
    3. Verify both complete without errors
    4. Verify both results are correct
  - Verification Points:
    - Both audits succeed ✓
    - Results not mixed up ✓
    - Progress accurate for each ✓

- [ ] **Error Recovery**
  - Steps:
    1. Start audit
    2. Kill server mid-audit (if possible)
    3. Restart server
    4. Verify audit shows "failed" or "retrying"
    5. Verify user can retry
  - Verification Points:
    - Partial results not lost ✓
    - Retry mechanism works ✓
    - No orphaned jobs ✓

---

## Category 5: A2A Agent Execution (80→100)

**Current State**: Agent registration implemented with JWT verification, but needs comprehensive end-to-end testing

**Gaps to 100**:

- [ ] **Agent Registration All 3 Methods**
  - Methods:
    1. Identity Assertion (JWT from agent issuer)
    2. Service Auth (Stripe webhook style)
    3. Anonymous (no auth, public agent)
  - Verification:
    - [ ] POST /api/a2a/agent/identity with identity_assertion type → returns agent_id ✓
    - [ ] POST /api/a2a/agent/identity with service_auth type → returns agent_id ✓
    - [ ] POST /api/a2a/agent/identity with anonymous type → returns agent_id ✓
  - Code: `server/src/routes/a2aOAuthRoutes.ts:221`

- [ ] **Credential Encryption**
  - Status: API keys stored where and how?
  - Verification: Check agent_api_keys table schema for encryption
  - Code: Check if api_key_encrypted column exists and is used

- [ ] **Agent-Triggered Audit Queueing**
  - Steps:
    1. Agent calls POST /api/mcp/audit with JWT
    2. Verify audit queued with agent_id as triggering agent
    3. Verify audit completes
    4. Verify results available to agent via MCP
  - Code: `server/src/routes/mcpServer.ts`

- [ ] **Audit Evidence Delivery**
  - Steps:
    1. Agent requests audit evidence via MCP
    2. Verify evidence includes selectors, rules, confidence
    3. Verify evidence is immutable (no tampering)
  - Code: `server/src/services/citeLedgerService.ts`

- [ ] **Idempotency Key Enforcement**
  - Steps:
    1. Agent sends request with Idempotency-Key header
    2. Send same request twice
    3. Verify second returns same result as first (not duplicated)
  - Code: Search for idempotency handling in mcpServer.ts

- [ ] **Agent Audit Cancellation**
  - Steps:
    1. Agent starts audit
    2. Agent sends cancellation request
    3. Verify audit stops
    4. Verify results are partial (not lost)
  - Code: `server/src/routes/mcpServer.ts`

**Action Items**:

1. Test all 3 agent registration types with curl/Postman
2. Verify credentials are encrypted by checking schema
3. Create test agent and verify audit workflow end-to-end

---

## Category 6: MCP Security (92→100)

**Current State**: MCP server has tier-based rate limiting, per-tool scope gating, workspace isolation

**Gaps to 100**:

- [ ] **OAuth Token Revocation**
  - Status: Can revoked tokens still execute tools?
  - Verification:
    1. Create OAuth token, make request → succeeds
    2. Revoke token via dashboard
    3. Make same request with revoked token → fails
  - Code: `server/src/routes/mcpServer.ts` (check for revocation check)

- [ ] **Token Rotation Mechanism**
  - Status: Do tokens auto-rotate on expiry?
  - Verification: Create token with 1-hour expiry, wait 1h+, try to use → should refresh or fail gracefully
  - Code: Check token expiry handling

- [ ] **Scope Enforcement per Tool**
  - Current scopes:
    - `run_audit`: requires 'starter' tier
    - `list_audits`: requires 'alignment' tier
    - `run_citation_test`: requires 'signal' tier
    - `run_page_validation`: requires 'scorefix' tier
  - Verification:
    - [ ] Observer tier can call run_audit → fails ✓
    - [ ] Signal tier can call run_citation_test → succeeds ✓
    - [ ] Starter tier can call list_audits → fails ✓
  - Code: `server/src/routes/mcpServer.ts:246-369`

- [ ] **Rate Limiting per Token**
  - Status: Is rate limiting per token or per IP?
  - Verification: Create 2 different tokens, send 100 requests from each simultaneously, verify separate rate limit counts
  - Code: Check mcpRateLimiter logic

- [ ] **Workspace Isolation in Tool Execution**
  - Status: Can agent from workspace A access audits from workspace B?
  - Verification:
    1. Create audit in workspace A
    2. Create agent in workspace B
    3. Agent calls list_audits → should return empty or only workspace B audits
  - Code: `server/src/routes/mcpServer.ts` (check mcpWorkspaceId filtering)

- [ ] **Execution Context Immutability**
  - Status: Can agent modify execution context mid-request?
  - Verification: Agent sends request, tries to change workspace_id in headers → should fail or be ignored
  - Code: Check if execution context is protected from mutation

- [ ] **Audit Trail for Tool Execution**
  - Status: Are all tool calls logged for compliance?
  - Verification: Call tool → check audit logs for entry
  - Code: Check tracing in mcpServer.ts (traceId, sessionId, toolCallId)

**Action Items**:

1. Test OAuth token revocation workflow
2. Verify scope enforcement for each tier
3. Test workspace isolation with multi-workspace agent

---

## Category 7: Observability (88→100)

**Current State**: LangSmith integration code-ready, trace_id middleware in place, structured logging, async context propagation

**Gaps to 100**:

- [ ] **LANGCHAIN_API_KEY in Railway**
  - Status: NOT SET (assuming - needs verification)
  - Action: In Railway dashboard:
    1. Go to Deployments → Environment
    2. Add env var: `LANGCHAIN_API_KEY=ls_...` (from your LangSmith account)
    3. Add env var: `LANGCHAIN_PROJECT=aivis` (or your project name)
    4. Deploy
  - Verification: After deploy, run audit and check LangSmith dashboard for runs
  - Code: `server/src/services/auditLangGraph.ts:379-404` (runAuditGraph function)

- [ ] **Trace ID Propagation in All Requests**
  - Status: Middleware sets X-Trace-Id header, requestLogger generates trace_id
  - Verification:
    - [ ] Every API request has X-Trace-Id in response headers
    - [ ] Every log line includes traceId
    - [ ] Trace IDs persist through async operations
  - Code: `server/src/middleware/requestLogger.ts:175-180`

- [ ] **Trace ID Propagation in Background Jobs**
  - Status: Need to verify audit worker has trace_id
  - Verification: Start audit, check worker logs for trace_id in all lines
  - Code: `server/src/workers/worker.ts` (add trace_id to background job context)

- [ ] **Structured Logging Consistency**
  - Status: Check if all logs use JSON format
  - Verification: Tail logs → all lines are valid JSON with level, traceId, message
  - Code: `server/src/middleware/requestLogger.ts:185-191`

- [ ] **Error Alerting**
  - Status: Do errors alert ops?
  - Verification: Trigger 500 error → check if alert sent (depends on monitoring setup)
  - Code: Check if error alerts configured in Railway or monitoring tool

- [ ] **Performance Metrics**
  - Status: Are latencies, throughputs tracked?
  - Verification: Check monitoring dashboard for metrics
  - Code: May need to add APM instrumentation (NewRelic, DataDog, etc.)

- [ ] **Audit Log Completeness**
  - Status: Are all security events logged?
  - Check events:
    - [ ] User login/logout
    - [ ] API key creation/deletion
    - [ ] Workspace member addition/removal
    - [ ] Permission changes
    - [ ] Data access (exports, audits)
  - Code: `server/src/services/auditLog.ts` or similar

**Action Items**:

1. **CRITICAL**: Set LANGCHAIN_API_KEY and LANGCHAIN_PROJECT in Railway
2. Verify trace_ids appear in all logs after deploy
3. Check LangSmith dashboard for pipeline visibility
4. Add trace_id context to background worker jobs

---

## Category 8: Operational Resilience (85→100)

**Current State**: Fallback chains, graceful degradation, Redis fallback

**Gaps to 100**:

- [ ] **Database Connection Pool Exhaustion**
  - Status: What happens when all connections are in use?
  - Current config: Check server/src/services/postgresql.ts for pool size
  - Verification: Open N connections and hold, try to start audit → verify graceful error
  - Code: Add pool.on('error') handler if missing

- [ ] **Redis Unavailability Fallback**
  - Status: Credential lockout falls back to in-memory Map ✓
  - Verification:
    1. Stop Redis server
    2. Try failed login 11 times
    3. Verify locked out (uses in-memory fallback)
  - Code: `server/src/middleware/authRequired.ts` (credentialBruteForceGuard)

- [ ] **LLM Provider Failure Handling**
  - Status: Fallback chain: Haiku → Mistral (OpenRouter) → GPT-4o-mini ✓
  - Verification:
    1. Set invalid API key for Haiku
    2. Stop OpenRouter
    3. Run audit
    4. Verify completes with GPT-4o-mini
  - Code: `server/src/services/auditLangGraph.ts:274-316` (generateAIInsight)

- [ ] **Network Timeout Recovery**
  - Status: Do timeouts retry or cascade?
  - Verification: Simulate slow network (e.g., tc command), verify audit doesn't timeout
  - Code: Check for retry logic in critical paths (crawl, extract, etc.)

- [ ] **Partial Failure Handling**
  - Status: If graph generation fails, does audit still complete?
  - Verification: Kill graph DB connection mid-persist → audit should complete with graph=null
  - Code: `server/src/services/auditLangGraph.ts:193-221` (graphRagTraceNode)

- [ ] **Queue Poison Pill Handling**
  - Status: Corrupt job in queue doesn't block queue?
  - Verification: Insert invalid job into queue, verify queue processes next job
  - Code: Check worker job deserialization for error handling

- [ ] **Graceful Shutdown**
  - Status: Long-running operations don't get killed mid-operation?
  - Verification: SIGTERM during audit → verify audit completes or rolls back cleanly
  - Code: Check server.ts for SIGTERM handler

- [ ] **Concurrent Job Limits**
  - Status: Queue doesn't overload under peak load?
  - Verification: Queue 100 audits, verify queue processes at reasonable rate
  - Code: Check worker concurrency config (likely in workerPool or similar)

**Action Items**:

1. Add connection pool exhaustion error handler
2. Test Redis failure scenarios with fallback
3. Add graceful shutdown handler (SIGTERM)
4. Set max concurrent jobs limit in queue

---

## Summary: Path to 100/100

**Quick Wins (Can fix immediately)** - Estimated 3-4 hours:

1. ✅ Fix competitor isolation bugs (DONE)
2. ✅ Add audit route validation (DONE)
3. Set LANGCHAIN_API_KEY in Railway
4. Add per-stage timeouts to LangGraph
5. Add cache key workspace isolation
6. Add error message sanitizer middleware

**Medium Effort (1-2 days)**:

1. Comprehensive RLS policy verification tests
2. Agent registration end-to-end testing
3. MCP OAuth token revocation testing
4. Database pool exhaustion error handling
5. Graceful shutdown handler

**Manual Testing (Requires UI access)** - Estimated 2-3 hours:

1. All 9 user outcome flows (Category 4)
2. Workspace isolation verification
3. Session timeout testing
4. Error recovery scenarios

**Optional but Valuable**:

1. Add APM instrumentation for performance metrics
2. Enhanced audit logging for compliance
3. Automated dependency vulnerability scanning (npm audit)

---

## How to Track Progress

Track completion by updating this document:

- [ ] = Not started
- [x] = Completed
- [~] = In progress / Partial

Update commit messages with `Ref: Production Readiness Checklist - Category X` to link fixes to categories.

---

## Verification Commands

```bash
# Check for missing user_id/workspace_id in critical queries
grep -rn "FROM audits\|FROM competitors\|FROM citation_tests" server/src --include="*.ts" | grep -v "user_id\|workspace_id"

# Check rate limiting coverage
grep -rn "tieredRateLimit\|ipRateLimit" server/src/server.ts | wc -l

# Check input validation coverage
grep -rn "body(\|param(\|query(" server/src/routes --include="*.ts" | wc -l

# Verify trace ID in logs
grep -rn "traceId" server/src/middleware/requestLogger.ts

# Check for error exposure
grep -rn "Error:\|error:\|SQL\|query" server/src --include="*.ts" | grep "res.json\|res.status"
```

---

## References

- LangSmith Setup: https://docs.smith.langchain.com/
- PostgreSQL RLS: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- Express Validator: https://express-validator.github.io/
- OWASP Top 10: https://owasp.org/www-project-top-ten/
