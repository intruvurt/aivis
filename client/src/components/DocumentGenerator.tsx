import React from 'react';
import type { ReportResult } from '../lib/reporting/types';
import { generateReport } from '../lib/reporting/ReportEngine';

export default function DocumentGenerator({
  result,
  brandName,
}: {
  result: ReportResult;
  brandName?: string;
}) {
  const withMeta: ReportResult = React.useMemo(
    () => ({
      ...result,
      generatedAt: result.generatedAt ?? new Date().toISOString(),
      metadata: { ...(result.metadata || {}), brandName: brandName || 'AiVIS' },
    }),
    [result, brandName]
  );

  const html = React.useMemo(() => generateReport(withMeta, 'html'), [withMeta]);

  return (
    <div>
      <h2>Preview</h2>
      <iframe
        title="report-preview"
        srcDoc={html}
        style={{ width: '100%', height: 500, border: '1px solid #e5e7eb' }}
      />
    </div>
  );
}
