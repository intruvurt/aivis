import { describe, it, expect } from "vitest";
import {
  evaluateRules,
  RULE_GAP_TITLES,
} from "../services/audit/ruleEngine.js";

describe("failed rules are phrased as gaps", () => {
  // With no evidence most rules fail, which exercises every gap title.
  const results = evaluateRules([], 1);

  it("every rule has a gap title", () => {
    for (const r of results)
      expect(RULE_GAP_TITLES[r.ruleId], r.ruleId).toBeTruthy();
  });

  it("a failed robots.txt rule does not read like an achievement", () => {
    const c01 = results.find((r) => r.ruleId === "C01");
    expect(c01?.passed).toBe(false);
    expect(c01?.gapTitle).toBe("robots.txt could not be fetched");
  });

  it("passed rules carry no gap title", () => {
    for (const r of results.filter((x) => x.passed))
      expect(r.gapTitle).toBeUndefined();
  });
});
