import type { EvidenceItem } from './evidenceLedger.js';

/**
 * Build content_highlights from real evidence items.
 * Frontend AuditReportCard reads `content_highlights` and uses it as a
 * fallback when `category_grades` is empty. Without this, the card returns
 * null and the user sees an empty report.
 */
export function buildContentHighlightsFromEvidence(
  items: Array<EvidenceItem | Record<string, unknown>>,
): Array<Record<string, unknown>> {
  if (!Array.isArray(items) || items.length === 0) return [];
  // Shape matches shared ContentHighlight (area/found/status/note/source_id),
  // which AuditReportCard renders. Only items with a real evidence ID are used.
  const AREA: Array<[RegExp, string]> = [
    [/heading/i, 'heading'],
    [/schema|structured|json_?ld|product|offer|rating|breadcrumb/i, 'schema'],
    [/meta|title|description|og_|twitter|canonical|lang|hreflang/i, 'meta'],
    [/word|content|tldr|question|image|alt/i, 'content'],
  ];
  const STATUS: Record<string, string> = { present: 'good', partial: 'warning', absent: 'missing', error: 'warning' };
  const summarize = (value: unknown): string => {
    if (value === null || value === undefined) return 'Not found on the page';
    if (typeof value === 'string') return value.slice(0, 200);
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    try {
      return JSON.stringify(value).slice(0, 200);
    } catch {
      return 'Collected';
    }
  };
  const rank: Record<string, number> = { missing: 0, warning: 1, good: 2 };
  return items
    .map((item) => item as Record<string, unknown>)
    .filter((ev) => typeof ev.evidence_id === 'string' && ev.evidence_id)
    .map((ev) => {
      const key = String(ev.key || '');
      const category = String(ev.category || '');
      const area = AREA.find(([re]) => re.test(key) || re.test(category))?.[1] || 'technical';
      const status = STATUS[String(ev.status || '')] || 'warning';
      const notes = Array.isArray(ev.notes) ? (ev.notes as unknown[]).map(String).filter(Boolean) : [];
      const label = String(ev.label || key || category || 'Signal');
      return {
        area,
        found: `${label}: ${summarize(ev.value)}`,
        status,
        note: notes[0] || label,
        source_id: String(ev.evidence_id),
        // Legacy fields kept for older readers.
        category,
        title: label,
        severity: status === 'missing' ? 'high' : status === 'warning' ? 'medium' : 'info',
        evidence_id: String(ev.evidence_id),
      };
    })
    .sort((a, b) => (rank[a.status] ?? 1) - (rank[b.status] ?? 1))
    .slice(0, 12);
}

