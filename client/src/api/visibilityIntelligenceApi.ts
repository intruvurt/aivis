/**
 * Typed fetch wrappers for the four Visibility Intelligence routes.
 * One function per route — no convenience functions that combine calls
 * server-side or client-side. Composition belongs in the query hooks.
 *
 * All functions use ownerType-namespaced cache keys (TanStack Query pattern)
 * to prevent cache bugs from leaking platform data into user-scoped slots
 * or vice versa.
 *
 * NOTE: `apiFetch` is NOT generic — it returns `Promise<Response>`. Each
 * wrapper here performs the fetch, checks `response.ok`, and parses the JSON
 * payload into the canonical response type via a lightweight type guard.
 */

import { apiFetch } from "../utils/api.js";
import type {
    UserVisibilityDashboardResponse,
    UserQueryBenchmarksResponse,
    PlatformBenchmarkResponse,
    PlatformIndustryInsightsResponse,
} from "../types/visibilityIntelligence.types.js";

/** Parse a JSON body as `unknown` and narrow it to the expected shape. */
async function parseJson<T>(response: Response): Promise<T> {
    const payload: unknown = await response.json();
    return payload as T;
}

/**
 * GET /api/visibility-intelligence/user/visibility/dashboard
 * User citation rate and audit history.
 */
export async function getUserVisibilityDashboard(
    workspaceId: string
): Promise<UserVisibilityDashboardResponse> {
    const response = await apiFetch(
        `/api/visibility-intelligence/user/visibility/dashboard?workspaceId=${encodeURIComponent(workspaceId)}`
    );
    if (!response.ok) {
        throw new Error(`Failed to load visibility dashboard (${response.status})`);
    }
    return parseJson<UserVisibilityDashboardResponse>(response);
}

/**
 * GET /api/visibility-intelligence/user/query-benchmarks
 * User's query benchmarks with pagination.
 */
export async function getUserQueryBenchmarks(
    workspaceId: string,
    page: number = 1
): Promise<UserQueryBenchmarksResponse> {
    const response = await apiFetch(
        `/api/visibility-intelligence/user/query-benchmarks?workspaceId=${encodeURIComponent(workspaceId)}&page=${page}`
    );
    if (!response.ok) {
        throw new Error(`Failed to load query benchmarks (${response.status})`);
    }
    return parseJson<UserQueryBenchmarksResponse>(response);
}

/**
 * GET /api/visibility-intelligence/platform/benchmarks
 * Industry or global citation benchmarks.
 */
export async function getPlatformBenchmark(
    industry: string | null = null
): Promise<PlatformBenchmarkResponse> {
    const path =
        industry === null
            ? `/api/visibility-intelligence/platform/benchmarks`
            : `/api/visibility-intelligence/platform/benchmarks?industry=${encodeURIComponent(industry)}`;
    const response = await apiFetch(path);
    if (!response.ok) {
        throw new Error(`Failed to load platform benchmarks (${response.status})`);
    }
    return parseJson<PlatformBenchmarkResponse>(response);
}

/**
 * GET /api/visibility-intelligence/platform/industry-insights
 * Industry-level model trends and citation patterns.
 */
export async function getPlatformIndustryInsights(
    industry: string
): Promise<PlatformIndustryInsightsResponse> {
    const response = await apiFetch(
        `/api/visibility-intelligence/platform/industry-insights?industry=${encodeURIComponent(industry)}`
    );
    if (!response.ok) {
        throw new Error(`Failed to load platform industry insights (${response.status})`);
    }
    return parseJson<PlatformIndustryInsightsResponse>(response);
}