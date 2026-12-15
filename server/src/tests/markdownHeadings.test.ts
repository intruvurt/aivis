import { describe, it, expect } from "vitest";
import { headingsFromMarkdown } from "../services/scraper.js";

describe("headingsFromMarkdown (Geekflare markdown captures)", () => {
  it("reads # and ## headings and strips markdown marks", () => {
    const md =
      "# **AiVIS** Cite Ledger\n\nText\n\n## How it [works]\n### skipped\n## Pricing ##";
    const out = headingsFromMarkdown(md);
    expect(out.title).toBe("AiVIS Cite Ledger");
    expect(out.h1).toEqual(["AiVIS Cite Ledger"]);
    expect(out.h2).toEqual(["How it works", "Pricing"]);
  });

  it("returns empty when there are no headings", () => {
    const out = headingsFromMarkdown("plain text only");
    expect(out.h1).toEqual([]);
    expect(out.h2).toEqual([]);
  });
});
