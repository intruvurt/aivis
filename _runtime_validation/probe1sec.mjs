import https from "node:https";
import fs from "node:fs";

// 1secmail API: https://www.1secmail.com/api/v1/
function httpJson(method, url, { body, token } = {}) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const opts = {
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    };
    if (token) opts.headers.Authorization = `Bearer ${token}`;
    if (body)
      opts.headers["Content-Length"] = Buffer.byteLength(JSON.stringify(body));
    const req = https.request(opts, (res) => {
      let d = "";
      res.on("data", (c) => (d += c));
      res.on("end", () => {
        let p = d;
        try {
          p = JSON.parse(d);
        } catch {}
        resolve({ status: res.statusCode, body: p, raw: d });
      });
    });
    req.on("error", (e) => resolve({ status: 0, error: e.message }));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

// 1secmail: get domains
const domains = await httpJson(
  "GET",
  "https://www.1secmail.com/api/v1/?action=getDomainList",
);
console.log("domains", JSON.stringify(domains.body));
fs.writeFileSync(
  new URL("./1sec-domains.txt", import.meta.url),
  JSON.stringify(domains.body, null, 2),
);
