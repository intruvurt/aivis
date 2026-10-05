# Required Test Specifications

> **Add or run focused tests before broad staging validation.**

## Billing Format Tests

```typescript
// client/src/pages/BillingPage.tsx or shared billing utility
describe("formatCreditBalance", () => {
  it("formats zero as a real zero", () => {
    expect(formatCreditBalance(0)).toBe("0");
  });

  it("formats whole-number credits without decimals", () => {
    expect(formatCreditBalance(12)).toBe("12");
  });

  it("formats fractional credits with two decimals", () => {
    expect(formatCreditBalance(12.5)).toBe("12.50");
  });

  it("returns Unavailable for undefined (omitted/unavailable)", () => {
    expect(formatCreditBalance(undefined)).toBe("Unavailable");
  });

  it("returns Unavailable for null (omitted/unavailable)", () => {
    expect(formatCreditBalance(null)).toBe("Unavailable");
  });

  it("returns Unavailable for NaN (malformed API value)", () => {
    expect(formatCreditBalance(Number.NaN)).toBe("Unavailable");
  });

  it("returns Unavailable for Infinity (malformed API value)", () => {
    expect(formatCreditBalance(Number.POSITIVE_INFINITY)).toBe("Unavailable");
  });

  it("returns Unlimited for unlimited entitlement", () => {
    expect(formatCreditBalance(Infinity, { isUnlimited: true })).toBe(
      "Unlimited",
    );
  });

  it("returns Unavailable for Infinity without unlimited flag", () => {
    expect(formatCreditBalance(Infinity, { isUnlimited: false })).toBe(
      "Unavailable",
    );
  });
});
```

**Product contract (deterministic):**

| Input       | Options                  | Expected Output |
| ----------- | ------------------------ | --------------- |
| `0`         | —                        | `"0"`           |
| `12`        | —                        | `"12"`          |
| `12.5`      | —                        | `"12.50"`       |
| `undefined` | —                        | `"Unavailable"` |
| `null`      | —                        | `"Unavailable"` |
| `NaN`       | —                        | `"Unavailable"` |
| `Infinity`  | `{ isUnlimited: false }` | `"Unavailable"` |
| `Infinity`  | `{ isUnlimited: true }`  | `"Unlimited"`   |

Loading state is handled at component level (skeleton), not by the formatter.

## Audit Access Tests

```typescript
// server/src/routes/auditRoutes.test.ts or similar
import { createAuditForWorkspace } from "../test/fixtures/audit";

describe("Audit access authorization", () => {
  it("rejects a cross-workspace audit read", async () => {
    const audit = await createAuditForWorkspace(workspaceA);

    const response = await request(app)
      .get(`/api/audits/${audit.id}`)
      .set(authHeadersFor(userInWorkspaceB));

    expect([403, 404]).toContain(response.status);
  });

  it("allows same-workspace member to read shared audit", async () => {
    const audit = await createAuditForWorkspace(workspaceA);

    const response = await request(app)
      .get(`/api/audits/${audit.id}`)
      .set(authHeadersFor(otherUserInWorkspaceA));

    expect(response.status).toBe(200);
  });

  it("allows audit owner to read own audit", async () => {
    const audit = await createAuditForWorkspace(workspaceA, userA);

    const response = await request(app)
      .get(`/api/audits/${audit.id}`)
      .set(authHeadersFor(userA));

    expect(response.status).toBe(200);
  });

  it("rejects unauthenticated audit read", async () => {
    const audit = await createAuditForWorkspace(workspaceA);

    const response = await request(app).get(`/api/audits/${audit.id}`);

    expect(response.status).toBe(401);
  });

  it("rejects deleted membership reads prior audit", async () => {
    const audit = await createAuditForWorkspace(workspaceA, userA);
    await removeWorkspaceMember(workspaceA, userA);

    const response = await request(app)
      .get(`/api/audits/${audit.id}`)
      .set(authHeadersFor(userA));

    expect([403, 404]).toContain(response.status);
  });
});
```

## Prompt Intelligence Contract Tests

```typescript
// server/src/routes/contentRoutes.test.ts or similar
describe("Prompt Intelligence contract", () => {
  it("accepts an entitled authenticated workspace user", async () => {
    const response = await request(app)
      .post("/api/content/prompt-intelligence-report")
      .set(authHeadersFor(alignmentUser))
      .send(validPromptIntelligencePayload);

    expect(response.status).toBe(200);
  });

  it("rejects an unauthenticated request", async () => {
    const response = await request(app)
      .post("/api/content/prompt-intelligence-report")
      .send(validPromptIntelligencePayload);

    expect(response.status).toBe(401);
  });

  it("rejects an ineligible tier", async () => {
    const response = await request(app)
      .post("/api/content/prompt-intelligence-report")
      .set(authHeadersFor(observerUser))
      .send(validPromptIntelligencePayload);

    expect([402, 403]).toContain(response.status);
  });

  it("rejects request without workspace membership", async () => {
    const response = await request(app)
      .post("/api/content/prompt-intelligence-report")
      .set(authHeadersFor(userWithoutWorkspace))
      .send(validPromptIntelligencePayload);

    expect([403, 404]).toContain(response.status);
  });

  it("never requires browser to send service key", async () => {
    const response = await request(app)
      .post("/api/content/prompt-intelligence-report")
      .set(authHeadersFor(alignmentUser))
      .send(validPromptIntelligencePayload);

    // Verify no X-Service-Key or apiKey in request body was required
    expect(response.status).toBe(200);
  });
});
```

## Billing UI Credit States Test

```typescript
// client/src/pages/BillingPage.test.tsx or similar
describe("BillingPage credit state rendering", () => {
  it("renders real zero balance as '0'", () => {
    render(<BillingPage subscription={{ totalAuditCreditsAvailable: 0 }} />);
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it("renders decimal credits with two decimals", () => {
    render(<BillingPage subscription={{ totalAuditCreditsAvailable: 12.5 }} />);
    expect(screen.getByText("12.50")).toBeInTheDocument();
  });

  it("renders 'Unavailable' for null/undefined balance", () => {
    render(<BillingPage subscription={{ totalAuditCreditsAvailable: null }} />);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
  });

  it("renders 'Unavailable' for NaN balance", () => {
    render(<BillingPage subscription={{ totalAuditCreditsAvailable: Number.NaN }} />);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
  });

  it("renders 'Unlimited' for unlimited plan", () => {
    render(<BillingPage subscription={{ totalAuditCreditsAvailable: Infinity, planName: "signal" }} />);
    expect(screen.getByText("Unlimited")).toBeInTheDocument();
  });
});
```

## Staging Gate Matrix

| Gate                | Minimum Proof                                                                    | Status     |
| ------------------- | -------------------------------------------------------------------------------- | ---------- |
| PostgreSQL          | Connect, apply/check migrations, create and retrieve a scoped audit              | UNVERIFIED |
| Redis               | Connect, enqueue one controlled audit job, confirm job state                     | UNVERIFIED |
| Worker              | Worker becomes ready, consumes controlled job, closes gracefully on `SIGTERM`    | UNVERIFIED |
| Audit flow          | Authenticated user creates audit; result persists and renders after refresh      | UNVERIFIED |
| Authorization       | Cross-workspace audit access is denied                                           | UNVERIFIED |
| Prompt Intelligence | Alignment-tier user succeeds; lower tier is denied correctly                     | UNVERIFIED |
| Billing UI          | Subscription/credit payload has zero, unavailable, decimal, and unlimited states | UNVERIFIED |
| Provider            | Sanitized successful configured provider request and controlled failure behavior | UNVERIFIED |
| Email               | Verification-link delivery in staging mailbox/provider sandbox                   | UNVERIFIED |
| Browser E2E         | Signup/login or seeded-user login, analyze, result, refresh, logout              | UNVERIFIED |
