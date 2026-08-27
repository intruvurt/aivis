import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";

const API = "https://api.aivis.biz";
const LOG = [];
const log = (e) => {
  LOG.push({ ts: new Date().toISOString(), ...e });
};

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

async function guerrillaGetAddress() {
  const r = await httpJson(
    "GET",
    "https://api.guerrillamail.com/ajax.php?f=get_email_address&agent=Mozilla",
  );
  return r.body;
}
async function guerrillaFetch(sid) {
  const r = await httpJson(
    "GET",
    `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${sid}`,
  );
  return r.body?.list || [];
}
async function guerrillaRead(sid, id) {
  const r = await httpJson(
    "GET",
    `https://api.guerrillamail.com/ajax.php?f=fetch_email&sid_token=${sid}&email_id=${id}`,
  );
  return r.body;
}
function extractVerifyToken(html) {
  const m = html.match(/verify-email\?token=([A-Za-z0-9._-]+)/);
  return m ? m[1] : null;
}

async function main() {
  const password = `TestPass-${crypto.randomBytes(6).toString("hex")}!`;

  const aBox = await guerrillaGetAddress();
  const userAEmail = aBox.email_addr;
  const aSid = aBox.sid_token;
  log({ phase: "0", step: "guerrilla_a", email: userAEmail });

  const bBox = await guerrillaGetAddress();
  const userBEmail = bBox.email_addr;
  const bSid = bBox.sid_token;
  log({ phase: "0", step: "guerrilla_b", email: userBEmail, password });

  const regA = await httpJson("POST", `${API}/api/auth/register`, {
    body: {
      email: userAEmail,
      password,
      name: "DEP001 User A",
      termsAccepted: true,
      privacyAccepted: true,
      marketingOptIn: false,
    },
  });
  log({ phase: "1", step: "register_a", status: regA.status, body: regA.body });
  const regB = await httpJson("POST", `${API}/api/auth/register`, {
    body: {
      email: userBEmail,
      password,
      name: "DEP001 User B",
      termsAccepted: true,
      privacyAccepted: true,
      marketingOptIn: false,
    },
  });
  log({ phase: "1", step: "register_b", status: regB.status, body: regB.body });

  const userAId = regA.body?.data?.user?.id || null;
  const userBId = regB.body?.data?.user?.id || null;
  const workspaceAId = regA.body?.data?.consents?.workspace_id || null;
  const workspaceBId = regB.body?.data?.consents?.workspace_id || null;

  async function pollToken(sid, label) {
    for (let i = 0; i < 30; i++) {
      const list = await guerrillaFetch(sid);
      log({
        phase: "1",
        step: `poll_${label}`,
        i,
        count: list.length,
        subjects: list.map((m) => m.mail_subject),
      });
      for (const m of list) {
        const full = await guerrillaRead(sid, m.mail_id);
        const html = full?.mail_body || full?.mail_excerpt || "";
        const tok = extractVerifyToken(html);
        if (tok) return tok;
        const tok2 = html.match(/token=([A-Za-z0-9._-]+)/);
        if (tok2) return tok2[1];
      }
      await sleep(4000);
    }
    return null;
  }

  const tokenA = await pollToken(aSid, "a");
  log({ phase: "1", step: "verify_token_a", found: !!tokenA, token: tokenA });
  const tokenB = await pollToken(bSid, "b");
  log({ phase: "1", step: "verify_token_b", found: !!tokenB, token: tokenB });

  let authA = null,
    authB = null;
  if (tokenA) {
    const v = await httpJson(
      "GET",
      `${API}/api/auth/verify-email?token=${tokenA}`,
    );
    log({ phase: "1", step: "verify_email_a", status: v.status, body: v.body });
    authA = v.body?.data?.token || null;
  }
  if (tokenB) {
    const v = await httpJson(
      "GET",
      `${API}/api/auth/verify-email?token=${tokenB}`,
    );
    log({ phase: "1", step: "verify_email_b", status: v.status, body: v.body });
    authB = v.body?.data?.token || null;
  }

  const analyzeReq = await httpJson("POST", `${API}/api/analyze`, {
    token: authA,
    body: { url: "https://aivis.biz" },
  });
  log({
    phase: "2",
    step: "analyze",
    status: analyzeReq.status,
    body: analyzeReq.body,
  });

  const scanId =
    analyzeReq.body?.scanId ||
    analyzeReq.body?.auditId ||
    analyzeReq.body?.session_id ||
    null;
  const jobId = analyzeReq.body?.jobId || analyzeReq.body?.job_id || null;
  const requestId = analyzeReq.body?.request_id || null;

  let finalState = null;
  if (jobId && authA) {
    for (let i = 0; i < 90; i++) {
      const st = await httpJson(
        "GET",
        `${API}/api/queue/audit/status/${jobId}`,
        { token: authA },
      );
      const state = st.body?.state || st.body?.job?.state || null;
      log({
        phase: "3",
        step: "poll",
        i,
        status: st.status,
        state,
        stage: st.body?.stage || st.body?.job?.stage || null,
        progress: st.body?.progress ?? st.body?.job?.progress ?? null,
      });
      if (state === "completed" || state === "failed" || state === "dead") {
        finalState = st.body;
        break;
      }
      await sleep(5000);
    }
  }
  log({ phase: "3", step: "final_state", finalState });

  let trace = null;
  if (authA && scanId) {
    trace = await httpJson("GET", `${API}/api/audits/${scanId}/trace`, {
      token: authA,
    });
    log({ phase: "3b", step: "trace", status: trace.status, body: trace.body });
  }

  const iso = {};
  if (authB && scanId) {
    iso.trace = await httpJson("GET", `${API}/api/audits/${scanId}/trace`, {
      token: authB,
    });
    if (jobId)
      iso.status = await httpJson(
        "GET",
        `${API}/api/queue/audit/status/${jobId}`,
        { token: authB },
      );
  }
  log({ phase: "9", step: "isolation", iso });

  fs.writeFileSync(
    new URL("./run-log.json", import.meta.url),
    JSON.stringify({ LOG }, null, 2),
  );
  console.log("DONE");
  console.log("userAId", userAId, "workspaceAId", workspaceAId);
  console.log("userBId", userBId, "workspaceBId", workspaceBId);
  console.log("authA", !!authA, "authB", !!authB);
  console.log(
    "analyze",
    analyzeReq.status,
    "scanId",
    scanId,
    "jobId",
    jobId,
    "requestId",
    requestId,
  );
  console.log("finalState", JSON.stringify(finalState)?.slice(0, 4000));
  console.log("iso", JSON.stringify(iso)?.slice(0, 2000));
}
main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});
