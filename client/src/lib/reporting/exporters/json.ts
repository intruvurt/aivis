import type { ReportResult } from '../types';

export function generateJSON(report: ReportResult): string {
    return JSON.stringify({ generatedAt: new Date().toISOString(), report }, null, 2);
}
