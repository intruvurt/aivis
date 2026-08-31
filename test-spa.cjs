const https = require("https");
const http = require("http");

function probe(url) {
  return new Promise((resolve) => {
    const mod = url.startsWith("https") ? https : http;
    const req = mod.get(
      url,
      { headers: { "User-Agent": "SPA-Probe/1.0" } },
      (res) => {
        resolve({
          status: res.statusCode,
          location: res.headers.location,
          cfCache: res.headers["cf-cache-status"],
          contentLength: res.headers["content-length"],
        });
        res.resume();
      },
    );
    req.on("error", (e) => resolve({ error: e.message }));
    req.setTimeout(8000, () => {
      req.destroy();
      resolve({ error: "timeout" });
    });
  });
}

(async () => {
  const routes = [
    "/",
    "/_redirects",
    "/scan",
    "/scan/",
    "/auth",
    "/auth/",
    "/app",
    "/app/",
    "/dashboard",
    "/dashboard/",
    "/pricing",
    "/pricing/",
    "/about-aivis",
    "/about-aivis/",
  ];
  for (const route of routes) {
    const result = await probe("https://aivis.biz" + route);
    const loc = result.location ? ` -> ${result.location}` : "";
    const cf = result.cfCache ? ` [${result.cfCache}]` : "";
    console.log(`[${result.status}]${cf} ${route}${loc}`);
  }
})();
