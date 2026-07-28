---

# AiVIS Cite Ledger — Production Readiness 100/100 Verification Audit Prompt

You are a senior platform architect, security engineer, SaaS reliability engineer, and AI infrastructure auditor.

Perform a **deep production readiness verification audit** of the AiVIS Cite Ledger platform.

The goal is not to provide generic recommendations. The goal is to determine whether the platform is genuinely production-ready for paying customers, enterprise usage, external AI agents, MCP integrations, and multi-tenant SaaS operation.

Audit the system as if it will be handling:
* Customer websites and proprietary visibility data
* AI-generated recommendations affecting business decisions
* Citation intelligence scoring
* Evidence-backed SEO/AEO optimization
* Automated agent execution
* GitHub remediation workflows
* Paid subscriptions
* Multi-workspace organizations
* External AI agent integrations

Do not assume features exist because filenames or documentation suggest they exist.

For every finding:

1. Verify implementation evidence from code, schema, configuration, runtime behavior, and tests.
2. Separate:

   * Implemented
   * Partially implemented
   * Missing
   * Needs runtime verification
3. Identify exact files, modules, routes, tables, workers, or configuration locations.
4. Provide validation steps that can be executed.
5. Prioritize customer-impacting failures over cosmetic improvements.

The final objective is to move every category to **100/100 verified production readiness**.

---

# Audit Categories

## Category 1 — Core Audit Pipeline (Target: 100/100)

Audit the complete AiVIS audit execution pipeline.

Verify:

- LangGraph/state-machine execution flow
- Crawl stage reliability
- Extraction stage reliability
- Evidence generation
- BRAG scoring
- CITE LEDGER scoring
- NAS scoring
- GraphRAG processing
- Persistence layer

Check:

### Error Recovery

Verify every pipeline stage:

- Handles exceptions
- Returns structured failures
- Preserves previous successful stages
- Does not corrupt audit state

Test:

- Invalid URL
- Timeout website
- Partial crawl failure
- Database interruption

---

### Stage Timeout Controls

Verify every stage has:

- Maximum execution duration
- Timeout cancellation
- Fallback behavior
- Retry policy

Implement recommendation:

```
Promise.race([
  stageExecution(),
  timeoutController()
])
```

---

### Partial Failure Recovery

Verify:

- Individual stage persistence
- Resume capability
- Failed audits remain inspectable
- User does not lose completed evidence

Check whether:

```
audits.result JSONB
```

contains incremental state.

---

### Audit Cancellation

Verify:

- User cancellation endpoint exists
- Worker cancellation propagates
- Running jobs stop safely
- Partial evidence remains available

Test:

```
POST /api/audits/{id}/cancel
```

---

### Transaction Safety

Audit:

- Entity linking
- Evidence graph creation
- Citation relationships
- Graph writes

Verify rollback/savepoints exist.

---

# Category 2 — Multi-Tenant Isolation (Target: 100/100)

Audit complete workspace isolation.

Verify:

- PostgreSQL RLS policies
- workspace_id enforcement
- user ownership checks
- API authorization boundaries

Test:

- User A cannot access User B audits
- Workspace A cannot access Workspace B competitors
- API keys cannot cross tenants
- Webhooks cannot cross organizations

Audit:

- Every SQL query
- Every controller
- Every service layer query

Search for:

```
FROM audits
FROM competitors
FROM citation_tests
FROM api_keys
FROM webhooks
```

Verify workspace filtering exists.

---

## Cache Isolation

Audit:

```
analysis:{urlHash}
```

or equivalent cache identities.

Verify:

- Workspace context included where required
- Private customer data cannot leak through cache reuse

---

## Vector Database Isolation

If embeddings/vector storage exist:

Audit:

- Qdrant
- Pinecone
- pgvector
- Chroma
- Redis vector indexes

Verify:

- Tenant separation
- Collection naming
- Metadata filtering

---

## Storage Isolation

Audit:

- Screenshots
- HTML snapshots
- Reports
- Exports
- Evidence files

Verify:

```
workspace_id
organization_id
user_id
```

are included in storage paths.

---

# Category 3 — API Security (Target: 100/100)

Audit all public and authenticated APIs.

Verify:

## Authentication

- JWT validation
- Session handling
- Refresh flow
- Logout invalidation
- Expiration handling

---

## Authorization

Verify:

- Role checks
- Subscription tier checks
- Workspace permissions

---

## Input Validation

Every:

- POST
- PUT
- PATCH
- DELETE

endpoint must validate:

- body
- params
- query values

Audit:

- audits
- billing
- agents
- MCP
- webhooks
- ScoreFix

---

## SQL Injection

Verify:

No unsafe patterns:

```ts
query(`SELECT ${value}`);
```

All database calls must use parameters.

---

## XSS Protection

Verify:

Scraped HTML content cannot execute inside:

- Reports
- Dashboards
- API responses

---

## Error Sanitization

Verify production responses do not expose:

- Stack traces
- Database errors
- File paths
- Secrets

---

## Dependency Security

Run:

```
npm audit
```

Review:

- Critical vulnerabilities
- High vulnerabilities
- Supply chain risks

---

# Category 4 — User Outcome Verification (Target: 100/100)

Perform real user journey validation.

Verify:

## Audit Flow

User:

1. Creates account
2. Logs in
3. Adds website
4. Runs audit
5. Receives score
6. Views evidence
7. Reviews recommendations

Confirm:

- Scores render
- Evidence appears
- Timestamps correct
- History saves

---

## Evidence Graph

Verify:

- Graph loads
- Nodes match database
- Evidence relationships work
- Selectors/rules/screenshots load

---

## Citation Testing

Verify:

- Search-based citation testing
- LLM citation testing
- Results persist
- Scores update

---

## ScoreFix Workflow

Verify:

- GitHub authorization
- PR generation
- Evidence receipts
- DOM fixes
- Merge safety

---

## GDPR Export

Verify:

- Export request
- Email delivery
- ZIP creation
- Workspace filtering
- JSON validity

---

## Workspace Switching

Verify:

- Data isolation
- Correct dashboards
- Permissions

---

## Session Expiration

Verify:

- Timeout
- Redirect
- Reauthentication
- Recovery

---

# Category 5 — A2A Agent Execution (Target: 100/100)

Audit external AI agent support.

Verify:

## Agent Registration

Support:

1. Identity assertion
2. Service authentication
3. Anonymous public agents

---

## Agent Security

Verify:

- Credential encryption
- API key storage
- Token validation
- Permission model

---

## Agent Triggered Audits

Test:

Agent →

```
POST /api/mcp/audit
```

Verify:

- Audit ownership
- Queue execution
- Evidence delivery

---

## Agent Idempotency

Verify:

Repeated:

```
Idempotency-Key
```

does not create duplicate work.

---

## Agent Cancellation

Verify:

- Agent can cancel
- Worker stops
- Partial results survive

---

# Category 6 — MCP Security (Target: 100/100)

Audit MCP server security.

Verify:

## OAuth

- Token creation
- Revocation
- Expiration
- Rotation

---

## Tool Permissions

Verify:

Each MCP tool enforces:

- Tier
- Scope
- Workspace
- User permissions

---

## Rate Limits

Verify:

- Per token
- Per user
- Per workspace
- Per IP

---

## Execution Context Protection

Ensure agents cannot modify:

- workspace_id
- user_id
- permissions
- ownership

---

## Tool Audit Logging

Every tool execution must capture:

- trace_id
- session_id
- tool_call_id
- agent_id
- user_id
- timestamp

---

# Category 7 — Observability (Target: 100/100)

Audit operational visibility.

Verify:

## LangSmith / AI Tracing

Confirm:

- API keys configured
- Project configured
- Runs visible

---

## Trace Propagation

Every request and job should carry:

```
trace_id
request_id
run_id
```

Verify through:

- API logs
- Workers
- AI calls

---

## Structured Logging

Verify:

JSON logs contain:

- level
- timestamp
- traceId
- message

---

## Alerting

Verify alerts exist for:

- crashes
- failed jobs
- database failures
- AI failures
- payment failures

---

## Audit Compliance Logs

Verify logging of:

- Login
- Logout
- API keys
- Permissions
- Data exports
- Agent execution

---

# Category 8 — Operational Resilience (Target: 100/100)

Audit failure handling.

Verify:

## Database

Test:

- Connection exhaustion
- Pool recovery
- Query failures

---

## Redis

Test:

- Redis unavailable
- Lockout fallback
- Queue behavior

---

## AI Provider Failover

Verify:

Fallback chain:

- Primary model
- Secondary model
- Emergency model

---

## Network Failures

Test:

- Crawl timeout
- API timeout
- Provider timeout

---

## Queue Reliability

Verify:

- Retries
- Backoff
- Dead-letter queue
- Poison job handling
- Concurrency limits

---

## Graceful Shutdown

Verify:

SIGTERM handling:

- Workers drain
- Audits complete
- No corrupted state

---

# Required Final Audit Output Format

Return:

## Production Readiness Score

```
Overall: X/100
```

Score each category:

```
1. Core Pipeline:
2. Multi-Tenant Isolation:
3. API Security:
4. User Outcomes:
5. A2A Agents:
6. MCP Security:
7. Observability:
8. Operational Resilience:
```

---

## Critical Blockers

Only list issues preventing production launch.

Format:

```
Severity:
Issue:
Evidence:
File:
Risk:
Fix:
Validation:
```

---

## Path To 100/100

Provide:

### Immediate Fixes (hours)

### Engineering Fixes (days)

### Manual Verification Required

### Automated Tests To Add

---

## Verification Commands

Include exact:

- grep commands
- SQL checks
- curl tests
- npm commands
- deployment checks

The audit must be evidence-driven. Do not reward documentation or intended architecture. Only verified production behavior counts.
Address and Fix all terminal problems, DB migration drift correction from legacy to new, premium grade production handling with all potential user-functionality UI or client errors and rate-limits and real brute-force security that only top major brands can match or come close. do not silence errors that break runtime nor build, fix the source of issues! Evaluate and ensure wider multi-language translation support or accessibility for top or high traffic content pages and landing or dashboard home page.
