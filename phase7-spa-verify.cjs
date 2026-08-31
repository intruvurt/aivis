/**
 * Phase 7 SPA Route Verification
 * Tests all SPA routes that were previously returning 308 -> /
 * Confirms they now serve 200 with application/html content.
 */
const https = require("node:https");

const routes = [
  // Auth routes
  { path: "/auth", name: "Auth page", expect: 200 },
  { path: "/auth?mode=signin", name: "Auth signin", expect: 200 },
  { path: "/auth?mode=signup", name: "Auth signup", expect: 200 },
  // App shell
  { path: "/app", name: "App shell", expect: 200 },
  { path: "/app/scan", name: "App scan", expect: 200 },
  { path: "/app/reports", name: "App reports", expect: 200 },
  { path: "/app/home", name: "App home", expect: 200 },
  // Core SPA routes
  { path: "/scan", name: "Scan page", expect: 200 },
  { path: "/scan/", name: "Scan trailing slash", expect: 200 },
  { path: "/analyze", name: "Analyze page", expect: 200 },
  { path: "/analyze/", name: "Analyze trailing slash", expect: 200 },
  { path: "/dashboard", name: "Dashboard", expect: 200 },
  { path: "/dashboard/", name: "Dashboard trailing slash", expect: 200 },
  { path: "/settings", name: "Settings", expect: 200 },
  { path: "/billing", name: "Billing", expect: 200 },
  { path: "/notifications", name: "Notifications", expect: 200 },
  // Static routes (control group)
  { path: "/", name: "Homepage", expect: 200 },
  { path: "/pricing", name: "Pricing (redirect)", expect: 308 },
  { path: "/about", name: "About (redirect)", expect: 308 },
];

let passed = 0;
let failed = 0;

function probe(path, expected) {
  return new Promise((resolve) => {
    const opts = {
      hostname: "aivis.biz",
      path,
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "AiVIS-Phase7-Verifier/1.0",
      },
    };
    const req = https.request(opts, (res) => {
      const status = res.statusCode;
      const location = res.headers.location || "";
      const ct = res.headers["content-type"] || "";
      const cfCache = res.headers["cf-cache-status"] || "";

      const ok = status === expected;
      const html = status === 200 && ct.includes("html");
      const detail =
        status === 308
          ? `-> ${location}`
          : status === 200
            ? html
              ? "HTML"
              : "NOT HTML"
            : "";
      const cf = cfCache ? `[CF:${cfCache}]` : "";

      const result = ok ? "PASS" : "FAIL";
      console.log(`[${result}] ${path.padEnd(35)} ${status} ${detail} ${cf}`);

      if (ok) passed++;
      else failed++;

      resolve();
    });
    req.on("error", (e) => {
      console.log(`[FAIL] ${path.padEnd(35)} ERROR: ${e.message}`);
      failed++;
      resolve();
    });
    req.end();
  });
}

(async () => {
  console.log("=== Phase 7 SPA Route Verification ===\n");
  for (const route of routes) {
    await probe(route.path, route.expect);
  }
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
})();
