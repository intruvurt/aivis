/**
 * api/tools.ts — Public diagnostic tool API client.
 *
 * Each route function is bound to its known shared response DTO. No public
 * route helper defaults a generic result type to `unknown`: the transport
 * layer encodes the endpoint contract so callers receive a concrete, narrowable
 * type. The server currently emits the legacy envelope
 * (`{ success: boolean; result?: T; error?: string }`), so we return
 * `LegacyToolResponse<T>` from `@aivis/shared-types`. The destination contract
 * remains the discriminated `ToolResponse<T>` union where a success state
 * guarantees `result` and a failure state guarantees a typed `error`.
 */
import { apiFetch } from './core.js';
import type {
  AIFilesGenerationJob,
  AIFilesJobResponse,
  ContentExtractabilityApiResponse,
  ContentExtractabilityResult,
  GenerateAIFilesResponse,
  LanguageCheckResult,
  LanguageCheckerApiResponse,
  RobotsAccessResult,
  RobotsCheckerApiResponse,
  SchemaValidationResult,
  SchemaValidatorApiResponse,
  ServerHeadersCheckApiResponse,
  ServerHeadersCheckResult,
} from '@aivis/shared-types';

export type {
  AIFilesGenerationJob,
  AIFilesGenerationStatus,
  AIFilesJobResponse,
  ContentExtractabilityApiResponse,
  ContentExtractabilityResult,
  GenerateAIFilesResponse,
  LanguageCheckResult,
  LanguageCheckerApiResponse,
  LanguageHreflangTag,
  RobotsAccessResult,
  RobotsBotDirective,
  RobotsCheckerApiResponse,
  SchemaValidationResult,
  SchemaValidatorApiResponse,
  ServerHeadersCheckApiResponse,
  ServerHeadersCheckResult,
  ToolFailure,
  ToolFailureCode,
  ToolResponse,
} from '@aivis/shared-types';

export function checkServerHeaders(
  payload: { url: string },
): Promise<ServerHeadersCheckApiResponse> {
    return apiFetch<ServerHeadersCheckApiResponse>(
        '/api/tools/server-headers-check',
        { method: 'POST', body: JSON.stringify(payload) },
    );
}

export function checkSchemaMarkup(
  payload: { url: string },
): Promise<SchemaValidatorApiResponse> {
    return apiFetch<SchemaValidatorApiResponse>('/api/tools/schema-validator', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkRobotsAccess(
  payload: { url: string },
): Promise<RobotsCheckerApiResponse> {
    return apiFetch<RobotsCheckerApiResponse>('/api/tools/robots-checker', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkContentExtractability(
  payload: { url: string },
): Promise<ContentExtractabilityApiResponse> {
    return apiFetch<ContentExtractabilityApiResponse>('/api/tools/content-extractability', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function checkLanguage(
  payload: { url: string },
): Promise<LanguageCheckerApiResponse> {
    return apiFetch<LanguageCheckerApiResponse>('/api/tools/language-checker', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function generateAIFiles(
  payload: { url: string },
): Promise<GenerateAIFilesResponse> {
    return apiFetch<GenerateAIFilesResponse>('/api/tools/ai-files-generator', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export function getAIFilesGenerationJob(jobId: string): Promise<AIFilesJobResponse> {
    return apiFetch<AIFilesJobResponse>(
        `/api/tools/ai-files-generator?jobId=${encodeURIComponent(jobId)}`,
        { method: 'GET' },
    );
}
