import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

const q = vi.hoisted(() => ({
  calls: [] as Array<{ sql: string; params: unknown[] }>,
  claimed: new Set<string>(),
}));
const client = {
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    q.calls.push({ sql, params });
    if (/INSERT INTO audit_charge_refunds/.test(sql)) {
      const id = String(params[0]);
      if (q.claimed.has(id)) return { rows: [] };
      q.claimed.add(id);
      return { rows: [{ audit_id: id }] };
    }
    return { rows: [] };
  }),
};
vi.mock("../services/postgresql.js", () => ({
  executeTransaction: async (fn: any) => fn(client),
}));
const ledger = vi.hoisted(() => ({
  append: vi.fn(async () => ({ inserted: true })),
}));
vi.mock("../services/creditLedger.js", () => ({
  appendCreditLedgerEvent: ledger.append,
  getCreditLedgerBalance: vi.fn(async () => 5),
}));

import {
  refundFailedAuditCharge,
  auditChargeFor,
} from "../services/auditChargeRefund.js";

const U = "11111111-1111-4111-8111-111111111111";

describe("refunding a failed audit", () => {
  beforeEach(() => {
    q.calls = [];
    q.claimed = new Set();
    ledger.append.mockClear();
  });

  it("gives back a monthly audit by taking one off that month's usage", async () => {
    const ok = await refundFailedAuditCharge({
      auditId: "a1",
      userId: U,
      charge: { via: "monthly", month: "2026-12" },
    });
    expect(ok).toBe(true);
    const upd = q.calls.find((c) =>
      /UPDATE usage_daily SET requests = requests - 1/.test(c.sql),
    );
    expect(upd?.params).toEqual([U, "2026-12-01"]);
    expect(upd?.sql).toMatch(/requests > 0/);
    expect(ledger.append).not.toHaveBeenCalled();
  });

  it("gives back a pack credit and records it in the credit ledger", async () => {
    await refundFailedAuditCharge({
      auditId: "a2",
      userId: U,
      charge: auditChargeFor(true),
    });
    expect(
      q.calls.some((c) =>
        /scan_pack_credits\.credits_remaining \+ 1/.test(c.sql),
      ),
    ).toBe(true);
    expect(ledger.append).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "refund",
        delta: 1,
        requestId: "audit-refund:a2",
      }),
    );
  });

  it("refunds each audit only once", async () => {
    const charge = auditChargeFor(true);
    expect(
      await refundFailedAuditCharge({ auditId: "a3", userId: U, charge }),
    ).toBe(true);
    expect(
      await refundFailedAuditCharge({ auditId: "a3", userId: U, charge }),
    ).toBe(false);
    expect(ledger.append).toHaveBeenCalledTimes(1);
  });

  it("does nothing for an audit with no recorded charge", async () => {
    expect(
      await refundFailedAuditCharge({
        auditId: "a4",
        userId: U,
        charge: undefined,
      }),
    ).toBe(false);
    expect(q.calls).toHaveLength(0);
  });
});

describe("refund wiring", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

  it("the audit queue refunds on every final failure", () => {
    const src = read("../infra/queues/auditQueue.ts");
    expect(src.match(/refundOnFinalFailure\(job\);/g)?.length).toBe(2);
  });

  it("every paid enqueue records how the audit was paid", () => {
    expect(
      read("../routes/auditQueueRoutes.ts").match(/^\s+charge,$/gm)?.length,
    ).toBe(2);
    expect(read("../server.ts")).toMatch(
      /charge: req\.usingPackCredits\s*\?\s*auditChargeFor\(true\)/,
    );
    expect(read("../controllers/auditListController.ts")).toMatch(
      /^\s+charge,$/m,
    );
  });
});
