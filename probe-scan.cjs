"use strict";
const https = require("https");

const paths = [
  "/scan",
  "/scan/",
  "/pricing",
  "/pricing/",
  "/about-aivis",
  "/reports",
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
        const loc = res.headers.location || "(none)";
        console.log(
          p +
            " -> " +
            res.statusCode +
            " Location: " +
            loc +
            " Cache: " +
            (res.headers["cf-cache-status"] || "(none)"),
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
