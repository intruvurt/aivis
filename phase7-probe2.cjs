"use strict";
const https = require("https");

const paths = [
  "/",
  "/auth",
  "/auth/",
  "/app",
  "/app/",
  "/app/scan",
  "/scan",
  "/scan/",
  "/pricing/",
  "/about/",
  "/analyze",
  "/analyze/",
  "/app/reports",
  "/app/home",
  "/dashboard/",
  "/_redirects",
];

let i = 0;
function probe() {
  if (i >= paths.length) return;
  const p = paths[i++];
  const req = https.get(
    "https://aivis.biz" + p,
    {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; Phase7Probe/1.0)",
        Accept: "text/html",
        "Accept-Encoding": "identity",
      },
    },
    (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => {
        const loc = res.headers.location || "";
        const ct = res.headers["content-type"] || "";
        const cf = res.headers["cf-cache-status"] || "";
        const cc = res.headers["cache-control"] || "";
        const cl = res.headers["content-length"] || body.length;
        console.log(
          p +
            "|" +
            res.statusCode +
            "|" +
            loc +
            "|" +
            ct.slice(0, 30) +
            "|" +
            cf.slice(0, 20) +
            "|" +
            cc.slice(0, 25) +
            "|" +
            cl,
        );
        probe();
      });
    },
  );
  req.on("error", (e) => {
    console.log(p + "|ERR|" + e.message);
    probe();
  });
  req.setTimeout(8000, () => {
    req.destroy();
    console.log(p + "|TIMEOUT");
    probe();
  });
}

probe();
