#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

const CONTENT_DIR = path.join(__dirname, "..", "client", "src", "content");
const OUT_FILE = path.join(__dirname, "link-check-report.json");
const URL_RE = /https?:\/\/[\w\-@:%._\\+~#=]{2,256}[^\s'"\)\`<>]*/g;

async function timeoutPromise(p, ms) {
  let timer;
  const t = new Promise(
    (_, rej) => (timer = setTimeout(() => rej(new Error("timeout")), ms)),
  );
  try {
    return await Promise.race([p, t]);
  } finally {
    clearTimeout(timer);
  }
}

function gatherFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...gatherFiles(full));
    else if (e.isFile() && full.endsWith(".ts")) out.push(full);
  }
  return out;
}

function extractUrlsFromFile(file) {
  const txt = fs.readFileSync(file, "utf8");
  const matches = txt.match(URL_RE) || [];
  return matches.map((s) => s.replace(/[\),.;]+$/, "")).filter(Boolean);
}

async function checkUrl(url) {
  try {
    // prefer HEAD; fallback to GET on 405
    const res = await timeoutPromise(
      fetch(url, { method: "HEAD" }),
      10000,
    ).catch(async (e) => {
      // try GET as fallback
      return timeoutPromise(fetch(url, { method: "GET" }), 10000);
    });
    return { ok: res.ok, status: res.status, statusText: res.statusText };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
}

async function main() {
  if (typeof fetch !== "function") {
    console.error(
      "Node runtime does not expose global fetch. Use Node 18+ or run via a runtime with fetch.",
    );
    process.exit(2);
  }
  const files = gatherFiles(CONTENT_DIR);
  const urls = new Set();
  for (const f of files) {
    const u = extractUrlsFromFile(f);
    u.forEach((x) => urls.add(x));
  }
  const list = Array.from(urls).sort();
  console.log(`Found ${list.length} unique URLs across ${files.length} files`);
  const results = [];
  for (const url of list) {
    process.stdout.write(`Checking ${url} ... `);
    const r = await checkUrl(url);
    if (r.ok) console.log(`${r.status}`);
    else console.log(`FAIL ${r.status || ""} ${r.error || ""}`);
    results.push({ url, ...r });
  }
  fs.writeFileSync(
    OUT_FILE,
    JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2),
  );
  const broken = results.filter((r) => !r.ok);
  console.log(`\nBroken links: ${broken.length}`);
  if (broken.length > 0)
    console.log(
      broken.map((b) => `${b.url} -> ${b.error || b.status}`).join("\n"),
    );
  process.exit(0);
}

main().catch((e) => {
  console.error(e && e.message ? e.message : e);
  process.exit(1);
});
