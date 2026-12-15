import { describe, it, expect } from "vitest";
import {
  liveChecksFromResult,
  liveCheckSentence,
} from "../services/publicReportLinks.js";
import { retryAfterMs } from "../services/geekflareService.js";

describe("share text live checks (peerpush.net 15 Dec 2026)", () => {
  const reusedProbe = {
    reused: true,
    answers_judged: 12,
    answers_mentioning: 10,
    measured_at: "2026-12-15T20:57:00.000Z",
  };

  it("prefers this run's answer presence over a reused probe", () => {
    const out = liveChecksFromResult({
      answer_presence: { queries_tested: 15, mentions_found: 5 },
      citation_measurement: reusedProbe,
    });
    expect(out.liveChecks).toEqual({ tested: 15, mentioned: 5 });
  });

  it("says pending instead of quoting a reused probe while answer presence runs", () => {
    const out = liveChecksFromResult({
      answer_presence_status: "pending",
      citation_measurement: reusedProbe,
    });
    expect(out.liveChecks).toBeUndefined();
    expect(out.liveChecksPending).toBe(true);
  });

  it("labels a reused probe with its date", () => {
    const out = liveChecksFromResult({ citation_measurement: reusedProbe });
    expect(out.liveChecks?.reusedFrom).toBe("2026-12-15");
    const text = liveCheckSentence({
      entityName: "peerpush.net",
      score: 78,
      liveChecks: out.liveChecks,
    } as any);
    expect(text).toContain("earlier live check (2026-12-15)");
    expect(text).toContain("10 of 12");
  });

  it("uses a fresh probe from this run without a label", () => {
    const out = liveChecksFromResult({
      citation_measurement: { answers_judged: 8, answers_mentioning: 6 },
    });
    expect(out.liveChecks).toEqual({ tested: 8, mentioned: 6 });
  });
});

describe("Geekflare Retry-After", () => {
  it("caps and defaults the wait", () => {
    expect(retryAfterMs("1")).toBe(1000);
    expect(retryAfterMs("60")).toBe(3000);
    expect(retryAfterMs(null)).toBe(1500);
    expect(retryAfterMs("soon")).toBe(1500);
  });
});
