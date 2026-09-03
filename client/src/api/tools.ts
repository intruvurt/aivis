/**
 * api/tools.ts — Server diagnostics tools (headers, schema, robots, language, AI-files)
 */
import { apiFetch } from './core.js';

export interface ServerHeadersCheckResult {
    headers: Record<string, string>;
    issues: string[];
}

export function checkServerHeaders(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: ServerHeadersCheckResult }>(
        '/api/tools/server-headers-check',
        { method: 'POST', body: JSON.stringify(payload) },
    );
}

export function checkSchemaMarkup(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: unknown }>('/api/tools/schema-validator', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkRobotsAccess(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: unknown }>('/api/tools/robots-checker', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkContentExtractability(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: unknown }>('/api/tools/content-extractability', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkLanguage(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: unknown }>('/api/tools/language-checker', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function generateAIFiles(payload: { url: string }) {
    return apiFetch<{ success: boolean; jobId: string }>('/api/tools/ai-files-generator', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function getAIFilesGenerationJob(jobId: string) {
    return apiFetch<{
        success: boolean;
        job: {
            status: 'pending' | 'crawling_sitemap' | 'crawling_pages' | 'generating' | 'completed' | 'error';
            progress: number;
            message: string;
            files?: Record<string, string>;
            errors?: string[];
            crawledPages?: Array<{ url: string; success: boolean; priority: number }>;
        };
    }>(`/api/tools/ai-files-generator?jobId=${encodeURIComponent(jobId)}`, { method: 'GET' });
}
