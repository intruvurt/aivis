import type { ReportResult } from '../types';

export function generateTXT(report: ReportResult): string {
    const parts: string[] = [];
    parts.push(report.title);
    parts.push('='.repeat(40));
    if (report.url) {
        parts.push(`URL: ${report.url}`);
    }
    parts.push('\nSUMMARY\n-------');
    parts.push(report.summary);

    if (report.findings && report.findings.length) {
        parts.push('\nFINDINGS\n--------');
        report.findings.forEach((f) => {
            parts.push(`\n[${f.severity.toUpperCase()}] ${f.title}`);
            parts.push(f.description);
            if (f.recommendation) parts.push(`Recommendation: ${f.recommendation}`);
        });
    }

    return parts.join('\n\n');
}
