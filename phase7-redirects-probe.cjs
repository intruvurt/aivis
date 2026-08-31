/**
 * Phase 7 - Check _redirects file deployment status
 * and test the routing rules that ARE working
 */
const https = require("node:https");

async function probe(path, name) {
  return new Promise((resolve) => {
    const opts = {
      hostname: "aivis.biz",
      path,
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml,*/*",
        "User-Agent": "AiVIS-RedirectsProbe/1.0",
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
        const ct = res.headers["content-type"] || "";
        const cfCache = res.headers["cf-cache-status"] || "";
        const hasRedirect = status >= 300 && status < 400;
        console.log(`[${status}] ${path}`);
        if (location) console.log(`  -> Location: ${location}`);
        console.log(`  CF: ${cfCache || "none"}`);
        console.log(`  Content-Type: ${ct}`);
        if (status === 200 && body.length < 500)
          console.log(`  Body (preview): ${body.substring(0, 200)}`);
        resolve({ status, location, cfCache });
      });
    });
    req.on("error", (e) => {
      console.log(`[ERR] ${path} -> ${e.message}`);
      resolve({ status: 0, location: "", cfCache: "" });
    });
    req.end();
  });
}

(async () => {
  console.log("=== Phase 7 - _redirects Deployment Check ===\n");

  // Check if _redirects is served as a static file
  const r1 = await probe("/_redirects", "_redirects file");
  console.log("");

  // Test rules that should work from _redirects
  const r2 = await probe("/about-aivis", "about-aivis (redirect rule)");
  console.log("");

  // Test rules that should serve SPA but are broken
  const r3 = await probe("/scan", "scan (SPA rule)");
  console.log("");

  // Test pricing which works
  const r4 = await probe("/pricing", "pricing (trailing slash redirect)");
  console.log("");

  // Summary
  console.log("=== Summary ===");
  console.log(`/_redirects file: ${r1.status} (expect 404 or 200)`);
  console.log(
    `/about-aivis redirect: ${r2.status} -> ${r2.location} (expect 301/308)`,
  );
  console.log(
    `/scan SPA: ${r3.status} -> ${r3.location} (BROKEN - expect 200)`,
  );
  console.log(`/pricing redirect: ${r4.status} -> ${r4.location} (expect 308)`);

  // Check if _redirects is accessible
  if (r1.status === 404) {
    console.log(
      "\nNOTE: /_redirects returns 404 - the file may not be deployed",
    );
    console.log(
      "      OR Cloudflare is intercepting before static file serving",
    );
  } else if (r1.status === 200) {
    console.log("\n/_redirects IS deployed as a static file");
  }
})();
