import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";

const API = "https://api.aivis.biz";
const LOGFILE = new URL("./g2.txt", import.meta.url);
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
    req.setTimeout(15000, () => {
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
  const password = `TestPass-${crypto.randomBytes(6).toString("hex")}!`;
  const box = await httpJson(
    "GET",
    "https://api.guerrillamail.com/ajax.php?f=get_email_address&agent=Mozilla",
  );
  w("box status=" + box.status + " body=" + JSON.stringify(box.body));
  const email = box.body?.email_addr;
  const sid = box.body?.sid_token;
  if (!email) {
    w("NO EMAIL, abort");
    return;
  }

  const reg = await httpJson("POST", `${API}/api/auth/register`, {
    body: {
      email,
      password,
      name: "Diag User",
      termsAccepted: true,
      privacyAccepted: true,
      marketingOptIn: false,
    },
  });
  w(
    "register status=" + reg.status + " emailSent=" + reg.body?.data?.emailSent,
  );

  for (let i = 0; i < 15; i++) {
    const f = await httpJson(
      "GET",
      `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${sid}`,
    );
    const list = f.body?.list || [];
    w(
      `poll ${i} count=${list.length} subjects=${JSON.stringify(list.map((m) => m.mail_subject))}`,
    );
    for (const m of list) {
      const full = await httpJson(
        "GET",
        `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${sid}&email_id=${m.mail_id}`,
      );
      const html = full.body?.mail_body || "";
      const vt = html.match(/verify-email\?token=([A-Za-z0-9._-]+)/);
      w(`  msg ${m.mail_id} token=${vt ? vt[1] : "NONE"}`);
      if (vt) {
        w("FOUND TOKEN " + vt[1]);
        w("EMAIL=" + email + " PASSWORD=" + password);
        return;
      }
    }
    await sleep(5000);
  }
  w(
    "NO EMAIL RECEIVED after polling. email=" + email + " password=" + password,
  );
}
main().catch((e) => {
  w("ERR " + e.stack);
});
