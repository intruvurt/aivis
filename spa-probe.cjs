// Phase 7 SPA routing probe
const https = require("https");

// Probe SPA routes - these should return index.html (200) if SPA routing works
const routes = [
  "https://aivis.biz/app",
  "https://aivis.biz/app/scan",
  "https://aivis.biz/tools",
  "https://aivis.biz/comparison",
  "https://aivis.biz/about",
  "https://aivis.biz/pricing",
  "https://aivis.biz/scan",
];

let pending = routes.length;
routes.forEach((url) => {
  https
    .get(url, { headers: { "User-Agent": "AiVIS-Validation/1.0" } }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => {
        const loc = res.headers.location || null;
        // Check if it returned index.html content (SPA fallback)
        const isIndexHtml =
          body.includes("__vite") ||
          body.includes('id="root"') ||
          body.includes('dark">');
        console.log(
          JSON.stringify({
            url,
            status: res.statusCode,
            location: loc,
            isIndexHtml,
            len: body.length,
          }),
        );
        if (--pending === 0) process.exit(0);
      });
    })
    .on("error", (e) => {
      console.log(JSON.stringify({ url, error: e.message }));
      if (--pending === 0) process.exit(0);
    });
});
