"use strict";
const https = require("https");
const http = require("http");

function probe(url, host, useHttps) {
  return new Promise((resolve) => {
    const mod = useHttps ? https : http;
    const req = mod.request({ host, path: url, method: "HEAD" }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => {
        resolve({
          url,
          status: res.statusCode,
          location: res.headers.location || "",
          cache: res.headers["cf-cache-status"] || "",
          cacheControl: res.headers["cache-control"] || "",
          via: res.headers.via || "",
        });
      });
    });
    req.on("error", (e) => resolve({ url, status: "ERR", msg: e.message }));
    req.setTimeout(8000, () => {
      req.destroy();
      resolve({ url, status: "TIMEOUT" });
    });
    req.end();
  });
}

(async () => {
  // Test HTTP vs HTTPS for /scan
  const r1 = await probe("/scan", "aivis.biz", true);
  console.log("HTTPS /scan:", r1.status, r1.location, "cache:", r1.cache);

  const r2 = await probe("/scan", "aivis.biz", false);
  console.log("HTTP /scan:", r2.status, r2.location, "cache:", r2.cache);

  // Test www subdomain redirect
  const r3 = await probe("/", "www.aivis.biz", true);
  console.log("HTTPS www.aivis.biz/:", r3.status, r3.location);

  // Test API subdomain
  const r4 = await probe("/health", "api.aivis.biz", true);
  console.log("HTTPS api.aivis.biz/health:", r4.status, r4.location);
})();
