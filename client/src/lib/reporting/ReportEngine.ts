import type { ReportResult, ReportFormat } from './types';
import { generateHTML } from './exporters/html';
import { generateMarkdown } from './exporters/markdown';
import { generateTXT } from './exporters/txt';
import { generateCSV } from './exporters/csv';
import { generateJSON } from './exporters/json';

export function generateReport(report: ReportResult, format: ReportFormat): string {
    switch (format) {
        case 'html':
            return generateHTML(report);
        case 'markdown':
            return generateMarkdown(report);
        case 'txt':
            return generateTXT(report);
        case 'csv':
            return generateCSV(report);
        case 'json':
            return generateJSON(report);
        default:
            return generateJSON(report);
    }
}
