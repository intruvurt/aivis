/**
 * Typed fetch wrappers for the four Visibility Intelligence routes.
 * One function per route — no convenience functions that combine calls
 * server-side or client-side. Composition belongs in useCitationGap.ts.
 * 
 * All functions use ownerType-namespaced cache keys (TanStack Query pattern)
 * to prevent cache bugs from leaking platform data into user-scoped slots
 * or vice versa.
 */

import { apiFetch } from "./api.js";
import type {
    UserVisibilityDashboardResponse,
    UserQueryBenchmarksResponse,
    PlatformBenchmarkResponse,
    PlatformIndustryInsightsResponse,
} from "../types/visibilityIntelligence.types.js";

/**
 * GET /api/user/visibility/dashboard
 * User citation rate and audit history.
 */
export function useUserVisibilityDashboard(workspaceId: string) {
    return apiFetch<UserVisibilityDashboardResponse>(
        `/api/user/visibility/dashboard?workspaceId=${workspaceId}`
    );
}

/**
 * GET /api/user/query-benchmarks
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
        `/api/user/query-benchmarks?workspaceId=${workspaceId}&page=${page}`
    );
}

/**
 * GET /api/platform/benchmarks
 * Industry or global citation benchmarks.
 */
export function usePlatformBenchmark(
    industry: string | null = null
): Promise<
    apiFetch<PlatformBenchmarkResponse, { industry: string | null }>
> {
    const path = industry === null
        ? `/api/platform/benchmarks`
        : `/api/platform/benchmarks?industry=${industry}`;
    return apiFetch<PlatformBenchmarkResponse>(path);
}

/**
 * GET /api/platform/industry-insights
 * Industry-level model trends and citation patterns.
 */
export function usePlatformIndustryInsights(
    industry: string
): Promise<
    apiFetch<PlatformIndustryInsightsResponse, { industry: string }>
> {
    return apiFetch<PlatformIndustryInsightsResponse>(
        `/api/platform/industry-insights?industry=${industry}`
    );
}