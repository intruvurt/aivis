// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "../api/core.js";
import { useWorkspaceStore } from "./workspaceStore.js";

vi.mock("../api/core.js", () => ({
    apiFetch: vi.fn(),
}));

const mockedApiFetch = vi.mocked(apiFetch);

describe("workspaceStore", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        useWorkspaceStore.getState().reset();
    });

    afterEach(() => {
        useWorkspaceStore.getState().reset();
    });

    it("selects the first workspace without treating a successful response as an error", async () => {
        mockedApiFetch.mockResolvedValue({
            data: [
                {
                    workspaceId: "ws_123",
                    workspaceName: "Evidence Operations",
                    organizationId: "org_123",
                    organizationName: "AiVIS",
                    role: "owner",
                    isDefaultWorkspace: true,
                },
            ],
        });

        await useWorkspaceStore.getState().fetchWorkspaces();

        const state = useWorkspaceStore.getState();
        expect(state.loading).toBe(false);
        expect(state.loadError).toBeNull();
        expect(state.activeWorkspaceId).toBe("ws_123");
        expect(state.workspaces).toHaveLength(1);
        expect(state.workspaces[0].workspaceName).toBe("Evidence Operations");
        expect(mockedApiFetch).toHaveBeenCalledWith(
            "/api/workspaces",
            { method: "GET" },
            { includeCredentials: true }
        );
    });
});
