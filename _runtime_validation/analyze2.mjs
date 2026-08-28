import fs from "node:fs";
const t = fs.readFileSync(new URL("./guest-run.txt", import.meta.url), "utf8");
const i = t.indexOf("FINAL ");
const e = t.indexOf("\nDONE");
const j = JSON.parse(t.slice(i + 6, e));
const r = j.result || {};
const out = {
  top_level_keys: Object.keys(r),
  visibility_score: r.visibility_score,
  canonical_visibility_score: r.canonical_visibility_score,
  visibility_score_preliminary: r.visibility_score_preliminary,
  visibility_score_is_preliminary: r.visibility_score_is_preliminary,
  scoring_status: r.scoring_status,
  score_commit: r.score_commit,
  has_score_snapshot: !!r.score_snapshot,
  score_snapshot: r.score_snapshot || null,
  ai_platform_basis: r.ai_platform_basis,
  ai_platform_scores: r.ai_platform_scores,
  error: r.error,
  degraded: r.degraded,
  success: r.success,
  evidence_health: r.evidence_health,
  has_evidence_manifest: !!r.evidence_manifest,
  has_citation_results: !!r.citation_results,
  has_crawl_results: !!r.crawl_results,
  has_schema_findings: !!r.schema_findings,
  has_content_findings: !!r.content_findings,
  has_technical_findings: !!r.technical_findings,
  has_recommendations: !!r.recommendations,
  has_fix_roadmap: !!r.fix_roadmap,
  has_competitive_gap: !!r.competitive_gap,
  has_llm_visibility: !!r.llm_visibility,
  has_category_grades: !!r.category_grades,
  has_dimensions: !!r.dimensions,
};
fs.writeFileSync(
  new URL("./guest-analysis.json", import.meta.url),
  JSON.stringify(out, null, 2),
);
console.log(JSON.stringify(out, null, 2));
