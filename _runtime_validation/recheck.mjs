import https from "node:https";
import fs from "node:fs";

const MAILTM = "https://api.mail.tm";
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
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

const email = "diag-314a54@emalupe.com";
const password = "DiagPass12345!";
const tok = await httpJson("POST", `${MAILTM}/token`, {
  body: { address: email, password },
});
console.log("token status", tok.status);
const msgs = await httpJson("GET", `${MAILTM}/messages`, {
  token: tok.body?.token,
});
console.log("messages status", msgs.status);
const list = msgs.body?.["hydra:member"] || [];
console.log("count", list.length);
for (const m of list) {
  console.log("MSG", m.id, m.subject, m.from?.address, m.createdAt);
  const full = await httpJson("GET", `${MAILTM}/messages/${m.id}`, {
    token: tok.body?.token,
  });
  const html = full.body?.html || full.body?.text || "";
  const vt = html.match(/verify-email\?token=([A-Za-z0-9._-]+)/);
  console.log("  token:", vt ? vt[1] : "NONE");
}
fs.writeFileSync(
  new URL("./recheck.txt", import.meta.url),
  JSON.stringify(
    {
      count: list.length,
      list: list.map((m) => ({
        id: m.id,
        subject: m.subject,
        from: m.from?.address,
      })),
    },
    null,
    2,
  ),
);
