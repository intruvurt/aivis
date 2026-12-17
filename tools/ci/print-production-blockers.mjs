#!/usr/bin/env node
// Prints why production verification failed, without printing secret values.
// Reads docs/production-status.json written by tools/production-verify.mjs.
// Shows: failing check ids, names (not values) of missing env keys, and the
// tool's own FAIL / DRIFT lines with anything URL- or credential-shaped redacted.
import fs from "node:fs";
import path from "node:path";

const file = path.resolve(process.argv[2] || "docs/production-status.json");
if (!fs.existsSync(file)) {
  console.log(
    `[blockers] ${path.relative(process.cwd(), file)} not found; nothing to summarise.`,
  );
  process.exit(0);
}

const report = JSON.parse(fs.readFileSync(file, "utf8"));
const redact = (line) =>
  line
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<redacted-url>")
    .replace(/\S+@\S+/g, "<redacted>")
    .replace(/\b(host|password)=\S+/gi, "$1=<redacted>")
    .slice(0, 300);

const interesting =
  /(FAIL|DRIFT|Missing columns|Table:|not set|failed|missing|violation|error)/i;

for (const domain of report.domains || []) {
  for (const check of domain.checks || []) {
    if (check.status === "PASS") continue;
    console.log(
      `\n[blockers] ${domain.name} :: ${check.id} -> ${check.status}`,
    );
    if (check.reason) console.log(`  reason: ${check.reason}`);
    const ev = check.evidence || {};
    if (Array.isArray(ev.missing) && ev.missing.length) {
      console.log(
        `  missing env keys (${ev.missing.length}): ${ev.missing.join(", ")}`,
      );
    }
    if (typeof ev.exitCode === "number")
      console.log(`  exit code: ${ev.exitCode}`);
    const lines = `${ev.stderr || ""}\n${ev.stdout || ""}`
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && interesting.test(l));
    for (const l of lines.slice(0, 12)) console.log(`  ${redact(l)}`);
  }
}
