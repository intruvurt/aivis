import fs from "node:fs";
const t = fs.readFileSync(new URL("./guest-run.txt", import.meta.url), "utf8");
const idx = t.indexOf("FINAL ");
const end = t.indexOf("\nDONE");
const j = JSON.parse(t.slice(idx + 6, end));
fs.writeFileSync(
  new URL("./guest-result.json", import.meta.url),
  JSON.stringify(j, null, 2),
);
const r = j.result || {};
console.log("TOP KEYS:", Object.keys(r).join(", "));
console.log(
  "score fields:",
  JSON.stringify(
    Object.keys(r).filter((k) => /score|visibility|dimension|weight/i.test(k)),
  ),
);
console.log("degraded:", r.degraded, "audit_id:", r.audit_id);
