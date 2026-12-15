import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { apiFetch } from '../api/core.js';
import { registerLogoutCleanup } from './authStore.js';

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface Workspace {
  workspaceId: string;
  workspaceName: string;
  organizationId: string;
  organizationName: string;
  role: WorkspaceRole;
  isDefaultWorkspace: boolean;
}

export interface WorkspaceMember {
  user_id: string;
  email: string;
  name: string | null;
  role: WorkspaceRole;
  joined_at: string;
}

interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  loading: boolean;
  loadError: string | null;

  // Derived
  activeWorkspace: () => Workspace | null;
  activeRole: () => WorkspaceRole | null;
  canManageMembers: () => boolean;

  // Actions
  setActiveWorkspaceId: (id: string | null) => void;
  fetchWorkspaces: () => Promise<void>;
  createWorkspace: (orgName: string, wsName: string) => Promise<Workspace>;
  reset: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      workspaces: [],
      activeWorkspaceId: null,
      loading: false,
      loadError: null,

      activeWorkspace: () => {
        const { workspaces, activeWorkspaceId } = get();
        return workspaces.find((w) => w.workspaceId === activeWorkspaceId) ?? workspaces[0] ?? null;
      },

      activeRole: () => get().activeWorkspace()?.role ?? null,

      canManageMembers: () => {
        const role = get().activeRole();
        return role === 'owner' || role === 'admin';
      },

      setActiveWorkspaceId: (id) => set({ activeWorkspaceId: id }),

      fetchWorkspaces: async () => {
        if (workspaceFetchInFlight) {
          await workspaceFetchInFlight;
          return;
        }

        set({ loading: true });
        workspaceFetchInFlight = (async () => {
          try {
            const json = await apiFetch<{ data?: unknown[] }>(
              '/api/workspaces',
              {
                method: 'GET',
              },
              { includeCredentials: true }
            );
            const data: Workspace[] = (json.data || []).map((r: any) => ({
              workspaceId: String(r.workspaceId),
              workspaceName: String(r.workspaceName || 'Workspace'),
              organizationId: String(r.organizationId),
              organizationName: String(r.organizationName || 'Organization'),
              role: r.role || 'member',
              isDefaultWorkspace: r.isDefaultWorkspace === true,
            }));
            set({ workspaces: data, loadError: null });
            // Auto-select first workspace if none active
            const { activeWorkspaceId } = get();
            if (!activeWorkspaceId && data.length > 0) {
              set({ activeWorkspaceId: data[0].workspaceId });
            }
          } catch {
            set({
              loadError: 'We could not load your workspace. Refresh the page or sign in again.',
            });
          } finally {
            set({ loading: false });
            workspaceFetchInFlight = null;
          }
        })();
        await workspaceFetchInFlight;
      },

      createWorkspace: async (orgName, wsName) => {
        const json = await apiFetch<{
          data: {
            workspaceId: string;
            workspaceName: string;
            organizationId: string;
            organizationName: string;
            membershipRole: WorkspaceRole;
            isDefaultWorkspace: boolean;
          };
        }>(
          '/api/workspaces',
          {
            method: 'POST',
            body: JSON.stringify({ organizationName: orgName, workspaceName: wsName }),
          },
          { includeCredentials: true }
        );
        const ws: Workspace = {
          workspaceId: json.data.workspaceId,
          workspaceName: json.data.workspaceName,
          organizationId: json.data.organizationId,
          organizationName: json.data.organizationName,
          role: json.data.membershipRole,
          isDefaultWorkspace: json.data.isDefaultWorkspace === true,
        };
        set((s) => ({ workspaces: [...s.workspaces, ws], activeWorkspaceId: ws.workspaceId }));
        return ws;
      },

      reset: () =>
        set({ workspaces: [], activeWorkspaceId: null, loading: false, loadError: null }),
    }),
    {
      name: 'aivis-workspace',
      partialize: (s) => ({ activeWorkspaceId: s.activeWorkspaceId }),
    }
  )
);

// Workspaces belong to the signed-in account; clear them on logout.
registerLogoutCleanup(() => useWorkspaceStore.getState().reset());

let workspaceFetchInFlight: Promise<void> | null = null;

/** Returns the X-Workspace-Id header object for API calls */
export function getWorkspaceHeader(): Record<string, string> {
  const id = useWorkspaceStore.getState().activeWorkspaceId;
  return id ? { 'X-Workspace-Id': id } : {};
}
