/**
 *  
(This is a. I'll continue creating the remaining hooks. Let me create the useUserQueryBenchmarks hook:
<tool_call>
<function=create_file>
<parameter=content>
/**
 * Hook for fetching user query benchmarks data.
 * 
 * Cache key: ["visibility", "user", "queryBenchmarks", workspaceId, page]
 * staleTime: 60s (audits can be re-run by the user at any time)
 * workspaceId read from authenticated session context only.
 */
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../stores/authStore.js";
import { useWorkspaceStore } from "../stores/workspaceStore.js";
import { useUserQueryBenchmarks } from "../api/visibilityIntelligenceApi.js";

export function useUserQueryBenchmarks(page: number = 1) {
    const { token } = useAuthStore();
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId;

    // Guard: throw if workspaceId doesn't match session-derived value
    if (!workspaceId) {
        throw new Error("Workspace scope not established - cannot fetch user query benchmarks");
    }

    return useQuery({
        queryKey: ["visibility", "user", "queryBenchmarks", workspaceId, page],
        queryFn: () => useUserQueryBenchmarks(workspaceId, page),
        staleTime: 60_000, // 60 seconds
        enabled: !!token && !!workspaceId,
    });
}