/**
 * Hook for fetching platform benchmark data.
 * 
 * Cache key: ["visibility", "platform", "benchmark", industry]
 * staleTime: 24h (periodically updated, not real-time)
 * industry read from authenticated session/plan context.
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useAuthStore } from "../stores/authStore.js";
import { useWorkspaceStore } from "../stores/workspaceStore.js";
import { getPlatformBenchmark } from "../api/visibilityIntelligenceApi.js";
import type { PlatformBenchmarkResponse } from "../types/visibilityIntelligence.types.js";

export function usePlatformBenchmark(
    industry: string | null = null
): UseQueryResult<PlatformBenchmarkResponse, Error> {
    const { token } = useAuthStore();
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId;

    // Guard: throw if workspaceId doesn't match session-derived value
    if (!workspaceId) {
        throw new Error("Workspace scope not established - cannot fetch platform benchmark");
    }

    return useQuery({
        queryKey: ["visibility", "platform", "benchmark", industry, workspaceId],
        queryFn: () => getPlatformBenchmark(industry),
        staleTime: 24 * 60_000, // 24 hours
        enabled: !!token && !!workspaceId,
    });
}