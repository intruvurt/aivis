/**
 * api/tools.ts — Server diagnostics tools (headers, schema, robots, language, AI-files)
 */
import { apiFetch } from './core.js';
import type { ServerHeadersCheckResult } from '@aivis/shared-types';

export type { ServerHeadersCheckResult };

export function checkServerHeaders(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: ServerHeadersCheckResult }>(
        '/api/tools/server-headers-check',
        { method: 'POST', body: JSON.stringify(payload) },
    );
}

export function checkSchemaMarkup<T = unknown>(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: T }>('/api/tools/schema-validator', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkRobotsAccess<T = unknown>(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: T }>('/api/tools/robots-checker', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkContentExtractability<T = unknown>(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: T }>('/api/tools/content-extractability', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkLanguage<T = unknown>(payload: { url: string }) {
    return apiFetch<{ success: boolean; result: T }>('/api/tools/language-checker', {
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
