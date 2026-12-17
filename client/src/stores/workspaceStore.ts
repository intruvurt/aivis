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

export interface WorkspaceSite {
  id: string;
  domain: string;
  label: string | null;
}

interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  loading: boolean;
  loadError: string | null;
  /** Sites the active workspace owns (GET /api/workspaces/sites). */
  sites: WorkspaceSite[];
  /** The site the user picked. Pages should use this, not the last audit. */
  activeSiteId: string | null;
  fetchSites: () => Promise<void>;
  setActiveSiteId: (id: string | null) => void;
  addSite: (domain: string, label?: string) => Promise<WorkspaceSite>;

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
      sites: [],
      activeSiteId: null,

      setActiveSiteId: (id) => set({ activeSiteId: id }),

      fetchSites: async () => {
        try {
          const json = await apiFetch<{ data?: Array<Record<string, unknown>> }>(
            '/api/workspaces/sites',
            { method: 'GET' },
            { includeCredentials: true }
          );
          const sites: WorkspaceSite[] = (json.data || []).map((r) => ({
            id: String(r.id),
            domain: String(r.domain),
            label: r.label ? String(r.label) : null,
          }));
          const current = get().activeSiteId;
          // Drop a stored pick that no longer exists in this workspace.
          set({
            sites,
            activeSiteId: sites.some((s) => s.id === current) ? current : (sites[0]?.id ?? null),
          });
        } catch {
          set({ sites: [], activeSiteId: null });
        }
      },

      addSite: async (domain, label) => {
        const json = await apiFetch<{ data: Record<string, unknown> }>(
          '/api/workspaces/sites',
          {
            method: 'POST',
            body: JSON.stringify({ domain, label }),
          },
          { includeCredentials: true }
        );
        const site: WorkspaceSite = {
          id: String(json.data.id),
          domain: String(json.data.domain),
          label: json.data.label ? String(json.data.label) : null,
        };
        set((s) => ({
          sites: s.sites.some((x) => x.id === site.id) ? s.sites : [...s.sites, site],
          activeSiteId: s.activeSiteId ?? site.id,
        }));
        return site;
      },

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
        set({
          workspaces: [],
          activeWorkspaceId: null,
          loading: false,
          loadError: null,
          sites: [],
          activeSiteId: null,
        }),
    }),
    {
      name: 'aivis-workspace',
      partialize: (s) => ({ activeWorkspaceId: s.activeWorkspaceId, activeSiteId: s.activeSiteId }),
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
