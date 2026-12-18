import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  allowance: { monthlyLimit: 60, monthlyUsed: 0, packCredits: 0 },
  running: 0,
  created: [] as any[],
  started: [] as string[],
}));
vi.mock("../services/quotaEnforcement.js", () => ({
  getAuditAllowance: vi.fn(async () => m.allowance),
  enforceAuditQuotaOrThrow: vi.fn(),
}));
vi.mock("../services/siteCrawl/auditListDb.js", () => ({
  countRunningAuditLists: vi.fn(async () => m.running),
  createAuditList: vi.fn(async (input: any) => {
    m.created.push(input);
    return { id: "L1", ...input };
  }),
  getAuditList: vi.fn(async () => null),
  getAuditListItems: vi.fn(async () => []),
  listAuditLists: vi.fn(async () => []),
}));
vi.mock("../services/siteCrawl/auditListWorker.js", () => ({
  runAuditList: vi.fn(async (id: string) => {
    m.started.push(id);
  }),
  cancelAuditList: vi.fn(),
  resumeAuditLists: vi.fn(),
}));
vi.mock("../infra/queues/auditQueue.js", () => ({
  enqueueAuditJob: vi.fn(),
  getAuditJob: vi.fn(),
}));
vi.mock("../services/queueObservability.js", () => ({
  getQueueObservabilitySnapshot: () => ({ queues: [] }),
}));
vi.mock("../services/citationTrialLimit.js", () => ({
  isCitationTrialUser: () => false,
  trialStart: () => null,
}));

import {
  estimateAuditList,
  startAuditList,
} from "../controllers/auditListController.js";

const WS = "11111111-1111-4111-8111-111111111111";
function call(handler: any, body: any, tier = "signal") {
  const res: any = { statusCode: 200, body: null };
  res.status = (c: number) => {
    res.statusCode = c;
    return res;
  };
  res.json = (b: any) => {
    res.body = b;
    return res;
  };
  return handler(
    { body, user: { id: "u1", tier }, workspace: { id: WS } },
    res,
  ).then(() => res);
}

describe("URL-list audit endpoints", () => {
  beforeEach(() => {
    m.allowance = { monthlyLimit: 60, monthlyUsed: 0, packCredits: 0 };
    m.running = 0;
    m.created = [];
    m.started = [];
    process.env.NODE_ENV = "test";
  });

  it("is closed below Alignment", async () => {
    const res = await call(estimateAuditList, { text: "a.com" }, "starter");
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe("TIER_INSUFFICIENT");
  });

  it("estimates the cost without charging anything", async () => {
    m.allowance = { monthlyLimit: 60, monthlyUsed: 58, packCredits: 1 };
    const res = await call(estimateAuditList, {
      text: "a.com\nb.com\nc.com\nd.com",
    });
    expect(res.body.cost).toMatchObject({
      count: 4,
      fromMonthly: 2,
      fromPackCredits: 1,
      notCovered: 1,
    });
    expect(m.created).toHaveLength(0);
  });

  it("will not start until the count shown has been confirmed", async () => {
    const res = await call(startAuditList, { text: "a.com\nb.com" });
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe("CONFIRM_COST");
    expect(m.started).toHaveLength(0);
  });

  it("refuses a list the plan cannot cover", async () => {
    m.allowance = { monthlyLimit: 60, monthlyUsed: 60, packCredits: 1 };
    const res = await call(startAuditList, {
      text: "a.com\nb.com",
      confirmCount: 2,
    });
    expect(res.statusCode).toBe(402);
    expect(res.body.code).toBe("NOT_ENOUGH_AUDITS");
  });

  it("allows one running list per workspace", async () => {
    m.running = 1;
    const res = await call(startAuditList, { text: "a.com", confirmCount: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe("AUDIT_LIST_RUNNING");
  });

  it("starts a confirmed, covered list", async () => {
    const res = await call(startAuditList, {
      urls: ["a.com", "b.com"],
      confirmCount: 2,
      name: "Clients",
    });
    expect(res.statusCode).toBe(202);
    expect(m.created[0]).toMatchObject({
      workspaceId: WS,
      userId: "u1",
      urls: ["https://a.com/", "https://b.com/"],
      name: "Clients",
    });
    expect(m.started).toEqual(["L1"]);
  });
});
