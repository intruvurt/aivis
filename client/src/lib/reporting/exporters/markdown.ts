import type { ReportResult } from '../types';

export function generateMarkdown(report: ReportResult): string {
    const lines: string[] = [];
    lines.push(`# ${report.title}\n`);
    if (report.url) lines.push(`${report.url}\n`);
    lines.push(`Generated: ${report.generatedAt || new Date().toISOString()}\n`);
    lines.push(`## Summary\n`);
    lines.push(`${report.summary}\n`);

    if (report.metrics && report.metrics.length) {
        lines.push(`## Metrics\n`);
        lines.push(`| Metric | Value |`);
        lines.push(`|---|---|`);
        report.metrics.forEach((m) => lines.push(`| ${m.name} | ${m.value} |`));
        lines.push('\n');
    }

    if (report.findings && report.findings.length) {
        lines.push(`## Findings\n`);
        report.findings.forEach((f) => {
            lines.push(`### ${f.severity.toUpperCase()} - ${f.title}\n`);
            lines.push(`${f.description}\n`);
            if (f.recommendation) {
                lines.push(`Recommendation:\n${f.recommendation}\n`);
            }
        });
    }

    return lines.join('\n');
}
