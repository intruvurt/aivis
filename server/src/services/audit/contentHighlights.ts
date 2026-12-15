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


/** Bound a collected value for storage on the audit: short strings, short lists. */
function boundValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => boundValue(v, depth + 1));
  if (typeof value === 'object') {
    if (depth >= 2) return '[object]';
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 25)) out[k] = boundValue(v, depth + 1);
    return out;
  }
  return String(value);
}

export interface EvidenceRecord {
  evidence_id: string;
  key: string;
  label: string;
  category: string;
  status: string;
  /** What was actually collected from the site (bounded copy). */
  value: unknown;
  notes: string[];
  selector?: string;
  source?: string;
}

/**
 * Every evidence item collected for this audit, so each finding can show the
 * proof behind it (e.g. the actual scraped H1 text), not just an evidence ID.
 */
export function buildEvidenceRecords(items: Array<EvidenceItem | Record<string, unknown>>): EvidenceRecord[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => item as Record<string, unknown>)
    .filter((ev) => typeof ev.evidence_id === 'string' && ev.evidence_id)
    .slice(0, 80)
    .map((ev) => ({
      evidence_id: String(ev.evidence_id),
      key: String(ev.key || ''),
      label: String(ev.label || ev.key || 'Signal'),
      category: String(ev.category || ''),
      status: String(ev.status || 'unknown'),
      value: boundValue(ev.value),
      notes: Array.isArray(ev.notes) ? (ev.notes as unknown[]).map(String).filter(Boolean).slice(0, 5) : [],
      ...(typeof ev.selector === 'string' && ev.selector ? { selector: ev.selector.slice(0, 200) } : {}),
      ...(typeof ev.source === 'string' && ev.source ? { source: ev.source.slice(0, 300) } : {}),
    }));
}
