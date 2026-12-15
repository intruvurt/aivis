import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || "test-key";
});

const post = vi.hoisted(() => vi.fn());
vi.mock("axios", () => ({ default: { post }, post }));

import { openrouterPrompt } from "../config/aiProviders.js";

function body(content: string, finish: string, reasoningTokens = 0) {
  return {
    status: 200,
    data: JSON.stringify({
      choices: [{ message: { content }, finish_reason: finish }],
      usage: {
        completion_tokens: 700,
        completion_tokens_details: { reasoning_tokens: reasoningTokens },
      },
    }),
  };
}

describe("reasoning used the whole max_tokens (z-ai/glm-5.2, peerpush.net 15 Dec 2026)", () => {
  it("retries once with a larger budget and returns the answer", async () => {
    post.mockReset();
    post
      .mockResolvedValueOnce(body("", "length", 700))
      .mockResolvedValueOnce(body("PeerPush is a launch site.", "stop"));
    const out = await openrouterPrompt(
      "Q",
      {},
      0,
      "z-ai/glm-5.2",
      700,
      undefined,
      0,
      "text",
    );
    expect(String(out)).toContain("PeerPush");
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1].max_tokens).toBe(4000);
  });

  it("does not retry a non-reasoning model", async () => {
    post.mockReset();
    post.mockResolvedValueOnce(body("", "length"));
    await expect(
      openrouterPrompt(
        "Q",
        {},
        0,
        "meta-llama/llama-4",
        700,
        undefined,
        0,
        "text",
      ),
    ).rejects.toThrow(/reasoning|empty/);
    expect(post).toHaveBeenCalledTimes(1);
  });
});
