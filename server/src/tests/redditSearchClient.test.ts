import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
vi.mock("../lib/httpClient.js", () => ({
  default: (...args: unknown[]) => fetchMock(...args),
}));

const youComMock = vi.fn();
const youComKey = { value: "ydc-test" };
vi.mock("../services/webSearch.js", () => ({
  getYouComApiKey: () => youComKey.value,
  searchYouComApi: (...args: unknown[]) => youComMock(...args),
}));

import {
  RedditSearchError,
  __resetRedditTokenCache,
  readRedditCredentials,
  redditSearchUserMessage,
  searchRedditPosts,
} from "../services/redditSearchClient.js";

function json(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const listing = {
  data: {
    children: [
      {
        data: {
          id: "a1",
          title: "How do LLMs pick citations?",
          selftext: "q",
          permalink: "/r/seo/comments/a1/x/",
          subreddit: "seo",
          num_comments: 12,
          score: 30,
          created_utc: 1_700_000_000,
        },
      },
    ],
  },
};

describe("redditSearchClient", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    youComMock.mockReset();
    youComKey.value = "ydc-test";
    __resetRedditTokenCache();
    delete process.env.REDDIT_CLIENT_ID;
    delete process.env.REDDIT_CLIENT_SECRET;
    delete process.env.REDDIT_API_KEY;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads client id and secret, or a combined REDDIT_API_KEY", () => {
    expect(
      readRedditCredentials({
        REDDIT_CLIENT_ID: "id",
        REDDIT_CLIENT_SECRET: "sec",
      } as any),
    ).toEqual({ clientId: "id", clientSecret: "sec" });
    expect(readRedditCredentials({ REDDIT_API_KEY: "id:sec" } as any)).toEqual({
      clientId: "id",
      clientSecret: "sec",
    });
  });

  it("ignores a REDDIT_API_KEY that is not id:secret, without logging the value", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      readRedditCredentials({ REDDIT_API_KEY: "onlyonevalue" } as any),
    ).toBeNull();
    expect(warn.mock.calls.flat().join(" ")).not.toContain("onlyonevalue");
  });

  it("uses the OAuth API with an app token when credentials are set", async () => {
    process.env.REDDIT_CLIENT_ID = "id";
    process.env.REDDIT_CLIENT_SECRET = "sec";
    fetchMock
      .mockResolvedValueOnce(
        json(200, { access_token: "tok", expires_in: 3600 }),
      )
      .mockResolvedValueOnce(json(200, listing))
      .mockResolvedValueOnce(json(200, listing));

    const posts = await searchRedditPosts("llm citations");
    expect(posts).toHaveLength(1);
    expect(posts[0].permalink).toBe("/r/seo/comments/a1/x/");
    expect(posts[0].from_web_search).toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://www.reddit.com/api/v1/access_token",
    );
    expect(fetchMock.mock.calls[1][0]).toMatch(
      /^https:\/\/oauth\.reddit\.com\/search\?/,
    );
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer tok");

    await searchRedditPosts("ai visibility");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(youComMock).not.toHaveBeenCalled();
  });

  it("throws auth_failed when Reddit rejects the credentials", async () => {
    process.env.REDDIT_CLIENT_ID = "id";
    process.env.REDDIT_CLIENT_SECRET = "bad";
    fetchMock.mockResolvedValueOnce(json(401, { error: "invalid_grant" }));
    await expect(searchRedditPosts("x")).rejects.toMatchObject({
      kind: "auth_failed",
    });
  });

  it("without Reddit credentials, searches reddit.com through the web search provider", async () => {
    youComMock.mockResolvedValueOnce([
      {
        title: "Best AI visibility tool : r/SEO",
        snippet: "Looking for recs",
        href: "https://www.reddit.com/r/SEO/comments/abc123/best_ai_visibility_tool/?utm=x",
      },
      {
        title: "Not a post",
        snippet: "",
        href: "https://www.reddit.com/r/SEO/",
      },
      { title: "Off site", snippet: "", href: "https://example.com/post" },
      {
        title: "Duplicate",
        snippet: "",
        href: "https://old.reddit.com/r/SEO/comments/abc123/best_ai_visibility_tool/",
      },
    ]);
    const posts = await searchRedditPosts("ai visibility", { limit: 10 });
    expect(youComMock).toHaveBeenCalledWith(
      "site:reddit.com ai visibility",
      10,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(posts).toEqual([
      {
        id: "abc123",
        title: "Best AI visibility tool",
        selftext: "Looking for recs",
        permalink: "/r/SEO/comments/abc123/best_ai_visibility_tool/",
        subreddit: "SEO",
        num_comments: 0,
        score: 0,
        created_utc: 0,
        from_web_search: true,
      },
    ]);
  });

  it("reports not_configured when there is no Reddit credential and no web search key", async () => {
    youComKey.value = "";
    const err = await searchRedditPosts("x").catch((e) => e);
    expect(err).toBeInstanceOf(RedditSearchError);
    expect(err.kind).toBe("not_configured");
    expect(youComMock).not.toHaveBeenCalled();
  });

  it("returns an empty list when the web search finds no Reddit posts", async () => {
    youComMock.mockResolvedValueOnce([]);
    await expect(searchRedditPosts("nothing matches this")).resolves.toEqual(
      [],
    );
  });

  it("flags rate limiting from the Reddit API", async () => {
    process.env.REDDIT_CLIENT_ID = "id";
    process.env.REDDIT_CLIENT_SECRET = "sec";
    fetchMock
      .mockResolvedValueOnce(
        json(200, { access_token: "tok", expires_in: 3600 }),
      )
      .mockResolvedValueOnce(json(429, {}));
    await expect(searchRedditPosts("x")).rejects.toMatchObject({
      kind: "rate_limited",
    });
  });

  it("user messages contain no setup wording", () => {
    for (const k of [
      "not_configured",
      "auth_failed",
      "blocked",
      "rate_limited",
      "unavailable",
    ] as const) {
      expect(redditSearchUserMessage(k)).not.toMatch(
        /REDDIT_|env|client_id|secret|OAuth|API|search provider/i,
      );
    }
  });
});
