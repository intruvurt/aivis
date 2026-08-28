import fs from "node:fs";
const t = fs.readFileSync(new URL("./guest-run.txt", import.meta.url), "utf8");
// The FINAL line was truncated at 8000 chars and contains a newline in scrape.body.
// Find the FINAL marker and read until the next "DONE" line.
const i = t.indexOf("FINAL ");
const e = t.indexOf("\nDONE ");
const raw = t.slice(i + 6, e);
// The JSON is truncated (slice(0,8000)) so it's not valid JSON. Instead, extract
// key fields via regex on the raw text.
const get = (key) => {
  const m = raw.match(
    new RegExp('"' + key + '":(\\[|\\{|"|null|true|false|[0-9.]+)'),
  );
  return m ? m[1] : null;
};
const out = {
  has_score_snapshot: raw.includes('"score_snapshot"'),
  has_calculation_hash: raw.includes("calculationHash"),
  has_dimensions: raw.includes('"dimensions"'),
  has_category_grades: raw.includes("category_grades"),
  has_recommendations: raw.includes('"recommendations"'),
  has_fix_roadmap: raw.includes("fix_roadmap"),
  has_competitive_gap: raw.includes("competitive_gap"),
  has_llm_visibility: raw.includes("llm_visibility"),
  has_evidence_manifest: raw.includes("evidence_manifest"),
  has_citation_results: raw.includes("citation_results"),
  has_crawl_results: raw.includes("crawl_results"),
  has_schema_findings: raw.includes("schema_findings"),
  has_content_findings: raw.includes("content_findings"),
  has_technical_findings: raw.includes("technical_findings"),
  visibility_score: get("visibility_score"),
  error: raw.match(/"error":"([^"]+)"/)?.[1] || null,
  scoring_status: raw.match(/"scoring_status":"([^"]+)"/)?.[1] || null,
  ai_platform_basis: raw.match(/"ai_platform_basis":"([^"]+)"/)?.[1] || null,
  degraded: raw.match(/"degraded":(true|false)/)?.[1] || null,
  success: raw.match(/"success":(true|false)/)?.[1] || null,
  raw_length: raw.length,
};
fs.writeFileSync(
  new URL("./guest-analysis.json", import.meta.url),
  JSON.stringify(out, null, 2),
);
console.log(JSON.stringify(out, null, 2));
