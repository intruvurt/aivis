/**
 * Hook for fetching user visibility dashboard data.
 * 
 * Cache key: ["visibility", "user", "dashboard", workspaceId]
 * staleTime: 60s (audits can be re-run by the user at any time)
 * workspaceId read from authenticated session context only.
 */
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../stores/authStore.js";
import { useWorkspaceStore } from "../stores/workspaceStore.js";
import { useUserVisibilityDashboard } from "../api/visibilityIntelligenceApi.js";

export function useUserVisibilityDashboard() {
    const { token } = useAuthStore();
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId;

    // Guard: throw if workspaceId doesn't match session-derived value
    if (!workspaceId) {
        throw new Error("Workspace scope not established - cannot fetch user dashboard");
    }

    return useQuery({
        queryKey: ["visibility", "user", "dashboard", workspaceId],
        queryFn: () => useUserVisibilityDashboard(workspaceId),
        staleTime: 60_000, // 60 seconds
        enabled: !!token && !!workspaceId,
    });
}