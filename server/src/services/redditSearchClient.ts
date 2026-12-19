/**
 * Reddit search for server-side features (Community thread discovery).
 *
 * Reddit blocks most unauthenticated `www.reddit.com/search.json` requests
 * coming from cloud hosts, so searches from production quietly returned
 * nothing. With app credentials we use Reddit's OAuth API instead
 * (application-only "client_credentials" grant, read-only search).
 *
 * Environment (Reddit app from https://www.reddit.com/prefs/apps, type "script" or "web"):
 *   REDDIT_CLIENT_ID      the app id shown under the app name
 *   REDDIT_CLIENT_SECRET  the app secret
 *   REDDIT_USER_AGENT     optional, e.g. "web:aivis:1.0 (by /u/yourname)"
 *
 * REDDIT_API_KEY is also accepted when it holds "client_id:client_secret".
 * Reddit has no single-value API key, so a value without ":" can't be used
 * and is reported as not configured in the server log.
 *
 * Never log credential values.
 */
import httpFetch from "../lib/httpClient.js";
import { getYouComApiKey, searchYouComApi } from "./webSearch.js";

export type RedditSearchFailure =
  "not_configured" | "auth_failed" | "blocked" | "rate_limited" | "unavailable";

/** Thrown when Reddit could not be searched at all (as opposed to "no matches"). */
export class RedditSearchError extends Error {
  public readonly kind: RedditSearchFailure;
  constructor(kind: RedditSearchFailure, detail: string) {
    super(`[redditSearch] ${kind}: ${detail}`);
    this.name = "RedditSearchError";
    this.kind = kind;
  }
}

/** Text safe to show users for each failure kind. */
export function redditSearchUserMessage(kind: RedditSearchFailure): string {
  switch (kind) {
    case "rate_limited":
      return "Reddit is limiting searches right now. Please try again in a minute.";
    case "not_configured":
      return "Reddit search is not available yet, so no search was run and no threads were added.";
    case "auth_failed":
    case "blocked":
      return "Reddit did not accept the search, so no threads were added. Please try again later.";
    default:
      return "Reddit did not respond, so no threads were added. Please try again in a few minutes.";
  }
}

export interface RedditPost {
  id: string;
  title: string;
  selftext: string;
  permalink: string;
  subreddit: string;
  num_comments: number;
  score: number;
  created_utc: number;
  /**
   * True when the post came from web search rather than Reddit's own listing.
   * Then num_comments and created_utc are unknown (set to 0), so callers must
   * not filter on them.
   */
  from_web_search?: boolean;
}

interface RedditCredentials {
  clientId: string;
  clientSecret: string;
}

const DEFAULT_USER_AGENT = "web:biz.aivis.community:1.0 (thread discovery)";

function userAgent(): string {
  return (process.env.REDDIT_USER_AGENT || "").trim() || DEFAULT_USER_AGENT;
}

let warnedUnusableApiKey = false;

export function readRedditCredentials(
  env: NodeJS.ProcessEnv = process.env,
): RedditCredentials | null {
  const clientId = (env.REDDIT_CLIENT_ID || "").trim();
  const clientSecret = (env.REDDIT_CLIENT_SECRET || "").trim();
  if (clientId && clientSecret) return { clientId, clientSecret };

  const combined = (env.REDDIT_API_KEY || "").trim();
  if (combined) {
    const idx = combined.indexOf(":");
    if (idx > 0 && idx < combined.length - 1) {
      return {
        clientId: combined.slice(0, idx).trim(),
        clientSecret: combined.slice(idx + 1).trim(),
      };
    }
    if (!warnedUnusableApiKey) {
      warnedUnusableApiKey = true;
      console.warn(
        '[redditSearch] REDDIT_API_KEY is set but is not in "client_id:client_secret" form. ' +
          "Set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET instead.",
      );
    }
  }
  return null;
}

/**
 * True when server-side Reddit search can run: either Reddit app credentials
 * are set, or the web search provider (You.com) is configured for a
 * reddit.com-restricted search.
 */
export function isRedditSearchConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (readRedditCredentials(env) !== null) return true;
  return getYouComApiKey().length > 0;
}

let cachedToken: { value: string; expiresAt: number } | null = null;

/** Test hook. */
export function __resetRedditTokenCache(): void {
  cachedToken = null;
  warnedUnusableApiKey = false;
}

async function getAppToken(creds: RedditCredentials): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000)
    return cachedToken.value;

  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString(
    "base64",
  );
  let resp;
  try {
    resp = await httpFetch("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": userAgent(),
      },
      body: "grant_type=client_credentials",
      timeoutMs: 10_000,
      attempts: 2,
    });
  } catch (err) {
    throw new RedditSearchError(
      "unavailable",
      `token request failed: ${String((err as Error)?.message || err)}`,
    );
  }
  if (resp.status === 401 || resp.status === 403) {
    throw new RedditSearchError(
      "auth_failed",
      `token request returned ${resp.status}; check REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET`,
    );
  }
  if (resp.status === 429)
    throw new RedditSearchError("rate_limited", "token request rate limited");
  if (!resp.ok)
    throw new RedditSearchError(
      "unavailable",
      `token request returned ${resp.status}`,
    );

  const body = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!body.access_token) {
    throw new RedditSearchError(
      "auth_failed",
      `token response had no access_token (${body.error || "no error field"})`,
    );
  }
  cachedToken = {
    value: body.access_token,
    expiresAt:
      Date.now() + Math.max(60, Number(body.expires_in) || 3600) * 1000,
  };
  return cachedToken.value;
}

/**
 * Search Reddit posts. Uses the OAuth API when credentials are configured,
 * otherwise a reddit.com-restricted web search (see searchRedditViaWeb).
 * Throws RedditSearchError when the search could not run; returns [] only
 * when Reddit answered with no matches.
 */
export async function searchRedditPosts(
  query: string,
  opts: {
    limit?: number;
    sort?: "relevance" | "new" | "top" | "comments";
    time?: "week" | "month" | "year" | "all";
  } = {},
): Promise<RedditPost[]> {
  const limit = Math.max(1, Math.min(100, opts.limit ?? 25));
  const creds = readRedditCredentials();
  if (!creds) {
    // Reddit no longer issues API credentials to new apps without manual approval,
    // and its public JSON endpoint is blocked from cloud hosts. Search through the
    // configured web search provider, restricted to reddit.com.
    if (!getYouComApiKey()) {
      throw new RedditSearchError(
        "not_configured",
        "no Reddit credentials and no web search key configured",
      );
    }
    return searchRedditViaWeb(query, limit);
  }

  const params = new URLSearchParams({
    q: query,
    sort: opts.sort ?? "relevance",
    t: opts.time ?? "year",
    limit: String(limit),
    type: "link",
    raw_json: "1",
  });
  const headers: Record<string, string> = { "User-Agent": userAgent() };
  headers.Authorization = `Bearer ${await getAppToken(creds)}`;
  const url = `https://oauth.reddit.com/search?${params.toString()}`;

  let resp;
  try {
    resp = await httpFetch(url, { headers, timeoutMs: 12_000, attempts: 2 });
  } catch (err) {
    throw new RedditSearchError(
      "unavailable",
      `search request failed: ${String((err as Error)?.message || err)}`,
    );
  }

  if (resp.status === 401) {
    // Token revoked or expired early: drop it so the next call fetches a new one.
    cachedToken = null;
    throw new RedditSearchError(
      "auth_failed",
      "search returned 401 with app token",
    );
  }
  if (resp.status === 403) {
    throw new RedditSearchError("blocked", `search returned ${resp.status}`);
  }
  if (resp.status === 429)
    throw new RedditSearchError("rate_limited", "search rate limited");
  if (!resp.ok)
    throw new RedditSearchError(
      "unavailable",
      `search returned ${resp.status}`,
    );

  const data = (await resp.json().catch(() => null)) as {
    data?: { children?: Array<{ data?: Record<string, unknown> }> };
  } | null;
  if (!data || typeof data !== "object" || !data.data) {
    // Reddit serves an HTML block page with 200 to some hosts.
    throw new RedditSearchError(
      "unavailable",
      "search response was not Reddit JSON",
    );
  }

  const posts: RedditPost[] = [];
  for (const child of data.data.children ?? []) {
    const p = child?.data;
    if (!p || !p.permalink) continue;
    posts.push({
      id: String(p.id ?? ""),
      title: String(p.title ?? ""),
      selftext: String(p.selftext ?? ""),
      permalink: String(p.permalink),
      subreddit: String(p.subreddit ?? ""),
      num_comments: Number(p.num_comments ?? 0),
      score: Number(p.score ?? 0),
      created_utc: Number(p.created_utc ?? 0),
    });
  }
  return posts;
}

const REDDIT_POST_URL =
  /^https?:\/\/(?:www\.|old\.)?reddit\.com(\/r\/[^/?#]+\/comments\/[^/?#]+\/[^?#]*)/i;

/**
 * Reddit posts found through the web search provider. Only links to reddit.com
 * post pages are kept. Comment counts and post ages are not in the search
 * result, so they are reported as unknown (0) and flagged with from_web_search.
 */
export async function searchRedditViaWeb(
  query: string,
  limit: number,
): Promise<RedditPost[]> {
  const results = await searchYouComApi(
    `site:reddit.com ${query}`,
    Math.min(Math.max(limit, 1), 20),
  );
  const posts: RedditPost[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    const match = REDDIT_POST_URL.exec(r.href || "");
    if (!match) continue;
    const permalink = match[1].endsWith("/") ? match[1] : `${match[1]}/`;
    if (seen.has(permalink)) continue;
    seen.add(permalink);
    const subreddit = permalink.split("/")[2] ?? "";
    const idMatch = permalink.match(/\/comments\/([^/]+)\//);
    posts.push({
      id: idMatch?.[1] ?? "",
      title: String(r.title || "")
        .replace(/\s+:\s+r\/[^:]+$/i, "")
        .trim(),
      selftext: String(r.snippet || ""),
      permalink,
      subreddit,
      num_comments: 0,
      score: 0,
      created_utc: 0,
      from_web_search: true,
    });
  }
  return posts;
}
