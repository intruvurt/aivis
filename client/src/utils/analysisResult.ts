import type { AnalysisResponse } from '@aivis/shared-types';

export function hasValidAnalysisResult(
  result: AnalysisResponse | null | undefined
): result is AnalysisResponse {
  if (!result || typeof result !== 'object') return false;

  const url =
    typeof result.url === 'string' && result.url.trim().length > 0
      ? result.url.trim()
      : typeof result.analysis_integrity?.normalized_target_url === 'string'
        ? result.analysis_integrity.normalized_target_url.trim()
        : '';

  const hasAuditIdentity =
    typeof result.audit_id === 'string' ||
    typeof result.request_id === 'string' ||
    typeof result.timeline_scan_id === 'string' ||
    typeof result.analyzed_at === 'string';

  return url.length > 0 && hasAuditIdentity;
}
