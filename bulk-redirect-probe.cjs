"use strict";
const https = require("https");

const tests = [
  // Test 1: Direct access to index.html (bypasses _redirects)
  "/scan/index.html",
  "/app/index.html",
  "/pricing/index.html",
  // Test 2: Try with trailing slash on a route with pre-rendered index.html
  "/scan/",
  "/analyze/",
  // Test 3: Exact path without redirect (trailing slash variant)
  "/auth",
  // Test 4: API routes should work
  "/api/health",
  // Test 5: www redirect
  "/www-scan-test",
];

let i = 0;
function probe() {
  if (i >= tests.length) return;
  const p = tests[i++];
  const req = https.request(
    {
      host: "aivis.biz",
      path: p,
      method: "HEAD",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "text/html",
      },
    },
    (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => {
        const loc = res.headers.location || "";
        console.log(
          p +
            " -> " +
            res.statusCode +
            " | Location: " +
            loc +
            " | Cache: " +
            (res.headers["cf-cache-status"] || "(none)") +
            " | CL: " +
            (res.headers["content-length"] || body.length),
        );
        probe();
      });
    },
  );
  req.on("error", (e) => {
    console.log(p + " ERR: " + e.message);
    probe();
  });
  req.setTimeout(10000, () => {
    req.destroy();
    console.log(p + " TIMEOUT");
    probe();
  });
  req.end();
}

probe();
