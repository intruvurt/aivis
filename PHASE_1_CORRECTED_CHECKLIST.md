# Phase 1 Implementation Checklist: Read-Only Inspection Tools (CORRECTED)

**Target**: Implement 4 read-only tools with **zero** cross-tenant exposure or authorization bypass  
**Timeline**: 1-2 days  
**Testing**: Comprehensive (tenant isolation, entitlement denial, error safety, workspace boundaries)  
**Status**: AWAITING MANDATORY PREFLIGHT VERIFICATION

---

## ⚠️ CRITICAL: Mandatory Preflight (BEFORE Implementation Starts)

Do **not** implement anything until all of these are verified as `verified` status:

```typescript
// In workspace root, create: scripts/verify-bix-symbols.ts

const checks = [
  {
    symbol: "openAgentRequest",
    file: "server/src/services/memory/agentRequestLog.ts",
    required: true,
  },
  {
    symbol: "closeAgentRequest",
    file: "server/src/services/memory/agentRequestLog.ts",
    required: true,
  },
  {
    symbol: "auditTraceSessionService.getSession",
    file: "server/src/services/auditTraceSessionService.ts",
    required: true,
  },
  {
    symbol: "citationIntelligenceService.getMentionTrendHistory",
    file: "server/src/services/citationIntelligenceService.ts",
    required: true,
  },
  {
    symbol: "auditAccess.loadAccessibleAudit",
    file: "server/src/services/auditAccess.ts",
    required: true,
  },
  {
    symbol: "auditEvidenceService.getEvidenceProof",
    file: "server/src/services/auditEvidenceService.ts",
    required: true,
  },
  {
    symbol: "queueObservability.getWorkspaceScopedQueue",
    file: "server/src/services/queueObservability.ts",
    required: true,
  },
  {
    symbol: "authenticated user/workspace middleware",
    file: "server/src/middleware/*.ts",
    required: true,
  },
  {
    symbol: "server-side entitlement resolver",
    file: "server/src/services/entitlementService.ts",
    required: true,
  },
];

// For each: report "verified", "signature differs", "not found", or "blocked"
// Example output:
// ✓ openAgentRequest: verified
// ✓ closeAgentRequest: verified
// ✗ queueObservability.getWorkspaceScopedQueue: not found
//
// Do not proceed if any required symbol is "not found" or "blocked"
```

**Run preflight**:

```bash
npm.cmd run verify:bix-preflight 2>&1 | tee bix-preflight-output.txt
```

---

## Corrected: Request/Response Contracts

```typescript
// server/src/types/bix.ts

export type BixToolName =
  "audit_status" | "citation_trends" | "queue_status" | "evidence_details";

export type BixActionType = "needs_input" | "needs_confirmation" | null;

/**
 * Server-side execution context.
 * MUST be resolved by authenticated middleware, NEVER from request body.
 */
export type BixExecutionContext = {
  actorId: string;
  workspaceId: string;
  membershipId: string;
  requestId: string;
  entitlement: {
    tier: string;
    capabilities: ReadonlySet<string>;
  };
};

export type BixToolResponse<T> = {
  tool: BixToolName;
  requestId: string;
  quotaConsumed: 0;
  action: BixActionType;
  data: T;
};

export type BixToolError = {
  code:
    | "INVALID_REQUEST"
    | "NOT_FOUND"
    | "NOT_ENTITLED"
    | "UNAVAILABLE"
    | "UPSTREAM_FAILURE"
    | "RATE_LIMITED"
    | "IDEMPOTENCY_CONFLICT";
  message: string;
  retryable: boolean;
  action: BixActionType;
};
```

---

## Corrected: Route Lifecycle (Authorization-First)

```
1. Authenticate request (session/JWT)
2. Resolve workspace/membership server-side ← NOT from body
3. Resolve entitlement/tier server-side ← NOT from req.user.tier body field
4. Validate tool name against static allowlist
5. Validate tool-specific body schema
6. Canonicalize request and derive idempotency fingerprint
7. Open agentRequestLog (trace_id, actor_id, workspace_id, tool, fingerprint)
8. Authorize resource inside workspace (audit, evidence, etc.)
9. Invoke read-only service
10. Project approved customer-safe response
11. Close agentRequestLog with success/failure
12. Serialize one customer-safe response (no secrets, stack traces, internal details)
```

**Key**: Steps 2 and 3 must happen **before** any service invocation.

---

## Step 1: Verify Authenticated Middleware & Entitlement Resolution

**Checklist**:

- [ ] Confirm middleware sets `req.user.id` (actor)
- [ ] Confirm middleware sets `req.workspace.id` (from membership)
- [ ] Confirm middleware sets `req.membership.id`
- [ ] Confirm server resolves entitlement from subscription (NOT from `req.user.tier` body)
- [ ] Confirm middleware never trusts `workspaceId` from request body

**Example Middleware**:

```typescript
// server/src/middleware/bixContext.ts
export function resolveBixContext(req: Request): BixExecutionContext {
  if (!req.user?.id)
    throw { code: "UNAUTHORIZED", message: "Not authenticated" };
  if (!req.workspace?.id)
    throw { code: "NOT_FOUND", message: "Workspace not resolved" };

  const entitlement = getServerSideEntitlement(req.workspace.id, req.user.id);
  if (!entitlement) throw { code: "NOT_ENTITLED", message: "No subscription" };

  return {
    actorId: req.user.id,
    workspaceId: req.workspace.id,
    membershipId: req.membership.id,
    requestId: crypto.randomUUID(),
    entitlement: {
      tier: entitlement.tier,
      capabilities: new Set(entitlement.capabilities),
    },
  };
}
```

---

## Step 2: Create BIX Route Handler (Authorization-First)

**File**: `server/src/routes/bixTools.ts`

**Checklist**:

- [ ] Import `openAgentRequest`, `closeAgentRequest` from agentRequestLog
- [ ] Import `resolveBixContext` from middleware
- [ ] Create POST /api/bix/tools/:toolName endpoint
- [ ] Call `resolveBixContext(req)` **before** validating body
- [ ] Wrap entire handler in try-catch
- [ ] Open agentRequestLog at start with context
- [ ] Route to tool-specific handler based on req.params.toolName
- [ ] On success: closeAgentRequest(logId, { status: 'success', ... })
- [ ] On error: closeAgentRequest(logId, { status: 'failed', ... })
- [ ] Never expose raw errors, stack traces, or internal details
- [ ] Register route in main app router

```typescript
// server/src/routes/bixTools.ts
import express, { Request, Response } from "express";
import { resolveBixContext } from "../middleware/bixContext.js";
import {
  openAgentRequest,
  closeAgentRequest,
} from "../services/memory/agentRequestLog.js";
import { handleAuditStatus } from "../handlers/bixTools/auditStatus.handler.js";
import { handleCitationTrends } from "../handlers/bixTools/citationTrends.handler.js";
import { handleQueueStatus } from "../handlers/bixTools/queueStatus.handler.js";
import { handleEvidenceDetails } from "../handlers/bixTools/evidenceDetails.handler.js";

const router = express.Router();

router.post("/api/bix/tools/:toolName", async (req: Request, res: Response) => {
  let logId: string | null = null;

  try {
    // Step 1: Resolve context BEFORE validating body
    const ctx = resolveBixContext(req);

    // Step 2: Validate tool name
    const toolName = req.params.toolName as BixToolName;
    const allowedTools: BixToolName[] = [
      "audit_status",
      "citation_trends",
      "queue_status",
      "evidence_details",
    ];
    if (!allowedTools.includes(toolName)) {
      throw {
        code: "INVALID_REQUEST",
        message: `Unknown tool: ${toolName}`,
        retryable: false,
      };
    }

    // Step 3: Open request log
    const canonicalInput = JSON.stringify(req.body);
    const idempotencyFingerprint = `${ctx.actorId}:${ctx.workspaceId}:${toolName}:${canonicalInput}`;

    logId = await openAgentRequest({
      traceId: ctx.requestId,
      memberId: ctx.membershipId,
      workspaceId: ctx.workspaceId,
      actorId: ctx.actorId,
      tool: toolName,
      input: canonicalInput,
      idempotencyFingerprint,
      source: "bix",
    });

    // Step 4: Route to handler
    let result: any;
    const startMs = Date.now();

    switch (toolName) {
      case "audit_status":
        result = await handleAuditStatus(req, ctx);
        break;
      case "citation_trends":
        result = await handleCitationTrends(req, ctx);
        break;
      case "queue_status":
        result = await handleQueueStatus(req, ctx);
        break;
      case "evidence_details":
        result = await handleEvidenceDetails(req, ctx);
        break;
    }

    // Step 5: Close log with success
    const elapsedMs = Date.now() - startMs;
    await closeAgentRequest(logId, {
      status: "success",
      elapsedMs,
      quotaConsumed: 0,
    });

    // Step 6: Return customer-safe response
    return res.json({
      tool: toolName,
      requestId: ctx.requestId,
      quotaConsumed: 0,
      action: null,
      data: result,
    });
  } catch (err: any) {
    // Log failure
    if (logId) {
      const elapsedMs = Date.now() - (err._startMs || Date.now());
      await closeAgentRequest(logId, {
        status: "failed",
        elapsedMs,
        errorCode: err.code || "UPSTREAM_FAILURE",
        errorMessage: err.message || "Tool execution failed",
      });
    }

    // Return customer-safe error (no stack, no internals)
    const statusCode = err.statusCode || 500;
    const code = err.code || "UPSTREAM_FAILURE";
    const message = err.message || "An error occurred";
    const retryable = err.retryable !== false;

    return res.status(statusCode).json({
      code,
      message,
      retryable,
      action: null,
    });
  }
});

export default router;
```

---

## Step 3: Implement `audit_status` Handler

**File**: `server/src/handlers/bixTools/auditStatus.handler.ts`

**Corrected Contract**:

```typescript
type AuditStatusInput = {
  auditId: string;
};

type AuditStatusData = {
  auditId: string;
  status: "queued" | "running" | "completed" | "failed";
  startedAt: string | null;
  completedAt: string | null;
  progress: null; // Never fabricate percent
};
```

**Implementation**:

```typescript
export async function handleAuditStatus(
  req: Request,
  ctx: BixExecutionContext,
): Promise<AuditStatusData> {
  const { auditId } = req.body;
  const { actorId, workspaceId } = ctx;

  // 1. Input validation
  if (!auditId || typeof auditId !== "string") {
    throw {
      statusCode: 400,
      code: "INVALID_REQUEST",
      message: "auditId must be a non-empty string",
      retryable: false,
    };
  }

  // 2. Authorization: Verify audit belongs to workspace
  const audit = await auditAccess.loadAccessibleAudit(
    auditId,
    actorId,
    workspaceId,
    pool,
  );
  if (!audit) {
    throw {
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Audit not found",
      retryable: false,
    };
  }

  // 3. Get persisted status (never fabricate)
  const session = await auditTraceSessionService.getSession(auditId);
  if (!session) {
    throw {
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Session state not found",
      retryable: true,
    };
  }

  // 4. Return only persisted data (no progress percent)
  return {
    auditId,
    status: session.status,
    startedAt: session.createdAt?.toISOString() || null,
    completedAt: session.completedAt?.toISOString() || null,
    progress: null, // Never invent
  };
}
```

---

## Step 4: Implement `citation_trends` Handler

**File**: `server/src/handlers/bixTools/citationTrends.handler.ts`

**Corrected Contract**:

```typescript
type CitationTrendsInput = {
  targetId?: string;
  auditId?: string;
  daysBack?: number;
};

type CitationTrendsData = {
  domain: string;
  daysBack: number;
  mentionKpi: {
    brandHealthScore: number;
    visibility: number;
  };
  trends: Array<{
    date: string;
    mentions: number;
    engines: string[];
  }>;
};
```

**Implementation**:

```typescript
export async function handleCitationTrends(
  req: Request,
  ctx: BixExecutionContext,
): Promise<CitationTrendsData> {
  const { targetId, auditId, daysBack = 30 } = req.body;
  const { actorId, workspaceId, entitlement } = ctx;

  // 1. Input validation: Require exactly one of targetId or auditId
  if (!targetId && !auditId) {
    throw {
      statusCode: 400,
      code: "INVALID_REQUEST",
      message: "Require exactly one of targetId or auditId",
      retryable: false,
    };
  }

  if (targetId && auditId) {
    throw {
      statusCode: 400,
      code: "INVALID_REQUEST",
      message: "Provide only one of targetId or auditId",
      retryable: false,
    };
  }

  if (typeof daysBack !== "number" || daysBack < 1 || daysBack > 365) {
    throw {
      statusCode: 400,
      code: "INVALID_REQUEST",
      message: "daysBack must be 1-365",
      retryable: false,
    };
  }

  // 2. Entitlement check: citation_trends requires alignment+ capability
  if (!entitlement.capabilities.has("citation_trends")) {
    throw {
      statusCode: 403,
      code: "NOT_ENTITLED",
      message: "Your subscription does not include citation trends",
      retryable: false,
    };
  }

  // 3. Resolve canonical domain inside workspace
  let domain: string;

  if (auditId) {
    const audit = await auditAccess.loadAccessibleAudit(
      auditId,
      actorId,
      workspaceId,
      pool,
    );
    if (!audit) {
      throw {
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Audit not found",
        retryable: false,
      };
    }
    domain = audit.canonicalDomain;
  } else if (targetId) {
    const target = await targetResolutionService.resolveTarget(
      targetId,
      workspaceId,
    );
    if (!target) {
      throw {
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Target not found",
        retryable: false,
      };
    }
    domain = target.canonicalDomain;
  } else {
    throw {
      code: "INVALID_REQUEST",
      message: "No domain resolved",
      retryable: false,
    };
  }

  // 4. Call service with workspace boundary
  // ⚠️ If citationIntelligenceService.getMentionTrendHistory() cannot accept
  //    workspace/audit boundary, it must be extended first before this endpoint ships.
  try {
    const trends = await citationIntelligenceService.getMentionTrendHistory(
      domain,
      daysBack,
      { workspaceId, auditId },
    );

    const kpi = await citationIntelligenceService.computeMentionKpis(domain, {
      workspaceId,
    });

    return {
      domain,
      daysBack,
      mentionKpi: {
        brandHealthScore: kpi.brandHealthScore,
        visibility: kpi.visibility,
      },
      trends: trends.map((t) => ({
        date: t.date.toISOString(),
        mentions: t.count,
        engines: t.engines || [],
      })),
    };
  } catch (err: any) {
    if (err.code === "SERVICE_UNAVAILABLE") {
      throw {
        code: "UNAVAILABLE",
        message: "Citation service temporarily unavailable",
        retryable: true,
      };
    }
    throw {
      code: "UPSTREAM_FAILURE",
      message: "Failed to retrieve citation trends",
      retryable: true,
    };
  }
}
```

---

## Step 5: Implement `queue_status` Handler

**File**: `server/src/handlers/bixTools/queueStatus.handler.ts`

**Corrected Contract** (Workspace-Scoped Only):

```typescript
type QueueStatusInput = {
  auditId?: string;
};

type QueueStatusData = {
  scope: "audit" | "workspace" | "platform_availability";
  state: "idle" | "queued" | "running" | "degraded" | "unavailable";
  queuedJobs: number | null;
  activeJobs: number | null;
  updatedAt: string | null;
};
```

**Implementation**:

```typescript
export async function handleQueueStatus(
  req: Request,
  ctx: BixExecutionContext,
): Promise<QueueStatusData> {
  const { auditId } = req.body;
  const { workspaceId, actorId } = ctx;

  // 1. If auditId provided, verify it belongs to workspace
  if (auditId) {
    const audit = await auditAccess.loadAccessibleAudit(
      auditId,
      actorId,
      workspaceId,
      pool,
    );
    if (!audit) {
      throw {
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Audit not found",
        retryable: false,
      };
    }
  }

  // 2. Get WORKSPACE-SCOPED queue state ONLY
  // ⚠️ Never expose platform-wide queue depth, worker counts, or internal health.
  //    A separate operator-only endpoint may exist behind different authorization.
  try {
    const workspaceQueueState =
      await queueObservability.getWorkspaceScopedQueue(workspaceId);

    return {
      scope: auditId ? "audit" : "workspace",
      state: workspaceQueueState.state,
      queuedJobs: workspaceQueueState.queuedCount,
      activeJobs: workspaceQueueState.activeCount,
      updatedAt: workspaceQueueState.updatedAt?.toISOString() || null,
    };
  } catch (err: any) {
    return {
      scope: "workspace",
      state: "unavailable",
      queuedJobs: null,
      activeJobs: null,
      updatedAt: null,
    };
  }
}
```

---

## Step 6: Implement `evidence_details` Handler

**File**: `server/src/handlers/bixTools/evidenceDetails.handler.ts`

**Corrected Contract** (Customer-Safe Projection Only):

```typescript
type EvidenceDetailsInput = {
  auditId: string;
  evidenceId: string;
};

type EvidenceDetailsData = {
  evidenceId: string;
  auditId: string;
  provenance: "measured" | "observed" | "structural";
  category: string;
  capturedAt: string | null;
  verificationStatus:
    "verified" | "observed" | "partial" | "unverified" | "unavailable";
  summary: string | null;
  source: {
    label: string | null;
    url: string | null;
  } | null;
  artifact: {
    available: boolean;
    authorizedUrl: string | null;
  };
  chainId: string | null;
};
```

**Implementation**:

```typescript
export async function handleEvidenceDetails(
  req: Request,
  ctx: BixExecutionContext,
): Promise<EvidenceDetailsData> {
  const { auditId, evidenceId } = req.body;
  const { actorId, workspaceId, entitlement } = ctx;

  // 1. Input validation
  if (!auditId || typeof auditId !== "string") {
    throw {
      statusCode: 400,
      code: "INVALID_REQUEST",
      message: "auditId required",
      retryable: false,
    };
  }

  if (!evidenceId || typeof evidenceId !== "string") {
    throw {
      statusCode: 400,
      code: "INVALID_REQUEST",
      message: "evidenceId required",
      retryable: false,
    };
  }

  // 2. Entitlement check
  if (!entitlement.capabilities.has("evidence_details")) {
    throw {
      statusCode: 403,
      code: "NOT_ENTITLED",
      message: "Your subscription does not include evidence details",
      retryable: false,
    };
  }

  // 3. Verify audit belongs to workspace
  const audit = await auditAccess.loadAccessibleAudit(
    auditId,
    actorId,
    workspaceId,
    pool,
  );
  if (!audit) {
    throw {
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Audit not found",
      retryable: false,
    };
  }

  // 4. Get evidence proof
  const proof = await auditEvidenceService.getEvidenceProof(evidenceId);
  if (!proof || proof.auditId !== auditId) {
    throw {
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Evidence not found",
      retryable: false,
    };
  }

  // 5. Return CUSTOMER-SAFE PROJECTION ONLY
  // ⚠️ Never expose raw_evidence, internal artifacts, prompts, or debugging metadata.
  //    The Results UI already preserves measured/observed/structural distinctions.
  const artifact = await artifactAccessService.resolveAuthorizedAccess(
    evidenceId,
    actorId,
    workspaceId,
  );

  return {
    evidenceId: proof.evidenceId,
    auditId: proof.auditId,
    provenance: proof.provenance, // "measured" | "observed" | "structural"
    category: proof.category,
    capturedAt: proof.capturedAt?.toISOString() || null,
    verificationStatus: proof.verificationStatus,
    summary: proof.summary || null,
    source: proof.source
      ? {
          label: proof.source.label || null,
          url: proof.source.url || null,
        }
      : null,
    artifact: {
      available: !!artifact,
      authorizedUrl: artifact?.shortLivedUrl || null,
    },
    chainId: proof.bragChainId || null,
  };
}
```

---

## Step 7: Create Test Suite (Tenant Isolation & Authorization)

**File**: `server/src/tests/bix-tools.integration.test.ts`

**Test Categories**:

### Tenant Isolation (CRITICAL)

```typescript
describe("Tenant Isolation", () => {
  it("User A cannot see User B audit via audit_status", async () => {
    const userA = { id: "user-a", workspaceId: "ws-1" };
    const userB = { id: "user-b", workspaceId: "ws-2" };
    const auditFromWs2 = await createAudit(userB, "ws-2");

    const res = await request(app)
      .post("/api/bix/tools/audit_status")
      .set("Authorization", `Bearer ${userA.token}`)
      .send({ auditId: auditFromWs2.id });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });

  it("Different workspaces have isolated queue status", async () => {
    // Workspace 1
    const ws1Status = await getQueueStatus(userWs1);
    // Workspace 2
    const ws2Status = await getQueueStatus(userWs2);

    expect(ws1Status.data.scope).toBe("workspace");
    expect(ws2Status.data.scope).toBe("workspace");
    // Queue states should be independent
  });
});
```

### Entitlement Denial

```typescript
describe("Entitlement Denial", () => {
  it("Observer tier cannot access citation_trends (alignment+ only)", async () => {
    const observerUser = await createUser({ tier: "observer" });

    const res = await request(app)
      .post("/api/bix/tools/citation_trends")
      .set("Authorization", `Bearer ${observerUser.token}`)
      .send({ auditId: "some-audit" });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("NOT_ENTITLED");
  });

  it("Starter tier cannot access evidence_details (alignment+ only)", async () => {
    const starterUser = await createUser({ tier: "starter" });

    const res = await request(app)
      .post("/api/bix/tools/evidence_details")
      .set("Authorization", `Bearer ${starterUser.token}`)
      .send({ auditId: "audit-1", evidenceId: "evidence-1" });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("NOT_ENTITLED");
  });
});
```

### Authorization Bypass Prevention

```typescript
describe("Authorization Bypass Prevention", () => {
  it("Forging workspaceId in body does not bypass authorization", async () => {
    const userWs1 = { id: "user-1", workspaceId: "ws-1", token: "..." };
    const auditWs2 = await createAudit(userWs2, "ws-2");

    const res = await request(app)
      .post("/api/bix/tools/audit_status")
      .set("Authorization", `Bearer ${userWs1.token}`)
      .send({
        auditId: auditWs2.id,
        workspaceId: "ws-2", // Forged
      });

    // Should still be 404 because middleware resolves real workspace from auth
    expect(res.status).toBe(404);
  });

  it("Forging tier in body does not grant access", async () => {
    const observerUser = await createUser({ tier: "observer" });

    const res = await request(app)
      .post("/api/bix/tools/citation_trends")
      .set("Authorization", `Bearer ${observerUser.token}`)
      .send({
        auditId: "audit-1",
        tier: "alignment", // Forged
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("NOT_ENTITLED");
  });
});
```

### Safe Error Rendering

```typescript
describe("Safe Error Rendering", () => {
  it("Missing audit_id returns friendly message (no stack)", async () => {
    const res = await request(app)
      .post("/api/bix/tools/audit_status")
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_REQUEST");
    expect(res.body.message).toBe("auditId must be a non-empty string");
    expect(res.body.stack).toBeUndefined();
    expect(res.body._internal).toBeUndefined();
  });

  it('Unauthorized returns 404 (never "forbidden")', async () => {
    const audit = await createAudit(userWs2, "ws-2");

    const res = await request(app)
      .post("/api/bix/tools/audit_status")
      .set("Authorization", `Bearer ${userWs1.token}`)
      .send({ auditId: audit.id });

    expect(res.status).toBe(404);
    expect(res.body.message).toContain("not found");
  });

  it("No raw evidence in evidence_details response", async () => {
    const res = await request(app)
      .post("/api/bix/tools/evidence_details")
      .set("Authorization", `Bearer ${alignmentUserToken}`)
      .send({ auditId: "audit-1", evidenceId: "evidence-1" });

    expect(res.status).toBe(200);
    expect(res.body.data.raw_evidence).toBeUndefined();
    expect(res.body.data.artifact.authorizedUrl).toBeDefined();
  });
});
```

### Idempotent Retry

```typescript
describe("Idempotent Retry", () => {
  it("Same request twice produces one agentRequestLog entry", async () => {
    const payload = { auditId: "audit-1" };
    const headers = { Authorization: `Bearer ${token}` };

    const res1 = await request(app)
      .post("/api/bix/tools/audit_status")
      .set(headers)
      .send(payload);

    const res2 = await request(app)
      .post("/api/bix/tools/audit_status")
      .set(headers)
      .send(payload);

    // Both should succeed
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    // Only ONE agentRequestLog entry (idempotency enforced)
    const logs = await agentRequestLog.query({
      where: { actorId: userA.id, tool: "audit_status" },
    });
    expect(logs.length).toBe(1);
  });
});
```

---

## Step 8: Production Gate Checklist

All must pass before Phase 1 deployment:

- [ ] **Tenant Isolation**: A user cannot access another user's or workspace's audits, targets, evidence
- [ ] **Authorization Bypass Prevention**: Forging `tier`, `userId`, `workspaceId` in body does not alter authorization
- [ ] **Server-Side Capability Check**: Restricted tool access decided by server-side entitlement, not body field
- [ ] **No Platform Telemetry**: No tool returns platform-wide queue depth, worker counts, or infrastructure details to customer users
- [ ] **No Raw Artifacts**: No evidence route returns `raw_evidence` without explicit artifact authorization
- [ ] **No Fabrication**: No progress percentage, citation result, trend, or metric is invented
- [ ] **Durable Idempotency**: Retry behavior produces one request-log record per idempotent invocation (actor + workspace + fingerprint)
- [ ] **Customer-Safe Errors**: All errors use controlled domain contracts; no stack traces, SQL, raw internals, or provider payloads
- [ ] **Truthful Data**: Results preserve the measured/observed/structural distinctions already present in the audit UI
- [ ] **Typecheck & Tests**: `npm run typecheck`, `npm run lint`, and all tests pass
- [ ] **Integration Tests**: Authenticated HTTP tests pass with live database

---

## How to Run This Checklist

1. **Start with Mandatory Preflight** (do not skip):

   ```bash
   npm.cmd run verify:bix-preflight
   ```

2. **If all preflight items are `verified`**:

   ```bash
   npm.cmd run implement:phase-1-bix
   ```

3. **Run tests**:

   ```bash
   npm.cmd test -- server/src/tests/bix-tools.integration.test.ts
   ```

4. **Manual authenticated HTTP test**:

   ```bash
   npm.cmd run dev
   # In another terminal:
   curl -X POST http://localhost:3000/api/bix/tools/audit_status \
     -H "Authorization: Bearer YOUR_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"auditId": "audit-12345"}'
   ```

5. **Before production deployment**:
   ```bash
   npm.cmd run verify:bix-production-gate
   ```

---

## Success Criteria

Phase 1 is **production-ready** when:

✅ All preflight checks are `verified`  
✅ All 4 tools return 200 on success with customer-safe data  
✅ All 4 tools return appropriate error codes on authorization/entitlement denial  
✅ Tenant isolation tested and verified  
✅ Typecheck and lint pass  
✅ All integration tests pass  
✅ No raw errors, stack traces, or internal details leak  
✅ agentRequestLog fully populated with correct status/timing  
✅ Production gate checklist passes

Then and only then, proceed to Phase 2 (confirmation-required tools).
