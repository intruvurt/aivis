import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import {
  buildEntityConsole,
  classifyAnswer,
  extractCitations,
} from "../services/entityConsoleService.js";

const queryMock = vi.fn();
vi.mock("../services/postgresql.js", () => ({
  getPool: () => ({ query: queryMock }),
}));

const { getEntityConsoleHandler } =
  await import("../controllers/entityConsole.controller.js");

function test(
  id: string,
  url: string,
  citations: any[],
  extra: Partial<any> = {},
) {
  return {
    id,
    url,
    status: "completed",
    summary: { mention_rate: 50, mention_rate_status: "measured" },
    results: { citations },
    created_at: "2026-12-10T10:00:00Z",
    completed_at: "2026-12-10T10:05:00Z",
    ...extra,
  };
}

const row = (
  query: string,
  platform: string,
  mentioned: boolean,
  extra: Partial<any> = {},
) => ({
  query,
  platform,
  mentioned,
  position: mentioned ? 2 : 0,
  excerpt: "x",
  competitors_mentioned: [],
  ...extra,
});

describe("entity console roll-up", () => {
  it("returns an empty console when no tests exist (nothing simulated)", () => {
    const c = buildEntityConsole([], [], null);
    expect(c.selectedUrl).toBeNull();
    expect(c.answers).toHaveLength(0);
    expect(c.totals.mentionRate).toBeNull();
    expect(c.totals.answersChecked).toBe(0);
  });

  it("computes mention, link, position and share of voice from stored answers", () => {
    const c = buildEntityConsole(
      [
        test("t1", "https://acme.com", [
          row("best crm", "chatgpt", true, {
            citation_urls: ["https://www.acme.com/pricing"],
            competitors_mentioned: ["Rival"],
          }),
          row("best crm", "claude", false, {
            competitors_mentioned: ["Rival", "Other"],
          }),
          row("crm for agencies", "chatgpt", false),
          row("crm for agencies", "perplexity", false, {
            measurement_status: "provider_error",
          }),
        ]),
      ],
      [],
      null,
    );
    expect(c.selectedUrl).toBe("https://acme.com");
    expect(c.totals.answersChecked).toBe(3);
    expect(c.totals.answersNotChecked).toBe(1);
    expect(c.totals.mentioned).toBe(1);
    expect(c.totals.linked).toBe(1);
    expect(c.totals.mentionRate).toBe(33.3);
    expect(c.totals.avgPosition).toBe(2);
    // 1 own mention vs 3 competitor mentions
    expect(c.totals.shareOfVoice).toBe(25);
    expect(c.competitors[0]).toEqual({ name: "Rival", mentions: 2 });
    expect(c.missedQueries.map((q) => q.query)).toEqual(["crm for agencies"]);
    expect(c.engines.find((e) => e.engine === "chatgpt")?.mentionRate).toBe(50);
  });

  it('never counts provider errors as "not mentioned"', () => {
    expect(
      classifyAnswer(
        { mentioned: false, measurement_status: "suppressed" },
        "a.com",
      ),
    ).toBe("not_checked");
    expect(classifyAnswer({ mentioned: false }, "a.com")).toBe("not_mentioned");
  });

  it("does not treat a lookalike domain as a link to the site", () => {
    expect(
      classifyAnswer(
        { mentioned: true, citation_urls: ["https://notacme.com"] },
        "acme.com",
      ),
    ).toBe("mentioned");
    expect(
      classifyAnswer(
        { mentioned: true, citation_urls: ["https://blog.acme.com/x"] },
        "acme.com",
      ),
    ).toBe("linked");
  });

  it("only uses tests for the selected site and ignores an unknown url filter", () => {
    const tests = [
      test("t2", "https://b.com", [row("q", "claude", true)]),
      test("t1", "https://a.com", [row("q", "claude", false)]),
    ];
    expect(
      buildEntityConsole(tests, [], "https://a.com").totals.mentioned,
    ).toBe(0);
    expect(buildEntityConsole(tests, [], "https://evil.com").selectedUrl).toBe(
      "https://b.com",
    );
  });

  it("reads legacy flat result arrays and tolerates bad JSON", () => {
    expect(extractCitations([row("q", "claude", true)])).toHaveLength(1);
    expect(extractCitations("{not json")).toEqual([]);
  });

  it("flags a running test so the page can refresh", () => {
    const c = buildEntityConsole(
      [
        test("t1", "https://a.com", [], {
          status: "running",
          completed_at: null,
        }),
      ],
      [],
      null,
    );
    expect(c.running).toBe(true);
    expect(c.totals.testsIncluded).toBe(0);
  });
});

describe("GET /api/citations/console handler", () => {
  beforeEach(() => queryMock.mockReset());

  function app(user: any, workspace: any) {
    const a = express();
    a.use((req: any, _res, next) => {
      req.user = user;
      req.workspace = workspace;
      next();
    });
    a.get("/console", getEntityConsoleHandler);
    return a;
  }

  it("rejects unauthenticated calls", async () => {
    const res = await request(app(undefined, undefined)).get("/console");
    expect(res.status).toBe(401);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("scopes the query to the caller and active workspace", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app({ id: "u1" }, { id: "ws1" })).get(
      "/console?url=https://a.com&window=999",
    );
    expect(res.status).toBe(200);
    expect(queryMock.mock.calls[0][0]).toMatch(
      /user_id = \$1 AND workspace_id IS NOT DISTINCT FROM \$2/,
    );
    expect(queryMock.mock.calls[0][1]).toEqual(["u1", "ws1", 60]);
    expect(res.body.console.selectedUrl).toBeNull();
  });

  it("returns a plain error when the database fails", async () => {
    queryMock.mockRejectedValueOnce(new Error("db down"));
    const res = await request(app({ id: "u1" }, null)).get("/console");
    expect(res.status).toBe(500);
    expect(res.body.error).not.toMatch(/db down/);
  });
});
