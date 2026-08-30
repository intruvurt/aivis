const https = require("https");
const targets = [
  "/app/",
  "/app/index.html",
  "/scan/",
  "/scan/index.html",
  "/auth/",
  "/profile/",
  "/pricing/",
];
function probe(p) {
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: "aivis.biz",
        path: p,
        headers: { "User-Agent": "Mozilla/5.0" },
        timeout: 10000,
      },
      (res) => {
        resolve({
          path: p,
          status: res.statusCode,
          loc: res.headers.location || "",
          ct: (res.headers["content-type"] || "").split(";")[0],
        });
      },
    );
    req.on("error", (e) => resolve({ path: p, status: -1, error: e.message }));
    req.end();
  });
}
(async () => {
  for (const t of targets) console.log(JSON.stringify(await probe(t)));
})();
