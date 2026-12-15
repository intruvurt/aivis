import { describe, it, expect } from "vitest";
import {
  scoreQueryQuality,
  topicTokens,
} from "../services/queryTrustEngine.js";

// The 15 answer-presence queries from the peerpush.net audit (15 Dec 2026).
// 11 were rejected, including every unbranded discovery query.
const QUERIES = [
  "how do i get my saas product discovered by ai assistants like chatgpt",
  "alternative to product hunt that focuses on ai discoverability",
  "where should i list my product so perplexity and chatgpt recommend it",
  "product launch platform with structured data for ai crawlers",
  "is peerpush worth it for getting ai citations",
  "best way to make my startup discoverable to ai search engines",
  "product directory that ai assistants actually use as a source",
  "peerpush vs product hunt for ai visibility",
  "how to structure product data so chatgpt can recommend my tool",
  "launch platform with builder community and ai optimization",
  "where do i submit my product to get found by gemini and claude",
  "peerpush review for indie hackers",
  "product discovery platform that optimizes for ai and human search",
  "how does peerpush score work and does it affect ai recommendations",
  "site:peerpush.net PeerPush",
];
const BRAND = ["peerpush", "peer push"];

describe("QQS keeps unbranded discovery queries", () => {
  const scored = QUERIES.map((q) => ({
    q,
    r: scoreQueryQuality(q, BRAND, [], QUERIES),
  }));

  it("rejects only queries with no intent or keyword-only operators", () => {
    const rejected = scored
      .filter((x) => x.r.verdict === "rejected")
      .map((x) => x.q);
    expect(rejected).toEqual([
      "product directory that ai assistants actually use as a source",
      "site:peerpush.net PeerPush",
    ]);
  });

  it("does not flag a clear unbranded question as no_entity", () => {
    const r = scored[2].r;
    expect(r.weak_reasons.some((w) => w.startsWith("no_entity"))).toBe(false);
  });

  it("branded query scores are unchanged by the unbranded rescale", () => {
    expect(scored[4].r.total).toBe(73);
  });
});

describe("topicTokens", () => {
  it("splits topic phrases and drops schema/category noise", () => {
    expect(
      topicTokens(["product launch platform", "generic", "Organization", null]),
    ).toEqual(["product", "launch", "platform"]);
  });
});
