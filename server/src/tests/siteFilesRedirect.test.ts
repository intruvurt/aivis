import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/urlSafety.js", async (orig) => {
  const real = await orig<typeof import("../lib/urlSafety.js")>();
  return {
    ...real,
    // No DNS in tests: treat any host except "internal" as public.
    normalizeAndResolvePublicHttpUrl: async (raw: string) => {
      const u = new URL(raw);
      return u.hostname.includes("internal")
        ? { ok: false as const, error: "private" }
        : { ok: true as const, url: u.toString(), hostname: u.hostname };
    },
  };
});

import { resolveFinalPageUrl } from "../services/scraper.js";

function redirect(to: string) {
  return new Response(null, { status: 301, headers: { location: to } });
}

afterEach(() => vi.unstubAllGlobals());

describe("site files follow the page redirect (peerpush.net -> peerpush.com)", () => {
  it("resolves a cross-site 301 to the final origin", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.startsWith("https://peerpush.net")
        ? redirect("https://peerpush.com/")
        : new Response("ok", { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await resolveFinalPageUrl(new URL("https://peerpush.net/"));
    expect(out.origin).toBe("https://peerpush.com");
  });

  it("does not follow a redirect to a private host", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => redirect("http://db.internal/")),
    );
    const out = await resolveFinalPageUrl(new URL("https://example.org/"));
    expect(out.origin).toBe("https://example.org");
  });

  it("keeps the requested URL when the fetch fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network");
      }),
    );
    const out = await resolveFinalPageUrl(new URL("https://example.org/a"));
    expect(out.href).toBe("https://example.org/a");
  });
});
