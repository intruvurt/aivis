import https from "node:https";
import fs from "node:fs";

const API = "https://api.aivis.biz";
const LOGFILE = new URL("./guest-run.txt", import.meta.url);
function w(s) {
  fs.appendFileSync(LOGFILE, s + "\n");
}

function httpJson(method, url, { body, token } = {}) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const opts = {
      hostname: u.hostname,
      port: 443,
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
    req.setTimeout(20000, () => {
      req.destroy();
      resolve({ status: 0, error: "timeout" });
    });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  w("START " + new Date().toISOString());

  // POST /api/public/scan
  const scan = await httpJson("POST", `${API}/api/public/scan`, {
    body: { url: "https://aivis.biz" },
  });
  w("scan status=" + scan.status + " body=" + JSON.stringify(scan.body));

  const sessionId = scan.body?.sessionId;
  const token = scan.body?.token;
  if (!sessionId || !token) {
    w("NO SESSION, abort");
    return;
  }

  // poll
  for (let i = 0; i < 120; i++) {
    const st = await httpJson(
      "GET",
      `${API}/api/public/scan/${sessionId}?t=${encodeURIComponent(token)}`,
    );
    const state = st.body?.state;
    w(
      `poll ${i} status=${st.status} state=${state} stage=${st.body?.stage} progress=${st.body?.progress}`,
    );
    if (state === "completed" || state === "failed") {
      w("FINAL " + JSON.stringify(st.body).slice(0, 8000));
      break;
    }
    await sleep(5000);
  }
  w("DONE " + new Date().toISOString());
}
main().catch((e) => {
  w("ERR " + e.stack);
});
