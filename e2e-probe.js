"use strict";
const https = require("https");

// ── Step 1: discover a valid mail.tm domain ────────────────────────────────
async function getValidDomain() {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { hostname: "api.mail.tm", path: "/domains", method: "GET" },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            const j = JSON.parse(d);
            resolve(j);
          } catch {
            reject(d);
          }
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

// ── Step 2: create a mail.tm account ───────────────────────────────────────
async function createMailbox(address, password) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ address, password });
    const req = https.request(
      {
        hostname: "api.mail.tm",
        path: "/accounts",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(d));
          } catch {
            reject(d);
          }
        });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Step 3: get auth token for mail.tm ─────────────────────────────────────
async function getMailToken(address, password) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ address, password });
    const req = https.request(
      {
        hostname: "api.mail.tm",
        path: "/token",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(d));
          } catch {
            reject(d);
          }
        });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Step 4: list messages ───────────────────────────────────────────────────
async function getMessages(token) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.mail.tm",
        path: "/messages",
        method: "GET",
        headers: { Authorization: "Bearer " + token },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(d));
          } catch {
            reject(d);
          }
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

// ── Step 5: get single message ─────────────────────────────────────────────
async function getMessage(token, id) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.mail.tm",
        path: "/messages/" + id,
        method: "GET",
        headers: { Authorization: "Bearer " + token },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(d));
          } catch {
            reject(d);
          }
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

// ── Step 6: AiVIS signup ────────────────────────────────────────────────────
async function aivisSignup(email, password) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      email,
      password,
      termsAccepted: true,
      privacyAccepted: true,
    });
    const req = https.request(
      {
        hostname: "api.aivis.biz",
        path: "/api/auth/signup",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "User-Agent": "E2EAudit/1.0",
        },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(d) });
          } catch {
            resolve({ status: res.statusCode, body: d });
          }
        });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Step 7: AiVIS login ─────────────────────────────────────────────────────
async function aivisLogin(email, password, cookies) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ email, password });
    const headers = {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
      "User-Agent": "E2EAudit/1.0",
    };
    if (cookies) headers["Cookie"] = cookies;
    const req = https.request(
      {
        hostname: "api.aivis.biz",
        path: "/api/auth/login",
        method: "POST",
        headers,
      },
      (res) => {
        const setCookies = res.headers["set-cookie"]
          ? res.headers["set-cookie"].map((c) => c.split(";")[0]).join("; ")
          : null;
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve({
              status: res.statusCode,
              body: JSON.parse(d),
              cookies: setCookies,
            });
          } catch {
            resolve({ status: res.statusCode, body: d, cookies: setCookies });
          }
        });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Step 8: Create audit job ────────────────────────────────────────────────
async function aivisCreateAudit(cookie, auditData) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(auditData);
    const req = https.request(
      {
        hostname: "api.aivis.biz",
        path: "/api/v1/audit",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          Cookie: cookie,
          "User-Agent": "E2EAudit/1.0",
        },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(d) });
          } catch {
            resolve({ status: res.statusCode, body: d });
          }
        });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Step 9: Get audit status ─────────────────────────────────────────────────
async function aivisGetAudit(cookie, auditId) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.aivis.biz",
        path: "/api/v1/audit/" + auditId,
        method: "GET",
        headers: { Cookie: cookie, "User-Agent": "E2EAudit/1.0" },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(d) });
          } catch {
            resolve({ status: res.statusCode, body: d });
          }
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

// ── Step 10: Get audit history ──────────────────────────────────────────────
async function aivisGetAudits(cookie) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "api.aivis.biz",
        path: "/api/audits",
        method: "GET",
        headers: { Cookie: cookie, "User-Agent": "E2EAudit/1.0" },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(d) });
          } catch {
            resolve({ status: res.statusCode, body: d });
          }
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

// ── MAIN E2E SEQUENCE ────────────────────────────────────────────────────────
async function run() {
  console.log("=== E2E VALIDATION SEQUENCE ===\n");

  // 1. Discover domain
  console.log("[1] Discovering mail.tm domain...");
  const domainsResult = await getValidDomain();
  const domain =
    domainsResult.member &&
    domainsResult.member[0] &&
    domainsResult.member[0].domain;
  if (!domain) {
    console.log(
      "FAIL: No domain available",
      JSON.stringify(domainsResult).slice(0, 200),
    );
    return;
  }
  console.log("    Domain:", domain);

  // 2. Create mailbox
  const ts = Date.now();
  const email = "aivis_e2e_" + ts + "@" + domain;
  const password = "TestPass123!";
  console.log("\n[2] Creating mailbox:", email);
  const mbResult = await createMailbox(email, password);
  if (mbResult["@type"] === "ConstraintViolationList") {
    console.log(
      "    Mailbox creation failed:",
      JSON.stringify(mbResult).slice(0, 300),
    );
    return;
  }
  console.log("    Mailbox created:", JSON.stringify(mbResult).slice(0, 200));

  // 3. Get mail token
  console.log("\n[3] Authenticating to mail.tm...");
  const tokenData = await getMailToken(email, password);
  if (!tokenData.token) {
    console.log("    Token failed:", JSON.stringify(tokenData).slice(0, 200));
    return;
  }
  const mailToken = tokenData.token;
  console.log("    Token OK");

  // 4. Signup to AiVIS
  console.log("\n[4] Signing up to AiVIS:", email);
  const signupResult = await aivisSignup(email, password);
  console.log(
    "    Signup:",
    signupResult.status,
    JSON.stringify(signupResult.body).slice(0, 300),
  );

  // 5. Poll for verification email
  console.log("\n[5] Polling for verification email (max 30s)...");
  let verifToken = null;
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const msgs = await getMessages(mailToken);
      if (msgs["hydra:totalItems"] > 0) {
        const msg = await getMessage(mailToken, msgs.member[0].id);
        console.log("    Email received! Subject:", msg.subject);
        // Extract verification token from email body
        const tokenMatch = msg.html
          ? msg.html.match(/token=([a-zA-Z0-9_-]+)/)
          : null;
        const textMatch = msg.text
          ? msg.text.match(/token=([a-zA-Z0-9_-]+)/)
          : null;
        if (tokenMatch) verifToken = tokenMatch[1];
        else if (textMatch) verifToken = textMatch[1];
        else {
          // Try to find any URL containing token
          const urlMatch = (msg.html || msg.text || "").match(
            /https?:\/\/[^\s"']+token=[a-zA-Z0-9_-]+/,
          );
          if (urlMatch) {
            const fullUrl = urlMatch[0].replace(/&amp;/g, "&");
            const params = new URL(fullUrl);
            verifToken = params.searchParams.get("token");
          }
        }
        if (verifToken) {
          console.log("    Token found:", verifToken.substring(0, 20) + "...");
          break;
        }
      }
    } catch (e) {
      /* poll error, retry */
    }
    process.stdout.write(".");
  }
  console.log("");

  if (!verifToken) {
    console.log("\n    FAIL: Could not extract verification token from email");
    console.log(
      "    Last message dump:",
      JSON.stringify((await getMessages(mailToken)).member || []).slice(0, 500),
    );
    return;
  }

  // 6. Verify email — need endpoint to call
  console.log("\n[6] Probing verify endpoint...");
  // First check what verify endpoint accepts
  const verifyProbes = [
    { path: "/api/auth/verify-email?token=" + verifToken, method: "GET" },
    { path: "/api/auth/verify?token=" + verifToken, method: "GET" },
  ];
  for (const p of verifyProbes) {
    const r = await new Promise((resolve) => {
      const req = https.request(
        {
          hostname: "api.aivis.biz",
          path: p.path,
          method: p.method,
          headers: { "User-Agent": "E2EAudit/1.0" },
        },
        (res) => {
          let d = "";
          res.on("data", (c) => (d += c));
          res.on("end", () =>
            resolve({ status: res.statusCode, body: d.slice(0, 200) }),
          );
        },
      );
      req.on("error", (e) => resolve({ status: -1, body: e.message }));
      req.end();
    });
    console.log(
      "   ",
      p.method,
      p.path.split("?")[0],
      "->",
      r.status,
      r.body.slice(0, 100),
    );
  }

  // Try POST to verify with token in body
  console.log("\n[6b] Trying POST verify...");
  const verifyPost = await new Promise((resolve) => {
    const body = JSON.stringify({ token: verifToken });
    const req = https.request(
      {
        hostname: "api.aivis.biz",
        path: "/api/auth/verify-email",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "User-Agent": "E2EAudit/1.0",
        },
      },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(d) });
          } catch {
            resolve({ status: res.statusCode, body: d.slice(0, 200) });
          }
        });
      },
    );
    req.on("error", (e) => resolve({ status: -1, body: e.message }));
    req.write(body);
    req.end();
  });
  console.log(
    "    POST /api/auth/verify-email:",
    verifyPost.status,
    JSON.stringify(verifyPost.body).slice(0, 300),
  );

  // 7. Try login regardless
  console.log("\n[7] Attempting login...");
  const loginResult = await aivisLogin(email, password);
  console.log(
    "    Login:",
    loginResult.status,
    JSON.stringify(loginResult.body).slice(0, 200),
  );
  if (loginResult.cookies)
    console.log("    Cookies set:", loginResult.cookies.substring(0, 100));

  if (loginResult.status === 200 && loginResult.cookies) {
    const cookie = loginResult.cookies;
    console.log("\n[8] Creating audit for https://example.com...");
    const auditResult = await aivisCreateAudit(cookie, {
      url: "https://example.com",
      entityName: "Example",
      entityType: "organization",
    });
    console.log(
      "    Create audit:",
      auditResult.status,
      JSON.stringify(auditResult.body).slice(0, 400),
    );

    // If we got an audit ID, poll for status
    const auditId =
      auditResult.body &&
      (auditResult.body.auditId ||
        auditResult.body.id ||
        auditResult.body.jobId);
    if (auditId) {
      console.log("\n[9] Polling audit status for", auditId, "(max 20s)...");
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const statusResult = await aivisGetAudit(cookie, auditId);
        console.log(
          "    Poll",
          i + 1,
          "- Status:",
          statusResult.status,
          JSON.stringify(statusResult.body).slice(0, 200),
        );
        if (
          statusResult.body &&
          (statusResult.body.status === "completed" ||
            statusResult.body.status === "failed")
        )
          break;
      }
    }

    console.log("\n[10] Fetching /api/audits history...");
    const auditsResult = await aivisGetAudits(cookie);
    console.log(
      "    Audits:",
      auditsResult.status,
      JSON.stringify(auditsResult.body).slice(0, 400),
    );
  } else {
    console.log(
      "\n    Login did not return session cookies — cannot proceed to audit creation",
    );
  }

  console.log("\n=== E2E SEQUENCE COMPLETE ===");
}

run().catch((e) => {
  console.error("Fatal:", e.message || e);
  process.exit(1);
});
