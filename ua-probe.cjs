const https = require("https");
const targets = ["/app/scan", "/scan"];
function probe(p, ua) {
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: "aivis.biz",
        path: p,
        headers: { "User-Agent": ua },
        timeout: 10000,
      },
      (res) => {
        resolve({
          path: p,
          ua,
          status: res.statusCode,
          loc: res.headers.location || "",
        });
      },
    );
    req.on("error", (e) =>
      resolve({ path: p, ua, status: -1, error: e.message }),
    );
    req.end();
  });
}
(async () => {
  console.log(JSON.stringify(await probe("/app/scan", "curl/7.88.1")));
  console.log(JSON.stringify(await probe("/app/scan", "Googlebot/2.1")));
  console.log(JSON.stringify(await probe("/app/scan", "Mozilla/5.0")));
})();
