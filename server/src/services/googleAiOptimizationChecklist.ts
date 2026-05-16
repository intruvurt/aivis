type ChecklistSeverity = 'critical' | 'high' | 'medium';
type ChecklistStatus = 'pass' | 'partial' | 'fail';

type ChecklistItem = {
  id: string;
  label: string;
  severity: ChecklistSeverity;
  status: ChecklistStatus;
  detail: string;
};

type ChecklistAggregateStatus = 'pass' | 'conditional_pass' | 'fail';

export type GoogleAiOptimizationChecklist = {
  version: string;
  source: string;
  checklist_score: number;
  checklist_status: ChecklistAggregateStatus;
  critical_failures: string[];
  failed_items: string[];
  remediation_order: string[];
  items: ChecklistItem[];
};

function toNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function statusFromBoolean(ok: boolean, detail: string, failDetail: string): { status: ChecklistStatus; detail: string } {
  return ok ? { status: 'pass', detail } : { status: 'fail', detail: failDetail };
}

export function computeGoogleAiOptimizationChecklist(input: {
  url?: string;
  data?: {
    html?: string;
    body?: string;
    title?: string;
    canonical?: string;
    wordCount?: number;
    images?: number;
    headings?: {
      h1?: string[];
      h2?: string[];
    };
  };
  technical_signals?: {
    status_code?: number;
    response_time_ms?: number;
    https_enabled?: boolean;
    has_canonical?: boolean;
    image_count?: number;
  };
  schema_markup?: {
    json_ld_count?: number;
  };
  content_analysis?: {
    word_count?: number;
    has_meta_description?: boolean;
    has_proper_h1?: boolean;
    headings?: {
      h2?: number;
    };
  };
  javascript_detection?: {
    classification?: string;
    has_primary_content_in_html?: boolean;
  };
}): GoogleAiOptimizationChecklist {
  const url = String(input.url || '').trim();
  const html = String(input.data?.html || '').trim();
  const body = String(input.data?.body || '').trim();

  const statusCode = toNumber(input.technical_signals?.status_code, 200);
  const responseTimeMs = toNumber(input.technical_signals?.response_time_ms, 0);
  const hasHttps =
    typeof input.technical_signals?.https_enabled === 'boolean'
      ? input.technical_signals.https_enabled
      : /^https:\/\//i.test(url);

  const hasCanonical =
    Boolean(input.data?.canonical) ||
    Boolean(input.technical_signals?.has_canonical);

  const wordCount = Math.max(
    toNumber(input.content_analysis?.word_count, 0),
    toNumber(input.data?.wordCount, 0),
    body ? body.split(/\s+/g).filter(Boolean).length : 0,
  );

  const h1Count =
    (Array.isArray(input.data?.headings?.h1) ? input.data?.headings?.h1.length : 0) ||
    (input.content_analysis?.has_proper_h1 ? 1 : 0);
  const h2Count =
    (Array.isArray(input.data?.headings?.h2) ? input.data?.headings?.h2.length : 0) ||
    toNumber(input.content_analysis?.headings?.h2, 0);

  const hasMetaDescription = Boolean(input.content_analysis?.has_meta_description);
  const imageCount = Math.max(
    toNumber(input.technical_signals?.image_count, 0),
    toNumber(input.data?.images, 0),
  );
  const jsonLdCount = toNumber(input.schema_markup?.json_ld_count, 0);

  const jsClassification = String(input.javascript_detection?.classification || '').toLowerCase();
  const hasPrimaryContentInHtml =
    typeof input.javascript_detection?.has_primary_content_in_html === 'boolean'
      ? input.javascript_detection.has_primary_content_in_html
      : html.length > 0 && wordCount >= 120;

  const items: ChecklistItem[] = [];

  const check1 = statusFromBoolean(
    statusCode >= 200 && statusCode < 400,
    'Page returns a successful status suitable for indexing/snippets.',
    `Page returned status ${statusCode}, which harms eligibility.`,
  );
  items.push({ id: 'index_snippet_eligibility', label: 'Index and snippet eligibility', severity: 'critical', ...check1 });

  const check2 = statusFromBoolean(
    html.length > 0 || body.length > 0 || wordCount > 0,
    'Crawl-accessible content was extracted.',
    'No crawl-accessible content detected from this page.',
  );
  items.push({ id: 'crawl_accessibility', label: 'Crawl accessibility', severity: 'critical', ...check2 });

  const jsOk = hasPrimaryContentInHtml || jsClassification === 'static_indexable';
  const check3 = statusFromBoolean(
    jsOk,
    'Primary content appears in indexable HTML/rendered output.',
    'Content appears JS-dependent and weak in initial crawlable HTML.',
  );
  items.push({ id: 'js_rendering_safety', label: 'JavaScript rendering safety', severity: 'critical', ...check3 });

  const uniqueStatus: ChecklistStatus = wordCount >= 800 ? 'pass' : wordCount >= 400 ? 'partial' : 'fail';
  items.push({
    id: 'unique_non_commodity',
    label: 'Unique non-commodity content',
    severity: 'high',
    status: uniqueStatus,
    detail:
      uniqueStatus === 'pass'
        ? `Content depth (${wordCount} words) supports non-commodity coverage.`
        : uniqueStatus === 'partial'
          ? `Content depth is moderate (${wordCount} words); strengthen originality and evidence density.`
          : `Content depth is thin (${wordCount} words); increase unique, evidence-backed material.`,
  });

  const structureSignals = Number(h1Count > 0) + Number(h2Count >= 2) + Number(hasMetaDescription);
  const structureStatus: ChecklistStatus = structureSignals >= 3 ? 'pass' : structureSignals === 2 ? 'partial' : 'fail';
  items.push({
    id: 'people_first_structure',
    label: 'People-first structure',
    severity: 'high',
    status: structureStatus,
    detail:
      structureStatus === 'pass'
        ? 'Title/description/headings provide strong human-readable structure.'
        : structureStatus === 'partial'
          ? 'Structure is present but incomplete (heading/meta gaps remain).'
          : 'Page structure is weak (missing key heading/meta signals).',
  });

  const mediaStatus: ChecklistStatus = imageCount >= 2 ? 'pass' : imageCount === 1 ? 'partial' : 'fail';
  items.push({
    id: 'media_support_quality',
    label: 'Media support quality',
    severity: 'medium',
    status: mediaStatus,
    detail:
      mediaStatus === 'pass'
        ? `Media support detected (${imageCount} images).`
        : mediaStatus === 'partial'
          ? 'Limited media support detected.'
          : 'No supporting media detected on-page.',
  });

  const perfStatus: ChecklistStatus = responseTimeMs <= 0 ? 'partial' : responseTimeMs <= 2500 ? 'pass' : responseTimeMs <= 4500 ? 'partial' : 'fail';
  items.push({
    id: 'page_experience_baseline',
    label: 'Page experience baseline',
    severity: 'high',
    status: perfStatus,
    detail:
      responseTimeMs <= 0
        ? 'Performance metric unavailable; treat as needs verification.'
        : perfStatus === 'pass'
          ? `Response time (${responseTimeMs}ms) is within target range.`
          : perfStatus === 'partial'
            ? `Response time (${responseTimeMs}ms) needs improvement.`
            : `Response time (${responseTimeMs}ms) is poor for search UX.`,
  });

  const duplicateCheck = statusFromBoolean(
    hasCanonical,
    'Canonical signal present for duplicate-control hygiene.',
    'Canonical signal missing; duplicate-control risk remains.',
  );
  items.push({ id: 'duplicate_control', label: 'Duplicate content control', severity: 'critical', ...duplicateCheck });

  const schemaStatus: ChecklistStatus = jsonLdCount > 0 ? 'pass' : 'partial';
  items.push({
    id: 'structured_data_support',
    label: 'Structured data support',
    severity: 'medium',
    status: schemaStatus,
    detail:
      schemaStatus === 'pass'
        ? `Structured data detected (${jsonLdCount} JSON-LD blocks).`
        : 'No JSON-LD detected; not mandatory, but recommended for rich-result support.',
  });

  const localCommerceStatus: ChecklistStatus = hasHttps ? 'partial' : 'fail';
  items.push({
    id: 'local_commerce_completeness',
    label: 'Local/commerce completeness (when applicable)',
    severity: 'medium',
    status: localCommerceStatus,
    detail:
      localCommerceStatus === 'partial'
        ? 'Requires business profile or merchant feed verification when business model applies.'
        : 'HTTPS missing; local/commerce trust posture fails baseline.',
  });

  const criticalFailures = items
    .filter((item) => item.severity === 'critical' && item.status === 'fail')
    .map((item) => item.id);

  const failedItems = items
    .filter((item) => item.status === 'fail')
    .map((item) => item.id);

  const scoreRaw = items.reduce((acc, item) => {
    if (item.status === 'pass') return acc + 1;
    if (item.status === 'partial') return acc + 0.5;
    return acc;
  }, 0);
  const checklistScore = Math.max(0, Math.min(10, Number(scoreRaw.toFixed(1))));

  const checklistStatus: ChecklistAggregateStatus =
    criticalFailures.length > 0
      ? 'fail'
      : checklistScore >= 8
        ? 'pass'
        : checklistScore >= 6
          ? 'conditional_pass'
          : 'fail';

  const remediationOrder = items
    .filter((item) => item.status !== 'pass')
    .sort((a, b) => {
      const weight = (severity: ChecklistSeverity) =>
        severity === 'critical' ? 3 : severity === 'high' ? 2 : 1;
      return weight(b.severity) - weight(a.severity);
    })
    .slice(0, 3)
    .map((item) => item.id);

  return {
    version: '2026-05-16',
    source: 'google_search_ai_optimization_guide',
    checklist_score: checklistScore,
    checklist_status: checklistStatus,
    critical_failures: criticalFailures,
    failed_items: failedItems,
    remediation_order: remediationOrder,
    items,
  };
}
