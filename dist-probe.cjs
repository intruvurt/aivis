"use strict";
const https = require("https");

// Test: do static files that are NOT in _redirects work?
// If they do, it means Cloudflare IS serving from the dist
// If they don't, Cloudflare is NOT using this dist
const paths = [
  // Static assets that should work
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  // Pre-rendered HTML pages (trailing slash) - WORK
  "/pricing/",
  "/about/",
  // Pre-rendered HTML pages (no trailing slash) - WORK
  "/pricing",
  "/about",
  // SPA routes with pre-rendered index.html but redirect to /
  "/scan",
  "/scan/",
  "/analyze",
  "/analyze/",
  "/dashboard/",
  // Routes that should be handled by _redirects
  "/auth",
  "/auth/",
  // Test a route that would be 404 without _redirects
  "/some-random-nonexistent-page",
];

let i = 0;
function probe() {
  if (i >= paths.length) return;
  const p = paths[i++];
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
        const cl = res.headers["content-length"] || body.length;
        console.log(p + "|" + res.statusCode + "|" + loc + "|" + cl);
        probe();
      });
    },
  );
  req.on("error", (e) => {
    console.log(p + "|ERR|" + e.message);
    probe();
  });
  req.setTimeout(10000, () => {
    req.destroy();
    console.log(p + "|TIMEOUT");
    probe();
  });
  req.end();
}

probe();
