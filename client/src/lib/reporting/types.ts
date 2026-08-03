export type ReportSection = {
    heading: string;
    content: string;
};

export type ReportMetric = {
    name: string;
    value: string | number;
    score?: number;
};

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low';

export type ReportFinding = {
    severity: FindingSeverity;
    title: string;
    description: string;
    recommendation?: string;
};

export type ReportResult = {
    title: string;
    url?: string;
    generatedAt?: string;
    summary: string;
    metrics?: ReportMetric[];
    sections?: ReportSection[];
    findings?: ReportFinding[];
    metadata?: Record<string, string>;
};

export type ReportFormat =
    | 'html'
    | 'markdown'
    | 'txt'
    | 'csv'
    | 'json';
