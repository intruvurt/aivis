# Agent Permissions & Consent — Full Product Spec
**AiVIS.biz WebMCP · Version 1.0 · June 2026**

---

## 0. Grounding

This spec extends the existing infrastructure:

| Existing | Role in this spec |
|---|---|
| `webmcp_usage_daily` | Per-action quota tracking (daily + monthly) |
| `oauth_tokens` (user_id, scopes, expires_at, revoked) | Session token backing; revocation pattern reused here |
| `a2aOAuthRoutes.ts` — RFC 9728, agent registration, JWT-bearer grant, RFC 7009 revoke | Agent identity foundation; grant lifecycle plugs in here |
| `webMcpAuth` middleware — `avis_*` / `avist_*` / JWT | Auth resolution; grant check added as next layer |
| `WEBMCP_AGENT_QUOTAS` / `WEBMCP_HUMAN_QUOTAS` | Quota enforcement stays unchanged; grant scope is additive gate |
| `sendAlert()` | 70% quota alert; also fires on grant revocation and suspicious actions |

**What is new:** a `webmcp_grants` table, a `/api/webmcp/consent` endpoint family, a permissions dashboard page at `/app/agent-permissions`, and a consent intercept modal at the point of first tool use.

---

## 1. Data Model

### 1.1 `webmcp_grants`

```sql
CREATE TABLE webmcp_grants (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Identity axes
  user_id           UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id      UUID        REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id          TEXT        NOT NULL,          -- registered agent identity (sub from A2A JWT)
  agent_name        TEXT        NOT NULL,          -- human label shown in dashboard
  agent_type        TEXT        NOT NULL           -- 'browser' | 'api_key' | 'a2a' | 'automation'
                    CHECK (agent_type IN ('browser','api_key','a2a','automation')),

  -- Scope
  tool_scopes       TEXT[]      NOT NULL DEFAULT '{}',   -- e.g. ['scan_url','get_audit_report']
  action_scopes     TEXT[]      NOT NULL DEFAULT '{}',   -- e.g. ['audit','pr_creation']
  read_only         BOOLEAN     NOT NULL DEFAULT TRUE,
  target_repo       TEXT,                          -- nullable: repo-scoped PR grants
  target_urls       TEXT[]      NOT NULL DEFAULT '{}',  -- URL-scoped grants (empty = all)

  -- Consent type
  consent_type      TEXT        NOT NULL
                    CHECK (consent_type IN (
                      'once','session','persistent','policy_bypass'
                    )),

  -- Lifecycle
  status            TEXT        NOT NULL DEFAULT 'active'
                    CHECK (status IN (
                      'pending_approval','active','expired','revoked','blocked'
                    )),
  expires_at        TIMESTAMPTZ,                   -- NULL only for persistent grants
  revoked_at        TIMESTAMPTZ,
  revoked_by        UUID        REFERENCES users(id),
  revocation_reason TEXT,

  -- Risk
  risk_level        TEXT        NOT NULL DEFAULT 'low'
                    CHECK (risk_level IN ('low','medium','high','critical')),
  requires_extra_confirm BOOLEAN NOT NULL DEFAULT FALSE,

  -- Audit
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at      TIMESTAMPTZ,
  use_count         INT         NOT NULL DEFAULT 0
);

CREATE INDEX idx_webmcp_grants_user_active
  ON webmcp_grants (user_id, status)
  WHERE status = 'active';

CREATE INDEX idx_webmcp_grants_workspace
  ON webmcp_grants (workspace_id, status);

CREATE INDEX idx_webmcp_grants_agent
  ON webmcp_grants (agent_id, user_id);
```

### 1.2 `webmcp_grant_events`

Append-only audit log. Never mutated.

```sql
CREATE TABLE webmcp_grant_events (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id      UUID        REFERENCES webmcp_grants(id) ON DELETE SET NULL,
  user_id       UUID        NOT NULL REFERENCES users(id),
  agent_id      TEXT        NOT NULL,
  workspace_id  UUID,

  event_type    TEXT        NOT NULL,   -- see §4 Event Names
  tool_name     TEXT,                   -- which tool was called (if tool event)
  action        TEXT,                   -- which WebMCP action
  result        TEXT,                   -- 'allowed' | 'denied' | 'revoked' | 'expired'
  deny_reason   TEXT,                   -- code if denied
  request_ip    TEXT,
  user_agent    TEXT,
  payload_hash  TEXT,                   -- SHA-256 of request params (no PII)

  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_grant_events_grant ON webmcp_grant_events (grant_id, created_at DESC);
CREATE INDEX idx_grant_events_user  ON webmcp_grant_events (user_id, created_at DESC);
```

### 1.3 Grant object (API shape)

```typescript
interface AgentGrant {
  id: string;
  agent_id: string;
  agent_name: string;
  agent_type: 'browser' | 'api_key' | 'a2a' | 'automation';
  user_id: string;
  workspace_id: string | null;

  tool_scopes: string[];          // tool names this grant covers
  action_scopes: string[];        // WebMCP action keys
  read_only: boolean;
  target_repo: string | null;
  target_urls: string[];

  consent_type: 'once' | 'session' | 'persistent' | 'policy_bypass';
  status: 'pending_approval' | 'active' | 'expired' | 'revoked' | 'blocked';
  expires_at: string | null;      // ISO 8601
  revoked_at: string | null;
  revocation_reason: string | null;

  risk_level: 'low' | 'medium' | 'high' | 'critical';
  requires_extra_confirm: boolean;

  created_at: string;
  last_used_at: string | null;
  use_count: number;
}
```

### 1.4 Permission state machine

```
                    ┌──────────────────────┐
                    │   pending_approval   │ ← created when tool is first requested
                    └──────────┬───────────┘
              approved         │        denied / timed out
         ┌────────────────────┘         │
         ▼                              ▼
     [ active ] ──── expired ──────► [ expired ]
         │
         ├── revoked by user ────────► [ revoked ]
         │
         └── blocked by policy ──────► [ blocked ]
```

State transitions are recorded as `webmcp_grant_events` with the triggering event type.

---

## 2. Screen-by-Screen UI States

### Screen A — Consent Intercept Modal

**Trigger:** Agent requests a tool that has no active grant for (user, workspace, agent_id, tool).

**URL:** appears as overlay on any `/app/*` route. Does not navigate away.

**States:**

#### A1 · Request card (default)

```
┌─────────────────────────────────────────────────────────────┐
│ 🤖  Agent permission request                         [Close] │
├─────────────────────────────────────────────────────────────┤
│ Agent           Cursor IDE / claude-sonnet-4-6              │
│ Action          Create a GitHub pull request                 │
│ Target          github.com / yourusername / your-repo        │
│ Data involved   Audit findings, schema patch diff           │
│ Risk level      ● Medium — writes to an external system     │
│ Duration        30 minutes                                  │
├─────────────────────────────────────────────────────────────┤
│ The agent will:                                             │
│   ✓ Read your latest audit report for the submitted URL     │
│   ✓ Open one pull request on the selected branch            │
│                                                             │
│ The agent will NOT:                                         │
│   ✗ Merge the PR automatically                              │
│   ✗ Access other repositories                               │
│   ✗ Store your GitHub token beyond this session             │
│                                                             │
│ Logged: intent, action taken, result, timestamp, agent ID   │
├─────────────────────────────────────────────────────────────┤
│ Allow once   Allow for session (30 min)   Always ⚠ riskier  │
│                                                             │
│                              [Cancel]  [Allow once  →]      │
└─────────────────────────────────────────────────────────────┘
```

#### A2 · Extra confirmation step (risk_level = high | critical, or write action)

Appears after user clicks any Allow option for a write or sensitive action.

```
┌─────────────────────────────────────────────────────────────┐
│ ⚠  Confirm write access                                     │
├─────────────────────────────────────────────────────────────┤
│ You are granting an agent permission to write to an         │
│ external system. This cannot be automatically undone.       │
│                                                             │
│ Confirm by typing the repository name:                      │
│ [ yourusername/your-repo ________________ ]                 │
│                                                             │
│                        [Cancel]  [Confirm and allow  →]     │
└─────────────────────────────────────────────────────────────┘
```

#### A3 · Grant created — success state

```
┌─────────────────────────────────────────────────────────────┐
│ ✓  Access granted                                           │
├─────────────────────────────────────────────────────────────┤
│ The agent can now run the requested action.                 │
│ Access expires in 30 minutes.                               │
│                                                             │
│ [View in permissions dashboard →]         [Done]           │
└─────────────────────────────────────────────────────────────┘
```

#### A4 · Scope picker (when user clicks "Always")

```
┌─────────────────────────────────────────────────────────────┐
│ Persistent access — scope it tightly                        │
├─────────────────────────────────────────────────────────────┤
│ ○  Only this repository (yourusername/your-repo)            │
│ ○  All repositories in this workspace                       │
│ ○  All repositories I own  ⚠                                │
│                                                             │
│ Expires:  [ 7 days ▼ ]  (max 30 days for write access)     │
│                                                             │
│                        [Cancel]  [Confirm persistent →]     │
└─────────────────────────────────────────────────────────────┘
```

#### A5 · Blocked by policy

```
┌─────────────────────────────────────────────────────────────┐
│ ✗  Action blocked                                           │
├─────────────────────────────────────────────────────────────┤
│ This action is not permitted on your current plan.          │
│ create-pr requires Alignment tier or higher.                │
│                                                             │
│ [Upgrade →]                                    [Close]      │
└─────────────────────────────────────────────────────────────┘
```

---

### Screen B — Permissions Dashboard `/app/agent-permissions`

**Access:** Sidebar → Security → Agent Permissions  
**Tier gate:** All tiers (read-only for observer/starter; full controls for alignment+)

#### B1 · Active grants list (default)

```
Agent Permissions                              [+ New API key]
────────────────────────────────────────────────────────────

ACTIVE  (3)

┌─────────────────────────────────────────────────────────────────────────────┐
│ 🤖 Cursor IDE                          Scope: scan_url, get_audit_report   │
│    Agent type: browser                 Read-only: Yes                       │
│    Workspace: My workspace             Consent: Session                     │
│    Last used: 4 min ago                Expires: 25 min                      │
│    Risk: ● Low                                           [Revoke]           │
├─────────────────────────────────────────────────────────────────────────────┤
│ 🤖 GitHub Actions CI                  Scope: scan_url, export_report       │
│    Agent type: api_key (avis_••••7f3) Read-only: Yes                       │
│    Workspace: My workspace             Consent: Persistent                  │
│    Last used: 2 hours ago              Expires: 14 days                     │
│    Risk: ● Low                                           [Revoke]           │
├─────────────────────────────────────────────────────────────────────────────┤
│ 🤖 claude-sonnet-4-6 (Cursor)         Scope: create-pr                     │
│    Agent type: a2a                     Read-only: No  ⚠ write access        │
│    Workspace: My workspace             Consent: Once (used 1×)              │
│    Last used: just now                 Expires: consumed                    │
│    Risk: ● Medium                                        [Revoke]          │
└─────────────────────────────────────────────────────────────────────────────┘

EXPIRED  (2)  ▸                    REVOKED  (1)  ▸
```

#### B2 · Grant detail drawer

Opens inline from list. No navigation.

```
┌────────────────────────────────────────────────────────────┐
│ GitHub Actions CI                              [Revoke]    │
│ api_key · avis_••••7f3 · alignment tier                    │
├────────────────────────────────────────────────────────────┤
│ Scope                                                       │
│   scan_url, get_audit_report, export_report                │
│                                                             │
│ Access level      Read-only                                │
│ Target URLs       (all workspace URLs)                     │
│ Consent           Persistent                               │
│ Created           Jun 27, 2026 09:14                       │
│ Expires           Jul 11, 2026 09:14  (14 days)            │
│ Last used         Jun 27, 2026 11:22                       │
│ Use count         47 tool calls                            │
├────────────────────────────────────────────────────────────┤
│ Recent activity                                             │
│   11:22  scan_url        allowed  → audit_id abc123        │
│   11:21  scan_url        allowed  → audit_id def456        │
│   10:08  export_report   allowed  → json                   │
│   [Load more]                                              │
├────────────────────────────────────────────────────────────┤
│ Risk warnings    None                                      │
└────────────────────────────────────────────────────────────┘
```

#### B3 · Revoke confirmation

```
┌────────────────────────────────────────────────────────────┐
│ Revoke GitHub Actions CI?                                  │
├────────────────────────────────────────────────────────────┤
│ This will immediately:                                     │
│   • Invalidate the active grant                            │
│   • Stop any queued actions from this agent                │
│   • Disconnect the agent from this workspace               │
│                                                             │
│ The agent will receive a 403 on its next request.          │
│                                                             │
│ Optional reason: [________________________]                │
│                                                             │
│                     [Cancel]  [Revoke access  →]           │
└────────────────────────────────────────────────────────────┘
```

#### B4 · Revoke success state

```
┌────────────────────────────────────────────────────────────┐
│ ✓  Access revoked                                          │
│                                                             │
│ GitHub Actions CI no longer has access to this workspace.  │
│ Grant status: revoked · Jun 27, 2026 11:45                 │
│ Downstream systems: disconnected                           │
│                                                             │
│                                          [View history →]  │
└────────────────────────────────────────────────────────────┘
```

#### B5 · Empty state (no grants)

```
No agent permissions yet

Agents can request access when they need to use a tool.
You will see a permission prompt at that moment and can
approve, scope, or deny the request.

[Learn about agent permissions →]   [View your API keys →]
```

---

### Screen C — Tool-Layer Blocked State (in-app)

When a tool call is blocked mid-session (grant expired or revoked during use):

```
┌─────────────────────────────────────────────────────────────┐
│ ⚠  Agent access expired                                    │
├─────────────────────────────────────────────────────────────┤
│ The permission for scan_url expired during this session.   │
│                                                             │
│ [Grant access again →]               [View permissions →]  │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. API Endpoints

All routes under `/api/webmcp/consent`. Require `authRequired` middleware. Grant-mutating routes require the authenticated user to match the grant's `user_id`.

### 3.1 Request consent (agent → server)

```
POST /api/webmcp/consent/request
```

Called by the agent before a tool that needs new consent. Server creates a `pending_approval` grant and returns a consent token the UI polls.

**Request:**
```json
{
  "agent_id": "claude-sonnet-4-6/cursor-ide",
  "agent_name": "Cursor IDE",
  "agent_type": "browser",
  "tool_scopes": ["create_pr"],
  "action_scopes": ["pr_creation"],
  "read_only": false,
  "target_repo": "yourusername/your-repo",
  "target_urls": [],
  "requested_consent_type": "session",
  "requested_duration_minutes": 30
}
```

**Response 202:**
```json
{
  "consent_request_id": "uuid",
  "status": "pending_approval",
  "poll_endpoint": "/api/webmcp/consent/request/uuid/status",
  "expires_in_seconds": 120,
  "risk_level": "medium",
  "requires_extra_confirm": true,
  "ui_hint": {
    "action_label": "Create a GitHub pull request",
    "target_label": "github.com/yourusername/your-repo",
    "data_label": "Audit findings, schema patch diff",
    "will_do": ["Open one PR on the selected branch", "Read your latest audit report"],
    "will_not_do": ["Merge the PR automatically", "Access other repositories"]
  }
}
```

---

### 3.2 Poll consent request status

```
GET /api/webmcp/consent/request/:consent_request_id/status
```

Agent polls this (max every 2s) until status changes from `pending_approval`.

**Response:**
```json
{
  "status": "pending_approval" | "approved" | "denied" | "expired",
  "grant_id": "uuid",           // populated when approved
  "short_lived_token": "avist_..." // populated when approved; 30min TTL
}
```

---

### 3.3 Approve grant (user action from UI)

```
POST /api/webmcp/consent/request/:consent_request_id/approve
```

**Request:**
```json
{
  "consent_type": "session",
  "duration_minutes": 30,
  "scope_override": {            // optional: user can narrow scope
    "target_repo": "yourusername/your-repo",
    "tool_scopes": ["create_pr"]
  },
  "extra_confirm_token": "yourusername/your-repo"  // required when requires_extra_confirm=true
}
```

**Response 200:**
```json
{
  "grant": { ...AgentGrant },
  "short_lived_token": "avist_...",
  "message": "Access granted for 30 minutes."
}
```

---

### 3.4 Deny request

```
POST /api/webmcp/consent/request/:consent_request_id/deny
```

No body required. Sets request to `denied`; agent polling sees the status change.

---

### 3.5 List grants (dashboard)

```
GET /api/webmcp/consent/grants?status=active&workspace_id=uuid&page=1&limit=25
```

**Response:**
```json
{
  "grants": [ ...AgentGrant[] ],
  "total": 12,
  "page": 1
}
```

---

### 3.6 Get grant detail

```
GET /api/webmcp/consent/grants/:grant_id
```

Returns `AgentGrant` plus last 20 `webmcp_grant_events`.

---

### 3.7 Revoke grant

```
POST /api/webmcp/consent/grants/:grant_id/revoke
```

**Request:**
```json
{
  "reason": "optional user-provided reason"
}
```

**Response 200:**
```json
{
  "grant_id": "uuid",
  "status": "revoked",
  "revoked_at": "2026-06-27T11:45:00Z",
  "message": "Access revoked. The agent will receive 403 on its next request."
}
```

Revocation is synchronous. The grant row is updated atomically. The next tool call through `webMcpAuth` will fail the grant check and return 403.

---

### 3.8 Revoke all grants for an agent

```
POST /api/webmcp/consent/agents/:agent_id/revoke-all
```

Revokes every active grant for (agent_id, user_id). Used for emergency cutoff.

---

### 3.9 Grant activity log

```
GET /api/webmcp/consent/grants/:grant_id/events?limit=50&before=iso_timestamp
```

Returns `webmcp_grant_events[]` in descending order.

---

### 3.10 Check grant before tool execution (internal middleware, not public)

```typescript
// Called inside webMcpAuth before every tool execution
async function checkActiveGrant(
  userId: string,
  workspaceId: string,
  agentId: string,
  toolName: string,
  actionScope: WebMcpAction,
): Promise<{ allowed: boolean; grant_id: string | null; deny_reason?: string }>
```

Logic:
1. If no grant row exists → `allowed: false, deny_reason: 'NO_GRANT'` (triggers consent flow).
2. If grant exists but `status !== 'active'` → `allowed: false, deny_reason: grant.status.toUpperCase()`.
3. If grant `expires_at` is past → mark `expired`, return `GRANT_EXPIRED`.
4. If `tool_name` not in `grant.tool_scopes` → `SCOPE_MISMATCH`.
5. If `action_scope` not in `grant.action_scopes` → `SCOPE_MISMATCH`.
6. If `read_only = true` and action is a write action → `WRITE_NOT_PERMITTED`.
7. Otherwise: increment `use_count`, update `last_used_at`, emit `grant.tool_called` event, return `allowed: true`.

---

## 4. Event Names

All events are written to `webmcp_grant_events`. Format: `<domain>.<action>`.

| Event | When fired |
|---|---|
| `grant.requested` | Agent calls `/consent/request` |
| `grant.approved` | User approves from UI |
| `grant.denied` | User denies from UI |
| `grant.expired` | Grant checked after `expires_at` passes |
| `grant.revoked` | User or system calls `/revoke` |
| `grant.blocked_by_policy` | Tier gate or policy prevents approval |
| `grant.tool_called` | Tool call allowed through active grant |
| `grant.tool_denied` | Tool call blocked (scope mismatch, expired, revoked) |
| `grant.scope_narrowed` | User reduced scope at approval time |
| `grant.extra_confirm_passed` | Extra confirmation step completed |
| `grant.extra_confirm_failed` | Extra confirmation string mismatch |
| `grant.agent_revoke_all` | Emergency revoke all for one agent |
| `grant.quota_70pct_alert` | Grant used to 70% of its action quota |
| `grant.suspicious_burst` | >20 tool calls in <60s from same grant |

---

## 5. Risk Classification

Risk level is computed server-side at `consent/request` time. It drives `requires_extra_confirm` and the UI warning indicators.

| Risk level | Conditions |
|---|---|
| `low` | read-only, known tool (scan_url, get_audit_report), session or once consent |
| `medium` | write action (pr_creation), session consent, single repo scope |
| `high` | persistent consent, write action, or multiple repos in scope |
| `critical` | persistent + write + broad scope, or `policy_bypass` consent type |

Rules:
- `read_only = false` → minimum `medium`
- `consent_type = 'persistent'` → minimum `high`
- `action_scopes` includes `pr_creation` or `issue_comment` → minimum `medium`
- `target_urls = []` (all URLs) + `read_only = false` → `critical`
- `requires_extra_confirm = true` when `risk_level >= high`

---

## 6. Default Policy

Applied server-side before any grant is created. Not overridable from UI.

```typescript
const DEFAULT_GRANT_POLICY = {
  // Minimum consent type per risk level
  minConsentType: {
    low:      'once',
    medium:   'once',
    high:     'session',      // cannot do persistent for high risk without explicit upgrade
    critical: 'session',      // persistent for critical requires Alignment+ + extra confirm
  },

  // Max duration per consent type (minutes)
  maxDurationMinutes: {
    once:       0,            // consumed on first use
    session:    240,          // 4h hard cap
    persistent: 43_200,       // 30 days hard cap
  },

  // Write access requires separate confirmation step
  writeRequiresExtraConfirm: true,

  // Persistent write access auto-expires (days)
  persistentWriteMaxDays: 7,

  // Sensitive actions require per-action (once) consent regardless of grant
  perActionRequired: ['create_pr'] as WebMcpAction[],

  // Observer and Starter cannot have persistent grants
  persistentAllowedTiers: ['alignment','signal','agency','scorefix'] as CanonicalTier[],
} as const;
```

---

## 7. Middleware Integration Point

Insert grant check into `webMcpAuth` after tier and quota checks:

```typescript
// In webMcpAuth, after existing checks:
const agentId = detectAgentId(req);   // from x-aivis-agent-key or JWT sub
if (agentId) {
  const grantCheck = await checkActiveGrant(
    userId, workspaceId, agentId, toolName, action
  );
  if (!grantCheck.allowed) {
    return res.status(grantCheck.deny_reason === 'NO_GRANT' ? 403 : 403).json({
      error: 'Agent permission required.',
      code: grantCheck.deny_reason,
      consent_required: grantCheck.deny_reason === 'NO_GRANT',
      consent_endpoint: '/api/webmcp/consent/request',
    });
  }
  (req as any).mcpGrantId = grantCheck.grant_id;
}
```

The `consent_required: true` flag signals browser-side agents to trigger the consent modal (Screen A) rather than showing a generic error.

---

## 8. Implementation Order

1. **DB migration** — `webmcp_grants` + `webmcp_grant_events` tables (incremental patch 060)
2. **`/api/webmcp/consent` routes** — request, poll, approve, deny, list, revoke
3. **`checkActiveGrant` middleware** — plug into `webMcpAuth` after quota check
4. **Consent intercept modal** — Screen A in client (React component, no route change)
5. **Permissions dashboard** — Screen B at `/app/agent-permissions`
6. **Event emission** — all `grant.*` events written in service layer
7. **Risk classification** — server-side at request time, used in UI rendering
8. **Default policy enforcement** — server-side validation before grant creation
