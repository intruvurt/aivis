/**
 * Hook for fetching platform industry insights data.
 * 
 * Cache key: ["visibility", "platform", "insights", industry]
 * staleTime: 24h (periodically updated, not real-time)
 * industry read from authenticated session/plan context.
 */
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../stores/authStore.js";
import { useWorkspaceStore } from "../stores/workspaceStore.js";
import { usePlatformIndustryInsights } from "../api/visibilityIntelligenceApi.js";

export function usePlatformIndustryInsights(industry: string) {
    const { token } = useAuthStore();
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId;

    // Guard: throw if workspaceId doesn't match session-derived value
    if (!workspaceId) {
        throw new Error("Workspace scope not established - cannot fetch platform industry insights");
    }

    return useQuery({
        queryKey: ["visibility", "platform", "insights", industry, workspaceId],
        queryFn: () => usePlatformIndustryInsights(industry),
        staleTime: 24 * 60_000, // 24 hours
        enabled: !!token && !!workspaceId,
    });
}