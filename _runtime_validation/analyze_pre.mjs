import fs from "node:fs";
const t = fs.readFileSync(new URL("./guest-run.txt", import.meta.url), "utf8");
// Each "FINAL" entry is followed by a JSON blob (truncated to 8000 chars).
// The harness writes `FINAL <json>\nDONE` per scan. Find the LAST complete-enough entry.
const finalBlocks = [];
const re = /FINAL (\{[^\n]+)\nDONE/g;
let m;
while ((m = re.exec(t)) !== null) {
  finalBlocks.push(m[1]);
}
const out = { total_blocks: finalBlocks.length, blocks: [] };
for (const raw of finalBlocks) {
  const grab = (pattern) => {
    const m = raw.match(pattern);
    return m ? m[1] : null;
  };
  out.blocks.push({
    raw_length: raw.length,
    has_error_field: /"error":\s*"/.test(raw),
    error_value: grab(/"error":\s*"([^"]+)"/),
    degraded: grab(/"degraded":\s*(true|false)/),
    success: grab(/"success":\s*(true|false)/),
    scoring_status: grab(/"scoring_status":\s*"([^"]+)"/),
    ai_platform_basis: grab(/"ai_platform_basis":\s*"([^"]+)"/),
    ai_platform_scores: (raw.match(/"ai_platform_scores":\s*\{[^}]+\}/) || [
      null,
    ])[0],
    has_score_snapshot: raw.includes('"score_snapshot"'),
    has_calculation_hash: raw.includes('"calculationHash"'),
    has_dimensions: raw.includes('"dimensions"'),
    visibility_score: grab(/"visibility_score":\s*(\d+)/),
    audited_url: grab(/"url":\s*"([^"]+)"/),
    audited_at: grab(/"analyzed_at":\s*"([^"]+)"/),
  });
}
fs.writeFileSync(
  new URL("./guest-analysis-pre.json", import.meta.url),
  JSON.stringify(out, null, 2),
);
console.log(JSON.stringify(out, null, 2));
