function normalizeSeverity(value) {
    if (value === "critical" || value === "high")
        return "high";
    if (value === "medium")
        return "medium";
    return "low";
}
function confidenceFromScore(score) {
    if (score >= 75)
        return "high";
    if (score >= 45)
        return "medium";
    return "low";
}
export function toAuditReport(result) {
    const blockers = (result.evidence_fix_plan?.issues || []).map((issue, index) => ({
        id: issue.id || `issue_${index + 1}`,
        title: issue.finding,
        severity: normalizeSeverity(issue.severity),
        impactScore: issue.severity === "critical" ? 0.95 : issue.severity === "high" ? 0.8 : issue.severity === "medium" ? 0.55 : 0.3,
        evidenceIds: issue.evidence_ids || [],
        fix: issue.actual_fix,
    }));
    const evidence = (result.evidence_fix_plan?.issues || []).map((issue, index) => ({
        id: issue.evidence_ids?.[0] || `ev_${index + 1}`,
        source: result.url,
        proof: issue.evidence_excerpt || issue.finding,
        description: issue.finding,
        verifiedBy: "parser",
    }));
    const competitorGaps = (result.competitor_hint?.match_reasons || []).slice(0, 3).map((reason, index) => ({
        competitor: `competitor-${index + 1}`,
        advantage: reason,
        missingSignal: "missing source presence",
    }));
    return {
        id: result.audit_id || result.request_id || "audit_report",
        domain: result.url,
        score: result.visibility_score,
        confidence: confidenceFromScore(result.visibility_score),
        blockers,
        evidence,
        competitorGaps,
        createdAt: result.analyzed_at,
    };
}
//# sourceMappingURL=domain.js.map