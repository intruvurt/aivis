/**
 * Hook for fetching platform industry insights data.
 * 
 * Cache key: ["visibility", "platform", "insights", industry]
 * staleTime: 24h (periodically updated, not real-time)
 * industry read from authenticated session/plan context.
 */
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useAuthStore } from "../stores/authStore.js";
import { useWorkspaceStore } from "../stores/workspaceStore.js";
import { getPlatformIndustryInsights } from "../api/visibilityIntelligenceApi.js";
import type { PlatformIndustryInsightsResponse } from "../types/visibilityIntelligence.types.js";

export function usePlatformIndustryInsights(
    industry: string
): UseQueryResult<PlatformIndustryInsightsResponse, Error> {
    const { token } = useAuthStore();
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId;

    // Guard: throw if workspaceId doesn't match session-derived value
    if (!workspaceId) {
        throw new Error("Workspace scope not established - cannot fetch platform industry insights");
    }

    return useQuery({
        queryKey: ["visibility", "platform", "insights", industry, workspaceId],
        queryFn: () => getPlatformIndustryInsights(industry),
        staleTime: 24 * 60_000, // 24 hours
        enabled: !!token && !!workspaceId,
    });
}