import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";

const API = "https://api.aivis.biz";
const MAILTM = "https://api.mail.tm";

function httpJson(method, url, { body, token, headers = {} } = {}) {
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
        ...headers,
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const out = [];
const dump = (label, v) => {
  out.push(
    `\n===== ${label} =====\n` +
      (typeof v === "string" ? v : JSON.stringify(v, null, 2)),
  );
};

async function main() {
  const domain = "emalupe.com";
  const suffix = crypto.randomBytes(3).toString("hex");
  const email = `diag-${suffix}@${domain}`;
  const password = "DiagPass12345!";

  // 1. create mailtm account
  const acct = await httpJson("POST", `${MAILTM}/accounts`, {
    body: { address: email, password },
  });
  dump("mailtm account create", { status: acct.status, body: acct.body });

  const tok = await httpJson("POST", `${MAILTM}/token`, {
    body: { address: email, password },
  });
  dump("mailtm token", { status: tok.status });
  const mailToken = tok.body?.token;

  // 2. register on aivis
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
  dump("aivis register", { status: reg.status, body: reg.body });

  // 3. poll inbox for 60s, dump raw
  for (let i = 0; i < 20; i++) {
    const msgs = await httpJson("GET", `${MAILTM}/messages`, {
      token: mailToken,
    });
    const list = msgs.body?.["hydra:member"] || [];
    dump(
      `poll ${i} (count=${list.length})`,
      list.map((m) => ({
        id: m.id,
        subject: m.subject,
        from: m.from?.address,
        createdAt: m.createdAt,
      })),
    );
    for (const m of list) {
      const full = await httpJson("GET", `${MAILTM}/messages/${m.id}`, {
        token: mailToken,
      });
      dump(`message ${m.id} raw`, full.raw);
    }
    if (list.length > 0) break;
    await sleep(5000);
  }

  fs.writeFileSync(new URL("./diag-out.txt", import.meta.url), out.join("\n"));
  console.log("DIAG DONE, email=", email, "password=", password);
}
main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});
