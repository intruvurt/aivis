/**
 * Phase 7 - Map which routes redirect and how
 */
const https = require("node:https");

async function probe(path) {
  return new Promise((resolve) => {
    const opts = {
      hostname: "aivis.biz",
      path,
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml,*/*",
        "User-Agent": "AiVIS-MapProbe/1.0",
      },
    };
    const req = https.request(opts, (res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        const status = res.statusCode;
        const location = res.headers.location || "";
        const cfCache = res.headers["cf-cache-status"] || "";
        const hasBody = body.length > 0;
        resolve({ status, location, cfCache, bodyLen: body.length });
      });
    });
    req.on("error", (e) => {
      resolve({ status: 0, location: "", cfCache: "", bodyLen: 0 });
    });
    req.end();
  });
}

(async () => {
  const routes = [
    "/_redirects",
    "/about-aivis",
    "/about/",
    "/pricing",
    "/pricing/",
    "/scan",
    "/scan/",
    "/app",
    "/auth",
    "/dashboard",
    "/settings",
    "/404",
    "/index.html",
    "/auth/",
    "/dashboard/",
  ];

  console.log("=== Route Mapping ===\n");
  for (const route of routes) {
    const r = await probe(route);
    const arrow = r.status >= 300 && r.status < 400 ? ` -> ${r.location}` : "";
    console.log(
      `[${r.status}] ${route}${arrow} [CF:${r.cfCache || "NONE"}]${r.bodyLen > 0 ? ` (${r.bodyLen}b)` : ""}`,
    );
  }
})();
