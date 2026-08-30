const https = require("https");
const BASE = "aivis.biz";
const sites = [
  { name: "/", url: "/" },
  { name: "/auth", url: "/auth" },
  { name: "/app", url: "/app" },
  { name: "/app/scan", url: "/app/scan" },
  { name: "/scan", url: "/scan" },
  { name: "/about/", url: "/about/" },
  { name: "/about", url: "/about" },
  { name: "/pricing/", url: "/pricing/" },
  { name: "/comparison", url: "/comparison" },
  { name: "/tools", url: "/tools" },
];
function probe(site) {
  return new Promise((resolve) => {
    const url = new URL("https://" + BASE + site.url);
    const options = {
      hostname: url.hostname,
      path: url.pathname,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; AiVIS-Probe/1.0)" },
      timeout: 10000,
    };
    const req = https.request(options, (res) => {
      let body = "";
      res.on("data", (d) => {
        body += d;
      });
      res.on("end", () => {
        resolve({
          name: site.name,
          status: res.statusCode,
          location: res.headers.location || "",
          bodyLen: body.length,
        });
      });
    });
    req.on("error", (e) => {
      resolve({ name: site.name, status: -1, error: e.message });
    });
    req.end();
  });
}
(async () => {
  const results = await Promise.all(sites.map(probe));
  results.forEach((r) => console.log(JSON.stringify(r)));
})();
