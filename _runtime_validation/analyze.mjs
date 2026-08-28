import fs from "node:fs";
const t = fs.readFileSync(new URL("./guest-run.txt", import.meta.url), "utf8");
const i = t.indexOf("FINAL ");
const e = t.indexOf("\nDONE");
const j = JSON.parse(t.slice(i + 6, e));
const r = j.result || {};
const out = {
  visibility_score: r.visibility_score,
  canonical_visibility_score: r.canonical_visibility_score,
  visibility_score_preliminary: r.visibility_score_preliminary,
  visibility_score_is_preliminary: r.visibility_score_is_preliminary,
  scoring_status: r.scoring_status,
  score_commit: r.score_commit,
  score_snapshot: r.score_snapshot,
  ai_platform_basis: r.ai_platform_basis,
  ai_platform_scores: r.ai_platform_scores,
  error: r.error,
  degraded: r.degraded,
  success: r.success,
  evidence_health: r.evidence_health,
  signal_provenance: r.signal_provenance,
  evidence_metrics: r.evidence_metrics,
  category_grades: r.category_grades,
  dimensions: r.dimensions,
  recommendations_count: Array.isArray(r.recommendations)
    ? r.recommendations.length
    : null,
  fix_roadmap: r.fix_roadmap ? "present" : null,
  competitive_gap: r.competitive_gap ? "present" : null,
  llm_visibility: r.llm_visibility ? "present" : null,
  top_level_keys: Object.keys(r),
};
fs.writeFileSync(
  new URL("./guest-analysis.json", import.meta.url),
  JSON.stringify(out, null, 2),
);
console.log("WROTE guest-analysis.json");
console.log("visibility_score:", r.visibility_score);
console.log("error:", r.error);
console.log("score_snapshot present:", !!r.score_snapshot);
console.log("ai_platform_basis:", r.ai_platform_basis);
console.log("ai_platform_scores:", JSON.stringify(r.ai_platform_scores));
