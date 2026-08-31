"use strict";
const https = require("https");

const paths = ["/auth", "/app", "/scan"];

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
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
      },
    },
    (res) => {
      console.log("=== " + p + " ===");
      console.log("Status:", res.statusCode, res.statusMessage);
      console.log("Headers:");
      Object.keys(res.headers).forEach((k) =>
        console.log("  " + k + ":", res.headers[k]),
      );
      probe();
    },
  );
  req.on("error", (e) => {
    console.log("ERR:", e.message);
    probe();
  });
  req.setTimeout(10000, () => {
    req.destroy();
    console.log(p, "TIMEOUT");
    probe();
  });
  req.end();
}

probe();
