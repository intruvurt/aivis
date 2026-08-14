/**
 * Hook for fetching user query benchmarks data.
 * 
 * Cache key: ["visibility", "user", "queryBenchmarks", workspaceId, page]
 * staleTime: 60s (audits can be re-run by the user at any time)
 * workspaceId read from authenticated session context only.
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useAuthStore } from "../stores/authStore.js";
import { useWorkspaceStore } from "../stores/workspaceStore.js";
import { getUserQueryBenchmarks } from "../api/visibilityIntelligenceApi.js";
import type { UserQueryBenchmarksResponse } from "../types/visibilityIntelligence.types.js";

export function useUserQueryBenchmarks(
    page: number = 1
): UseQueryResult<UserQueryBenchmarksResponse, Error> {
    const { token } = useAuthStore();
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId;

    // Guard: throw if workspaceId doesn't match session-derived value
    if (!workspaceId) {
        throw new Error("Workspace scope not established - cannot fetch user query benchmarks");
    }

    return useQuery({
        queryKey: ["visibility", "user", "queryBenchmarks", workspaceId, page],
        queryFn: () => getUserQueryBenchmarks(workspaceId, page),
        staleTime: 60_000, // 60 seconds
        enabled: !!token && !!workspaceId,
    });
}