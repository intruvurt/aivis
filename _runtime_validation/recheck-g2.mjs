import https from "node:https";
import fs from "node:fs";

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

// Recheck the g2 account (vgmpclnd@guerrillamailblock.com, sid vtrnp82mtji6fuqucv45q2333n)
const sid = "vtrnp82mtji6fuqucv45q2333n";
const f = await httpJson(
  "GET",
  `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${sid}`,
);
const list = f.body?.list || [];
console.log("g2 account message count:", list.length);
for (const m of list) {
  console.log("MSG", m.mail_id, m.mail_subject, m.mail_from);
  const full = await httpJson(
    "GET",
    `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${sid}&email_id=${m.mail_id}`,
  );
  const html = full.body?.mail_body || "";
  const vt = html.match(/verify-email\?token=([A-Za-z0-9._-]+)/);
  console.log("  token:", vt ? vt[1] : "NONE");
}
fs.writeFileSync(
  new URL("./recheck-g2.txt", import.meta.url),
  JSON.stringify(
    { count: list.length, subjects: list.map((m) => m.mail_subject) },
    null,
    2,
  ),
);
