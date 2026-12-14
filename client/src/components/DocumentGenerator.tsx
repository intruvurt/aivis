import React from 'react';
import type { AnalysisResponse } from '@aivis/shared-types';
import type { ReportResult } from '../lib/reporting/types';
import { generateReport } from '../lib/reporting/ReportEngine';

export default function DocumentGenerator({
  result,
  brandName,
}: {
  result: AnalysisResponse;
  brandName?: string;
}) {
  const withMeta: ReportResult = React.useMemo(() => {
    const base: ReportResult = {
      title: result.metadata?.title ? String(result.metadata.title) : 'AiVIS Cite Ledger Report',
      url: result.url,
      summary: result.summary,
      metrics: [
        {
          name: 'Visibility Score',
          value: result.visibility_score,
          score: result.visibility_score,
        },
      ],
      metadata: { ...(result.metadata || {}), brandName: brandName || 'AiVIS' },
    };
    return {
      ...base,
      generatedAt: result.analyzed_at ?? new Date().toISOString(),
    };
  }, [result, brandName]);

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
