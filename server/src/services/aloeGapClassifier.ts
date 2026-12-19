/**
 * aloeGapClassifier.ts
 *
 * One place that turns an audit's stored recommendations into the four ALOE
 * gap types. The home dashboard (/api/aloe/dashboard) and Citation Gaps
 * (/api/aloe/gaps) both use it, so the two pages count the same gaps from the
 * same audit. Before this, Home counted every uncited citation test as a gap
 * of one guessed type ("Missing schema 20") while Citation Gaps showed 0.
 *
 * Counts come only from recommendations the audit actually stored. No
 * recommendations means zero gaps and evidence_status says so.
 */

export type AloeGapType = 'structure_missing' | 'weak_claims' | 'missing_schema' | 'entity_confusion';

export interface AloeGapGroup {
  gap_type: AloeGapType;
  label: string;
  count: number;
  severity: 'high' | 'medium';
  description: string;
  fix_strategy: string;
  fix_label: string;
  /** Titles of the recommendations counted, for display. */
  examples: string[];
  /** Evidence ids cited by the counted recommendations, deduplicated. */
  evidence_ids: string[];
}

export interface AloeGapSummary {
  total_gaps: number;
  by_type: AloeGapGroup[];
  evidence_status: 'ledger_derived' | 'no_completed_audit_recommendations';
}

const GAP_DEFS: Array<Omit<AloeGapGroup, 'count' | 'examples' | 'evidence_ids'> & { match: RegExp }> = [
  {
    gap_type: 'structure_missing',
    label: 'Structure Issues',
    severity: 'high',
    description: 'Pages lack answer-first structure that AI models can extract',
    fix_strategy: 'inject_answer_block',
    fix_label: 'Add Answer Block + Summary Bullets',
    match: /structure|heading|h1|answer.?block|tldr|summary/i,
  },
  {
    gap_type: 'weak_claims',
    label: 'Weak Claims',
    severity: 'medium',
    description: 'Claims lack numbers, comparisons, or verifiable specifics',
    fix_strategy: 'strengthen_claims',
    fix_label: 'Add Quantified Evidence + Source Citations',
    match: /claim|evidence|specificity|proof|vague|weak/i,
  },
  {
    gap_type: 'missing_schema',
    label: 'Missing Schema',
    severity: 'high',
    description: 'FAQPage, HowTo, and Article schema absent or incomplete',
    fix_strategy: 'inject_faq_schema',
    fix_label: 'Inject FAQPage + HowTo Schema',
    match: /schema|json-ld|faq|structured.?data/i,
  },
  {
    gap_type: 'entity_confusion',
    label: 'Entity Confusion',
    severity: 'medium',
    description: 'AI cannot disambiguate brand entity from similar concepts',
    fix_strategy: 'clarify_entity',
    fix_label: 'Add Entity Clarity Block + Knowledge Graph Signals',
    match: /entity|clarity|brand|identity|disambiguation/i,
  },
];

function recText(rec: any): string {
  // Missing fields used to concatenate as "undefinedundefined", which matched nothing
  // but also hid that a recommendation had no text at all.
  return `${String(rec?.title ?? '')} ${String(rec?.description ?? '')}`.trim();
}

/**
 * Classify stored audit recommendations into gap groups.
 * A recommendation can count toward more than one group, as before.
 */
export function classifyAuditGaps(recommendations: unknown): AloeGapSummary {
  const recs: any[] = Array.isArray(recommendations)
    ? recommendations.filter((r) => r && typeof r === 'object' && recText(r).length > 0)
    : [];

  const byType: AloeGapGroup[] = GAP_DEFS.map(({ match, ...def }) => {
    const hits = recs.filter((r) => match.test(recText(r)));
    const evidenceIds = new Set<string>();
    for (const r of hits) {
      if (Array.isArray(r.evidence_ids)) {
        for (const id of r.evidence_ids) if (typeof id === 'string' && id) evidenceIds.add(id);
      }
    }
    return {
      ...def,
      count: hits.length,
      examples: hits.slice(0, 3).map((r) => String(r.title ?? '')).filter(Boolean),
      evidence_ids: Array.from(evidenceIds).slice(0, 20),
    };
  });

  return {
    total_gaps: byType.reduce((sum, g) => sum + g.count, 0),
    by_type: byType,
    evidence_status: recs.length > 0 ? 'ledger_derived' : 'no_completed_audit_recommendations',
  };
}

/** Lower-case host of a URL without a leading www., or null when it isn't a URL. */
export function hostOfAuditUrl(url: unknown): string | null {
  const raw = String(url ?? '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return host || null;
  } catch {
    return null;
  }
}
