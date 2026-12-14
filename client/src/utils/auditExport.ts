/**
 * Builds a clean, professionally-structured export object from a raw audit
 * result. Strips internal arrays (full URL lists, raw page HTML, telemetry) and
 * presents only the audit-grade fields a user or client would read. Field names
 * are plain and direct, no marketing phrasing, no filler.
 */

type AnyRecord = Record<string, any>;

function grade(score: number): string {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function pct(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function presentLabel(value: unknown, detail?: string): string {
  const has = typeof value === 'string' ? value.trim().length > 0 : Boolean(value);
  if (!has) return 'absent';
  return detail ? `present, ${detail}` : 'present';
}

export function buildAuditExport(result: AnyRecord): AnyRecord {
  const art = result?.artifact_summary ?? {};
  const sd = art?.structuredData ?? result?.scrape?.structuredData ?? {};
  const sm = art?.sitemap ?? {};
  const lt = art?.llmsTxt ?? {};
  const ev = art?.evidence ?? {};
  const brag = result?.brag_validation ?? {};
  const triple = result?.triple_check ?? null;
  const ap = result?.answer_presence ?? null;
  const mp = result?.multipage_audit ?? null;
  const div = result?.citation_divergence ?? null;

  const composite = Number(result?.visibility_score ?? 0);

  return {
    report: 'AiVIS Cite Ledger, AI Citation Readiness Audit',
    url: result?.url ?? null,
    generated_at: result?.analyzed_at ?? new Date().toISOString(),

    score: {
      composite,
      grade: grade(composite),
      cap: Number(art?.scoreCap ?? art?.score_cap ?? 0) || undefined,
      hard_blockers: Number(art?.hardBlockers ?? art?.hard_blockers ?? 0) || 0,
    },

    engine_readiness: result?.ai_platform_scores ?? {},

    dimensions: Array.isArray(result?.category_grades)
      ? result.category_grades.map((d: AnyRecord) => ({
          area: d.label,
          score: d.score,
          grade: d.grade,
        }))
      : [],

    page_signals: {
      title: art?.title ?? null,
      meta_description: presentLabel(art?.metaDescription),
      canonical: presentLabel(art?.canonical),
      structured_data_blocks: Number(sd?.itemCount ?? sd?.jsonLdCount ?? 0),
      structured_data_types: Array.isArray(sd?.schemaTypes) ? sd.schemaTypes : [],
      robots_txt: presentLabel(art?.robots?.fetched),
      sitemap: presentLabel(
        sm?.present,
        sm?.candidateCount ? `${sm.candidateCount} urls` : undefined
      ),
      llms_txt: presentLabel(
        lt?.present,
        lt?.sectionCount ? `${lt.sectionCount} sections` : undefined
      ),
      word_count: Number(result?.scrape?.wordCount ?? art?.wordCount ?? 0),
      page_load_ms: Number(result?.scrape?.pageLoadMs ?? 0) || undefined,
    },

    evidence: {
      items_examined: Number(ev?.count ?? result?.evidence_count ?? 0),
      contradictions: Number(ev?.contradictions ?? 0),
      signals: Array.isArray(ev?.topItems)
        ? ev.topItems.map((it: AnyRecord) => ({
            signal: it.label ?? it.key,
            status: it.status,
            confidence: it.confidence,
          }))
        : [],
    },

    recommendations: Array.isArray(result?.recommendations)
      ? result.recommendations.map((r: AnyRecord) => ({
          id: r.id,
          priority: r.priority,
          area: r.category,
          title: r.title,
          detail: r.description,
          score_impact: r.impact,
          effort: r.difficulty,
        }))
      : [],

    off_page_presence: ap
      ? {
          queries_tested: Number(ap.queries_tested ?? 0),
          mentions_found: Number(ap.mentions_found ?? 0),
          entity_clarity: Number(ap.entity_clarity_score ?? 0),
          citation_coverage: Number(ap.citation_coverage_score ?? 0),
          authority_alignment: Number(ap.authority_alignment_score ?? 0),
          gaps: Array.isArray(ap.gaps)
            ? ap.gaps.map((g: AnyRecord) => ({ type: g.type, query: g.query, action: g.action }))
            : [],
        }
      : undefined,

    citation_divergence: div
      ? {
          on_page: Number(div.on_page_score ?? 0),
          off_page: Number(div.off_page_score ?? 0),
          delta: Number(div.divergence_delta ?? 0),
          direction: div.direction,
          note: div.explanation,
        }
      : undefined,

    verification: {
      brag_findings: Number(brag?.finding_count ?? result?.brag_findings_count ?? 0),
      brag_coverage: `${pct(brag?.coverage_ratio ?? 1)}%`,
      root_hash: brag?.root_hash ?? null,
      gate_version: brag?.gate_version ?? null,
      triple_check: triple
        ? {
            consensus: triple.consensus_score,
            agreement: triple.agreement_label,
            models_succeeded: triple.models_succeeded,
            per_model: Array.isArray(triple.per_model_scores)
              ? triple.per_model_scores.map((m: AnyRecord) => ({ model: m.model, score: m.score }))
              : [],
          }
        : undefined,
    },

    crawl: mp
      ? {
          tier: mp.tier,
          pages_discovered: Number(mp.site_discovery_count ?? 0),
          pages_audited: Number(mp.pages_checked ?? mp.selected_target_count ?? 0),
          sampling_cap: Number(mp.audit_sampling_cap ?? 0),
        }
      : undefined,
  };
}
