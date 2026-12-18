import { describe, it, expect, vi, beforeEach } from "vitest";

const consume = vi.hoisted(() => vi.fn());
vi.mock("../services/scanPackCredits.js", () => ({
  consumePackCredits: consume,
}));

import { chargeAuditPackCredit } from "../services/auditPackCharge.js";

describe("chargeAuditPackCredit", () => {
  beforeEach(() => consume.mockReset());

  it("takes exactly one credit, keyed to the request so retries charge once", async () => {
    consume.mockResolvedValue({ consumed: true, remaining: 4 });
    const out = await chargeAuditPackCredit({
      userId: "u1",
      requestId: "req_1",
      url: "https://a.com/",
      mode: "async",
    });
    expect(out).toEqual({ charged: true, remaining: 4 });
    expect(consume).toHaveBeenCalledWith(
      "u1",
      1,
      "audit_pack_credit",
      expect.objectContaining({ requestId: "audit-pack:req_1" }),
    );
  });

  it("reports not charged when the balance is gone", async () => {
    consume.mockResolvedValue({ consumed: false, remaining: 0 });
    const out = await chargeAuditPackCredit({
      userId: "u1",
      requestId: "req_2",
      url: "https://a.com/",
      mode: "sync",
    });
    expect(out.charged).toBe(false);
  });
});

describe("/api/analyze pack-credit wiring", () => {
  it("charges a pack credit in both the async and sync paths", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
    const asyncIdx = src.indexOf(
      "const queuedSession = await createAuditSession({",
    );
    const asyncCharge = src.lastIndexOf('mode: "async"', asyncIdx);
    expect(asyncCharge).toBeGreaterThan(
      src.lastIndexOf("if (useAsyncAnalyzeFlow) {", asyncIdx),
    );
    expect(src).toMatch(
      /req\.usingPackCredits && !req\.usageSkipIncrement && auditCreditPlan\.total <= 0/,
    );
  });
});
