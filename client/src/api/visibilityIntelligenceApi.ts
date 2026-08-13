/**
 * Typed fetch wrappers for the four Visibility Intelligence routes.
 * One function per route — no convenience functions that combine calls
 * server-side or client-side. Composition belongs in useCitationGap.ts.
 * 
 * All functions use ownerType-namespaced cache keys (TanStack Query pattern)
 * to prevent cache bugs from leaking platform data into user-scoped slots
 * or vice versa.
 */

import { apiFetch } from "../utils/api.js";
import type {
    UserVisibilityDashboardResponse,
    UserQueryBenchmarksResponse,
    PlatformBenchmarkResponse,
    PlatformIndustryInsightsResponse,
} from "../types/visibilityIntelligence.types.js";

/**
 * GET /user/visibility/dashboard
 * User citation rate and audit history.
 */
export function useUserVisibilityDashboard(workspaceId: string) {
    return apiFetch<UserVisibilityDashboardResponse>(
        `/user/visibility/dashboard?workspaceId=${workspaceId}`
    );
}

/**
 * GET /user/query-benchmarks
 * User's query benchmarks with pagination.
 */
export function useUserQueryBenchmarks(
    workspaceId: string,
    page: number = 1
): Promise<
    apiFetch<
        UserQueryBenchmarksResponse,
        { page: number; workspaceId: string }
    >
> {
    return apiFetch<UserQueryBenchmarksResponse>(
        `/user/query-benchmarks?workspaceId=${workspaceId}&page=${page}`
    );
}

/**
 * GET /platform/benchmarks
 * Industry or global citation benchmarks.
 */
export function usePlatformBenchmark(
    industry: string | null = null
): Promise<
    apiFetch<PlatformBenchmarkResponse, { industry: string | null }>
> {
    const path = industry === null
        ? `/platform/benchmarks`
        : `/platform/benchmarks?industry=${industry}`;
    return apiFetch<PlatformBenchmarkResponse>(path);
}

/**
 * GET /platform/industry-insights
 * Industry-level model trends and citation patterns.
 */
export function usePlatformIndustryInsights(
    industry: string
): Promise<
    apiFetch<PlatformIndustryInsightsResponse, { industry: string }>
> {
    return apiFetch<PlatformIndustryInsightsResponse>(
        `/platform/industry-insights?industry=${industry}`
    );
}