const https = require("https");
const urls = [
  ["https://aivis.biz/", "HOME"],
  ["https://aivis.biz/auth", "AUTH_REDIRECT"],
  ["https://aivis.biz/pricing/", "PRICING"],
  ["https://aivis.biz/robots.txt", "ROBOTS"],
  ["https://aivis.biz/sitemap.xml", "SITEMAP"],
];
let pending = urls.length;
urls.forEach(([url, label]) => {
  https
    .get(url, { headers: { "User-Agent": "AiVIS-Validation/1.0" } }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => {
        const loc = res.headers.location || null;
        console.log(
          JSON.stringify({
            label,
            url,
            status: res.statusCode,
            location: loc,
            contentType: res.headers["content-type"],
            bodyLen: body.length,
            snippet: body.substring(0, 150).replace(/\n/g, " "),
          }),
        );
        if (--pending === 0) process.exit(0);
      });
    })
    .on("error", (e) => {
      console.log(JSON.stringify({ label, url, error: e.message }));
      if (--pending === 0) process.exit(0);
    });
});
