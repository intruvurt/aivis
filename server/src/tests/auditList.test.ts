import { describe, it, expect, vi, beforeEach } from "vitest";

// In-memory stand-in for the two audit-list tables.
const db = vi.hoisted(() => ({ list: null as any, items: [] as any[] }));
vi.mock("../services/siteCrawl/auditListDb.js", () => ({
  getAuditListById: vi.fn(async () => (db.list ? { ...db.list } : null)),
  nextAuditListItem: vi.fn(async () => {
    const auditing = db.items.find((i) => i.status === "auditing");
    return auditing
      ? { ...auditing }
      : db.items.find((i) => i.status === "waiting")
        ? { ...db.items.find((i) => i.status === "waiting") }
        : null;
  }),
  updateAuditListItem: vi.fn(async (id: string, patch: any) =>
    Object.assign(
      db.items.find((i) => i.id === id),
      patch,
    ),
  ),
  markRemainingNotRun: vi.fn(async (_l: string, reason: string) => {
    for (const i of db.items)
      if (i.status === "waiting")
        Object.assign(i, { status: "not_run", error: reason });
  }),
  finishAuditList: vi.fn(
    async (_l: string, status: string, reason: string | null = null) => {
      if (db.list.status === "running")
        Object.assign(db.list, { status, stop_reason: reason });
    },
  ),
  touchAuditList: vi.fn(async () => undefined),
  listRunningAuditListIds: vi.fn(async () =>
    db.list?.status === "running" ? [db.list.id] : [],
  ),
  getAuditScore: vi.fn(async () => 71),
}));

import {
  runAuditList,
  cancelAuditList,
  OUT_OF_AUDITS_REASON,
  type AuditListDeps,
} from "../services/siteCrawl/auditListWorker.js";
import {
  parseUrlList,
  estimateAuditListCost,
  MAX_AUDIT_LIST_URLS,
} from "../services/siteCrawl/auditListPolicy.js";

function seed(urls: string[]) {
  db.list = {
    id: "L1",
    user_id: "u1",
    workspace_id: "w1",
    tier: "signal",
    status: "running",
  };
  db.items = urls.map((url, n) => ({
    id: `i${n + 1}`,
    position: n + 1,
    url,
    status: "waiting",
    charged_at: null,
    audit_id: null,
    started_at: null,
  }));
}

function deps(over: Partial<AuditListDeps> = {}) {
  const jobs = new Map<string, string>();
  const order: string[] = [];
  const d: AuditListDeps & { order: string[]; charges: string[] } = {
    order,
    charges: [],
    validate: vi.fn(async (url: string) =>
      url.includes("bad")
        ? { valid: false, error: "Private address" }
        : { valid: true, url },
    ),
    charge: vi.fn(async ({ traceId }) => {
      d.charges.push(traceId);
      return { viaPackCredits: false };
    }),
    enqueue: vi.fn(async ({ url, itemId }) => {
      order.push(`enqueue:${url}`);
      // Only one audit may be in flight at a time.
      expect([...jobs.values()].filter((s) => s !== "completed")).toHaveLength(
        0,
      );
      jobs.set(`job-${itemId}`, "running");
      return `job-${itemId}`;
    }),
    getJob: vi.fn(async (id: string) => {
      const state = jobs.get(id);
      if (!state) return null;
      jobs.set(id, "completed"); // finishes on the next check
      return { state };
    }),
    sleep: async () => undefined,
    refund: vi.fn(async () => true),
    refund: vi.fn(async () => true),
    ...over,
  } as any;
  return d;
}

describe("URL list parsing", () => {
  it("normalises, drops duplicates, headers and junk, and caps the list", () => {
    const out = parseUrlList(
      'url\nexample.com/a\nhttps://example.com/a/\n"https://b.org/x",\nftp://c.com\nnot a url\n\n',
    );
    expect(out.urls).toEqual(["https://example.com/a", "https://b.org/x"]);
    expect(out.duplicates).toBe(1);
    expect(out.invalid).toEqual(["ftp://c.com", "not a url"]);
    const many = parseUrlList(
      Array.from({ length: MAX_AUDIT_LIST_URLS + 3 }, (_, n) => `site${n}.com`),
    );
    expect(many.urls).toHaveLength(MAX_AUDIT_LIST_URLS);
    expect(many.overLimit).toBe(3);
  });

  it("prices one audit per URL: monthly audits first, then pack credits", () => {
    expect(
      estimateAuditListCost(10, {
        monthlyLimit: 60,
        monthlyUsed: 55,
        packCredits: 3,
      }),
    ).toMatchObject({
      fromMonthly: 5,
      fromPackCredits: 3,
      notCovered: 2,
      monthlyRemaining: 5,
    });
    expect(
      estimateAuditListCost(10, {
        monthlyLimit: -1,
        monthlyUsed: 0,
        packCredits: 0,
      }).notCovered,
    ).toBe(0);
  });
});

describe("URL-list audit run", () => {
  beforeEach(() => vi.clearAllMocks());

  it("audits each URL one at a time, charging once per URL, and skips bad addresses without charging", async () => {
    seed(["https://a.com/", "https://bad.local/", "https://c.com/"]);
    const d = deps();
    await runAuditList("L1", d);
    expect(d.order).toEqual([
      "enqueue:https://a.com/",
      "enqueue:https://c.com/",
    ]);
    expect(d.charges).toEqual(["auditlist:i1", "auditlist:i3"]);
    expect(db.items.map((i) => i.status)).toEqual([
      "completed",
      "failed",
      "completed",
    ]);
    expect(db.items[0].score).toBe(71);
    expect(db.list.status).toBe("completed");
  });

  it("stops when the plan runs out and leaves the rest unrun and uncharged", async () => {
    seed(["https://a.com/", "https://b.com/", "https://c.com/"]);
    let calls = 0;
    const d = deps({
      charge: vi.fn(async () => {
        if (++calls > 1)
          throw Object.assign(new Error("quota"), {
            code: "USAGE_LIMIT_REACHED",
          });
        return { viaPackCredits: true };
      }),
    });
    await runAuditList("L1", d);
    expect(db.items.map((i) => i.status)).toEqual([
      "completed",
      "not_run",
      "not_run",
    ]);
    expect(db.items[1].error).toBe(OUT_OF_AUDITS_REASON);
    expect(db.items[0].charged_via).toBe("pack_credit");
    expect(db.list.status).toBe("stopped");
  });

  it("does not charge again when resuming an item that was already charged", async () => {
    seed(["https://a.com/"]);
    db.items[0].charged_at = "2026-12-18T00:00:00Z";
    const d = deps();
    await runAuditList("L1", d);
    expect(d.charge).not.toHaveBeenCalled();
    expect(db.items[0].status).toBe("completed");
  });

  it("records a failed audit and moves on", async () => {
    seed(["https://a.com/", "https://b.com/"]);
    const d = deps({
      enqueue: vi.fn(async ({ itemId }: any) => `job-${itemId}`),
      getJob: vi.fn(async (id: string) =>
        id === "job-i1"
          ? { state: "failed", error: "Site timed out" }
          : { state: "completed" },
      ),
    });
    await runAuditList("L1", d);
    expect(db.items[0]).toMatchObject({
      status: "failed",
      error: "Site timed out. The audit it used has been returned.",
    });
    expect(db.items[1].status).toBe("completed");
  });

  it("gives back the audit a failed page used, and says so", async () => {
    seed(["https://a.com/"]);
    const d = deps({
      charge: vi.fn(async () => ({ viaPackCredits: true })),
      enqueue: vi.fn(async ({ itemId, charge }: any) => {
        expect(charge).toMatchObject({ via: "pack_credit" });
        return `job-${itemId}`;
      }),
      getJob: vi.fn(async () => ({ state: "dead", error: "Site timed out" })),
    });
    await runAuditList("L1", d);
    expect(d.refund).toHaveBeenCalledTimes(1);
    expect(d.refund).toHaveBeenCalledWith(
      expect.objectContaining({
        auditId: "job-i1",
        userId: "u1",
        charge: expect.objectContaining({ via: "pack_credit" }),
      }),
    );
    expect(db.items[0].error).toBe(
      "Site timed out. The audit it used has been returned.",
    );
  });

  it("does not refund a page that was never charged", async () => {
    seed(["https://bad.local/"]);
    const d = deps();
    await runAuditList("L1", d);
    expect(d.refund).not.toHaveBeenCalled();
  });

  it("cancelling marks unstarted pages as not run", async () => {
    seed(["https://a.com/", "https://b.com/"]);
    await cancelAuditList("L1");
    expect(db.items.every((i) => i.status === "not_run")).toBe(true);
    expect(db.list.status).toBe("cancelled");
    const d = deps();
    await runAuditList("L1", d);
    expect(d.enqueue).not.toHaveBeenCalled();
  });
});
