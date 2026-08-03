import type { ReportResult } from '../types';

export function generateCSV(report: ReportResult): string {
    const rows: string[][] = [];
    rows.push(['Type', 'Name', 'Value']);
    rows.push(['Report', report.title || '', '']);
    rows.push(['URL', report.url || '', '']);

    (report.metrics || []).forEach((m) => {
        rows.push(['Metric', m.name, String(m.value)]);
    });

    (report.findings || []).forEach((f) => {
        rows.push(['Finding', f.title, f.severity]);
    });

    return rows
        .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
        .join('\n');
}
