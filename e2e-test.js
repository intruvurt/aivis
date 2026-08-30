const https = require("https");
const http = require("http");

async function fetch(url, options = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(url, options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () =>
        resolve({ status: res.statusCode, headers: res.headers, body: data }),
      );
    });
    req.on("error", reject);
    req.setTimeout(60000, () => {
      req.destroy();
      reject(new Error("Timeout"));
    });
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function main() {
  const email = "aivis_raw_1788115830692@emalupe.com";
  const pw = "TestPass123!";
  const workspaceId = "ac0caeca-9276-48da-bafc-30491b1ed66a";

  // Step 1: Login
  console.log("[1] LOGIN...");
  const loginData = JSON.stringify({ email, password: pw });
  const login = await fetch("https://api.aivis.biz/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(loginData),
    },
    body: loginData,
  });
  console.log("[1] Status:", login.status);
  const loginJson = JSON.parse(login.body);
  const cookies = login.headers["set-cookie"];
  console.log(
    "[1] Cookies:",
    cookies ? cookies.map((c) => c.split(";")[0]).join("; ") : "NONE",
  );
  const sessionCookie = cookies
    ? cookies.map((c) => c.split(";")[0]).join("; ")
    : "";

  // Step 2: GET /api/audits
  console.log("\n[2] GET /api/audits...");
  const audits = await fetch("https://api.aivis.biz/api/audits", {
    method: "GET",
    headers: { Cookie: sessionCookie, "X-Workspace-Id": workspaceId },
  });
  console.log("[2] Status:", audits.status);
  console.log("[2] Body:", audits.body.substring(0, 500));

  // Step 3: POST /api/analyze
  console.log("\n[3] POST /api/analyze...");
  const analyzeData = JSON.stringify({
    url: "https://example.com",
    entityName: "Example Corp",
  });
  const analyze = await fetch("https://api.aivis.biz/api/analyze", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(analyzeData),
      Cookie: sessionCookie,
      "X-Workspace-Id": workspaceId,
    },
    body: analyzeData,
  });
  console.log("[3] Status:", analyze.status);
  console.log("[3] CF-Ray:", analyze.headers["cf-ray"]);
  console.log("[3] Ratelimit-Limit:", analyze.headers["ratelimit-limit"]);
  console.log("[3] Body len:", analyze.body.length);
  console.log("[3] Body:", analyze.body.substring(0, 800));
}

main().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
